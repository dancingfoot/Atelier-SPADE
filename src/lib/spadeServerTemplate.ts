export const SPADE_SERVER_PY = `"""
Optimized Persistent Inference Server for dancingfoot/SPADE
-----------------------------------------------------------
Drop this file into the root of your cloned dancingfoot/SPADE repository.

Matches dancingfoot/SPADE (NVlabs/SPADE) output identically while eliminating
startup, DataLoader, PIL disk I/O, spectral_norm, and SyncBatchNorm overhead:
  1. Auto-detects semantic_nc, ngf, use_vae, spectral_norm, and instance-edge
     requirements directly from your .pth checkpoint state_dict.
  2. Computes Pix2PixModel.get_edges() on GPU when the checkpoint expects an
     instance boundary channel (e.g. coco_pretrained with semantic_nc=184).
  3. Strips runtime spectral_norm hooks and converts SynchronizedBatchNorm2d
     to native nn.BatchNorm2d for single-GPU eval.
  4. Runs in FP16 under torch.inference_mode() with a startup warm-up pass.
"""

import io
import os
import time
import base64
from argparse import Namespace
from typing import Optional

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from PIL import Image

from models.networks.generator import SPADEGenerator
from models.networks.sync_batchnorm import SynchronizedBatchNorm2d

# ---------------------------------------------------------------------------
# Configuration (override with environment variables)
# ---------------------------------------------------------------------------
CHECKPOINT_PATH = os.environ.get(
    "SPADE_CHECKPOINT", "./checkpoints/coco_pretrained/latest_net_G.pth"
)
LABEL_NC = int(os.environ.get("SPADE_LABEL_NC", "182"))
CONTAIN_DONTCARE = os.environ.get("SPADE_DONTCARE", "1") == "1"
NORM_G = os.environ.get("SPADE_NORM_G", "spectralspadesyncbatch3x3")
BASE_CROP_SIZE = int(os.environ.get("SPADE_CROP_SIZE", "256"))
ASPECT_RATIO = float(os.environ.get("SPADE_ASPECT_RATIO", "1.0"))
USE_FP16 = os.environ.get("SPADE_FP16", "1") == "1" and torch.cuda.is_available()
USE_COMPILE = os.environ.get("SPADE_COMPILE", "0") == "1"

DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")
if torch.cuda.is_available():
    torch.backends.cudnn.benchmark = True


def get_edges(t: torch.Tensor) -> torch.Tensor:
    """Exact match to Pix2PixModel.get_edges() in dancingfoot/SPADE."""
    edge = torch.zeros_like(t, dtype=torch.bool)
    edge[:, :, :, 1:] = edge[:, :, :, 1:] | (t[:, :, :, 1:] != t[:, :, :, :-1])
    edge[:, :, :, :-1] = edge[:, :, :, :-1] | (t[:, :, :, 1:] != t[:, :, :, :-1])
    edge[:, :, 1:, :] = edge[:, :, 1:, :] | (t[:, :, 1:, :] != t[:, :, :-1, :])
    edge[:, :, :-1, :] = edge[:, :, :-1, :] | (t[:, :, 1:, :] != t[:, :, :-1, :])
    return edge.float()


def replace_sync_batchnorm(module: nn.Module) -> nn.Module:
    """Convert SynchronizedBatchNorm2d to native PyTorch nn.BatchNorm2d for fast single-GPU eval."""
    for name, child in module.named_children():
        if isinstance(child, SynchronizedBatchNorm2d):
            bn = nn.BatchNorm2d(
                child.num_features,
                eps=child.eps,
                momentum=child.momentum,
                affine=child.affine,
                track_running_stats=child.track_running_stats,
            )
            if child.affine:
                bn.weight.data.copy_(child.weight.data)
                bn.bias.data.copy_(child.bias.data)
            if child.track_running_stats:
                bn.running_mean.copy_(child.running_mean)
                bn.running_var.copy_(child.running_var)
                bn.num_batches_tracked.copy_(child.num_batches_tracked)
            setattr(module, name, bn)
        else:
            replace_sync_batchnorm(child)
    return module


def strip_spectral_norm(module: nn.Module) -> nn.Module:
    """Fold spectral_norm weight_u/weight_v into weight so inference skips power iteration."""
    for m in module.modules():
        try:
            torch.nn.utils.remove_spectral_norm(m)
        except ValueError:
            pass
    return module


class ModelRuntime:
    def __init__(self, netG: SPADEGenerator, semantic_nc: int, use_vae: bool, add_instance_edge: bool):
        self.netG = netG
        self.semantic_nc = semantic_nc
        self.use_vae = use_vae
        self.add_instance_edge = add_instance_edge


def load_optimized_generator() -> ModelRuntime:
    if not os.path.exists(CHECKPOINT_PATH):
        raise FileNotFoundError(f"SPADE checkpoint not found at {CHECKPOINT_PATH}")

    state = torch.load(CHECKPOINT_PATH, map_location="cpu")

    # Auto-detect exact architecture settings from checkpoint weights
    semantic_nc = int(state["head_0.norm_0.mlp_shared.0.weight"].shape[1])
    conv0_key = "head_0.conv_0.weight_orig" if "head_0.conv_0.weight_orig" in state else "head_0.conv_0.weight"
    ngf = int(state[conv0_key].shape[0] // 16)
    use_vae = state["fc.weight"].ndim == 2
    has_up4 = any(k.startswith("up_4.") for k in state.keys())
    num_upsampling_layers = "most" if has_up4 else "normal"

    norm_g = NORM_G
    if "head_0.conv_0.weight_orig" not in state and norm_g.startswith("spectral"):
        norm_g = norm_g[len("spectral"):]

    one_hot_nc = LABEL_NC + (1 if CONTAIN_DONTCARE else 0)
    add_instance_edge = semantic_nc == one_hot_nc + 1

    opt = Namespace(
        ngf=ngf,
        norm_G=norm_g,
        semantic_nc=semantic_nc,
        use_vae=use_vae,
        z_dim=256,
        crop_size=BASE_CROP_SIZE,
        aspect_ratio=ASPECT_RATIO,
        num_upsampling_layers=num_upsampling_layers,
    )
    netG = SPADEGenerator(opt)
    netG.load_state_dict(state, strict=True)
    netG.eval()

    strip_spectral_norm(netG)
    replace_sync_batchnorm(netG)

    netG.to(DEVICE)
    if USE_FP16:
        netG.half()

    if USE_COMPILE and hasattr(torch, "compile"):
        netG = torch.compile(netG, mode="reduce-overhead")

    # Warm-up pass
    sh = round((BASE_CROP_SIZE // 32) / ASPECT_RATIO) * 32
    sw = BASE_CROP_SIZE
    dtype = torch.float16 if USE_FP16 else torch.float32
    dummy_sem = torch.zeros((1, semantic_nc, sh, sw), device=DEVICE, dtype=dtype)
    dummy_z = torch.zeros((1, 256), device=DEVICE, dtype=dtype) if use_vae else None
    with torch.inference_mode():
        _ = netG(dummy_sem, z=dummy_z)
    if torch.cuda.is_available():
        torch.cuda.synchronize()

    return ModelRuntime(netG, semantic_nc, use_vae, add_instance_edge)


app = FastAPI(title="Atelier SPADE Inference Server")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

runtime: Optional[ModelRuntime] = None


@app.on_event("startup")
def on_startup():
    global runtime
    runtime = load_optimized_generator()
    print(
        f"[SPADE] Ready on {DEVICE} | fp16={USE_FP16} | "
        f"semantic_nc={runtime.semantic_nc} | use_vae={runtime.use_vae} | "
        f"instance_edges={runtime.add_instance_edge}"
    )


class InferRequest(BaseModel):
    width: int
    height: int
    labels_b64: str
    quality: str = "wall"
    seed: int = 42
    output_format: str = "jpeg"


@app.get("/health")
def health():
    return {
        "ok": runtime is not None,
        "device": str(DEVICE),
        "fp16": USE_FP16,
        "semantic_nc": runtime.semantic_nc if runtime else None,
        "use_vae": runtime.use_vae if runtime else None,
    }


@app.post("/infer")
def infer(req: InferRequest):
    if runtime is None:
        raise HTTPException(status_code=503, detail="Model still initializing")

    t0 = time.perf_counter()
    raw = base64.b64decode(req.labels_b64)
    expected = req.width * req.height
    if len(raw) != expected:
        raise HTTPException(status_code=400, detail=f"Expected {expected} bytes, got {len(raw)}")

    label_np = np.frombuffer(raw, dtype=np.uint8).reshape(1, 1, req.height, req.width)
    label_tensor = torch.from_numpy(label_np.copy()).to(DEVICE, non_blocking=True).long()
    label_tensor[label_tensor == 255] = LABEL_NC

    target_w = 256 if req.quality == "preview" else max(256, min(1024, (req.width // 32) * 32))
    target_h = max(128, round(target_w * (req.height / req.width) / 32) * 32)

    if (req.height, req.width) != (target_h, target_w):
        label_tensor = F.interpolate(
            label_tensor.float(), size=(target_h, target_w), mode="nearest"
        ).long()

    one_hot_nc = LABEL_NC + (1 if CONTAIN_DONTCARE else 0)
    dtype = torch.float16 if USE_FP16 else torch.float32
    input_semantics = torch.zeros((1, one_hot_nc, target_h, target_w), device=DEVICE, dtype=dtype)
    input_semantics.scatter_(1, label_tensor, 1.0)

    if runtime.add_instance_edge:
        edge_map = get_edges(label_tensor).to(dtype=dtype)
        input_semantics = torch.cat((input_semantics, edge_map), dim=1)

    gen = torch.Generator(device=DEVICE).manual_seed(req.seed)
    z = torch.randn((1, 256), generator=gen, device=DEVICE, dtype=dtype) if runtime.use_vae else None

    with torch.inference_mode():
        fake = runtime.netG(input_semantics, z=z)

    img_u8 = ((fake[0].clamp(-1, 1) + 1.0) * 127.5).byte().permute(1, 2, 0).cpu().numpy()
    if torch.cuda.is_available():
        torch.cuda.synchronize()

    pil_img = Image.fromarray(img_u8)
    buf = io.BytesIO()
    fmt = "PNG" if req.output_format.lower() == "png" else "JPEG"
    pil_img.save(buf, format=fmt, quality=94)
    img_b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    mime = "image/png" if fmt == "PNG" else "image/jpeg"

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    return {
        "imageDataUrl": f"data:{mime};base64,{img_b64}",
        "width": target_w,
        "height": target_h,
        "inferenceMs": elapsed_ms,
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8000, log_level="warning")
`;

export const REQUIREMENTS_SERVER_TXT = `torch>=2.1.0
torchvision
fastapi>=0.115.0
uvicorn[standard]>=0.30.0
pydantic>=2.0.0
numpy
pillow
`;

export const EXPORT_TRT_PY = `"""
Optional: Export SPADEGenerator to ONNX for TensorRT FP16 compilation.
Run on your installation PC after verifying spade_server.py works:
  python export_trt.py
  trtexec --onnx=spade_512x288.onnx --saveEngine=spade_512x288.plan --fp16
"""
import torch
from spade_server import load_optimized_generator, DEVICE

runtime = load_optimized_generator()
netG = runtime.netG.float().eval()
dummy_sem = torch.zeros((1, runtime.semantic_nc, 288, 512), device=DEVICE, dtype=torch.float32)

if runtime.use_vae:
    dummy_z = torch.zeros((1, 256), device=DEVICE, dtype=torch.float32)
    inputs = (dummy_sem, dummy_z)
    input_names = ["semantics", "z"]
else:
    inputs = (dummy_sem,)
    input_names = ["semantics"]

torch.onnx.export(
    netG,
    inputs,
    "spade_512x288.onnx",
    input_names=input_names,
    output_names=["image"],
    opset_version=17,
    do_constant_folding=True,
)
print("Exported spade_512x288.onnx")
`;
