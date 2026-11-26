# Atelier SPADE — Interactive Installation Guide

Atelier SPADE is a dual-screen interactive art installation built for [`dancingfoot/SPADE`](https://github.com/dancingfoot/SPADE). Visitors draw semantic landscapes on a **Touchscreen Kiosk**, an optimized **GPU inference server** runs SPADE in FP16, and the resulting artwork is pushed instantaneously over WebSockets to a **Wall TV Frame**.

---

## System Architecture

```text
[ Touchscreen Display ]                     [ Wall TV Display ]
  http://localhost:3000/?mode=touch           http://localhost:3000/?mode=wall
           │                                           ▲
           │ 1. uint8 label buffer (no anti-aliasing)  │ 3. WebSocket broadcast (/ws)
           ▼                                           │
[ Local GPU Server: spade_server.py ] ──── 2. JPEG ────┴──► [ Atelier SPADE Hub (:3000) ]
  http://localhost:8000/infer (PyTorch FP16)
```

- **Zero anti-aliasing brush engine**: Draws directly into an integer `Uint8Array` of exact COCO-Stuff class indices (`0..182`) so SPADE receives clean semantic boundaries.
- **Persistent GPU runtime**: `spade_server.py` keeps `SPADEGenerator` warm in VRAM, strips `spectral_norm` hooks, replaces `SynchronizedBatchNorm2d` with native `nn.BatchNorm2d`, and runs in `FP16` under `torch.inference_mode()`.
- **Auto-detected checkpoint parity**: Automatically inspects your `.pth` weights to match `semantic_nc`, `ngf`, `use_vae`, and instance edge maps (`get_edges()` for `coco_pretrained`).

---

## Prerequisites

- **PC with an NVIDIA GPU** (CUDA-capable, 6 GB+ VRAM recommended)
- **Two displays** connected to the PC (or a tablet on the same LAN for the touchscreen)
- **Node.js 20+** (Node 22 recommended)
- **Python 3.9+** with **PyTorch + CUDA** installed

---

## Step 1: Start the Atelier SPADE Web & WebSocket Hub

In this project directory:

```bash
npm install
```

For development:

```bash
npm run dev
```

Or for production / unattended gallery deployment:

```bash
npm run build
npm start
```

The hub runs on **`http://localhost:3000`** (HTTP + WebSocket `/ws`).

---

## Step 2: Set Up `dancingfoot/SPADE` & `spade_server.py`

### 2.1 Clone SPADE and install `sync_batchnorm`

```bash
git clone https://github.com/dancingfoot/SPADE.git
cd SPADE

# Required by SPADE's models/networks/normalization.py
cd models/networks
git clone https://github.com/vacancy/Synchronized-BatchNorm-PyTorch
cp -rf Synchronized-BatchNorm-PyTorch/sync_batchnorm .
cd ../..
```

### 2.2 Download a pretrained checkpoint

Download the NVIDIA pretrained models into `SPADE/checkpoints/` (e.g., `checkpoints/coco_pretrained/latest_net_G.pth`).

### 2.3 Install inference server dependencies

Activate your CUDA PyTorch environment, then install FastAPI and Uvicorn:

```bash
pip install fastapi uvicorn pydantic numpy pillow
```

### 2.4 Add `spade_server.py`

With the Atelier SPADE hub running on port `3000`, download `spade_server.py` directly into the root of your `SPADE` folder (or copy it from the **Server Kit** tab):

```bash
curl -o spade_server.py http://localhost:3000/api/download/spade_server.py
```

### 2.5 Launch the GPU server

```bash
SPADE_CHECKPOINT=./checkpoints/coco_pretrained/latest_net_G.pth python spade_server.py
```

You should see:

```text
[SPADE] Ready on cuda | fp16=True | semantic_nc=184 | use_vae=True | instance_edges=True
```

#### Optional Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `SPADE_CHECKPOINT` | `./checkpoints/coco_pretrained/latest_net_G.pth` | Path to your `_net_G.pth` weights |
| `SPADE_FP16` | `1` | Set to `1` for FP16 Tensor Core acceleration (`0` for FP32) |
| `SPADE_COMPILE` | `0` | Set to `1` on PyTorch 2.x to enable `torch.compile(..., mode="reduce-overhead")` |
| `SPADE_ASPECT_RATIO` | `1.0` | Aspect ratio used to compute latent grid size |
| `SPADE_CROP_SIZE` | `256` | Base crop size matching your checkpoint |
| `SPADE_LABEL_NC` | `182` | Number of semantic classes (`182` for COCO-Stuff) |
| `SPADE_DONTCARE` | `1` | `1` if dataset includes an unknown/dontcare class |

---

## Step 3: Verify GPU Connection

1. Open `http://localhost:3000/?mode=kit` (the **Server Kit** tab).
2. Confirm **SPADE Server URL** is set to `http://localhost:8000` (or your GPU PC's LAN IP, e.g., `http://192.168.1.50:8000`, if the touchscreen is a separate device).
3. Click **Test** — it should report `Connected (cuda, fp16=True, ...)`.
4. Optionally switch **Active Inference Mode** to **Require Local SPADE GPU Server** so the installation never silently falls back to the browser preview renderer.

---

## Step 4: Launch Dual-Screen Kiosk Mode (Touchscreen + Wall TV)

Atelier SPADE exposes dedicated URLs for each physical screen:

- **Studio (Operator Control & Preview):** `http://localhost:3000/`
- **Touchscreen Kiosk:** `http://localhost:3000/?mode=touch`
- **Wall TV Frame:** `http://localhost:3000/?mode=wall`
- **Server Kit:** `http://localhost:3000/?mode=kit`

### Launching Fullscreen Windows Automatically (Chrome / Chromium)

Assuming Display 1 (Touchscreen) is `1920x1080` at `(0, 0)` and Display 2 (Wall TV) starts at `x=1920`:

**Linux:**

```bash
# Display 1: Touchscreen Kiosk
google-chrome --kiosk --app="http://localhost:3000/?mode=touch" \
  --user-data-dir=/tmp/chrome-touch --window-position=0,0 &

# Display 2: Wall TV Frame
google-chrome --kiosk --app="http://localhost:3000/?mode=wall" \
  --user-data-dir=/tmp/chrome-wall --window-position=1920,0 &
```

**Windows (PowerShell):**

```powershell
Start-Process "chrome.exe" "--kiosk --app=http://localhost:3000/?mode=touch --user-data-dir=$env:TEMP\chrome-touch --window-position=0,0"
Start-Process "chrome.exe" "--kiosk --app=http://localhost:3000/?mode=wall --user-data-dir=$env:TEMP\chrome-wall --window-position=1920,0"
```

> **Tip:** Configure frame styling (**Warm Oak**, **Matte Ebony**, **Brushed Brass**, or **Frameless TV**), museum placard visibility, and canvas aspect ratio (`16:9`, `4:3`, `1:1`) from the operator Studio view (`http://localhost:3000/`) or by hovering the top edge of the Wall TV window.

---

## Optional: Export to ONNX / TensorRT for Lowest Latency

If you want maximum NVIDIA throughput at a fixed output resolution (e.g., `512x288` for a 16:9 TV):

1. Copy `export_trt.py` from the **Server Kit** tab into your `SPADE/` directory.
2. Run:

```bash
python export_trt.py
trtexec --onnx=spade_512x288.onnx --saveEngine=spade_512x288.plan --fp16
```

---

## Troubleshooting

- **Browser shows stylized preview instead of photorealistic SPADE output:**
  Check that `spade_server.py` is running and `http://localhost:8000/health` returns `{"ok": true}`. Without a live GPU server, the browser uses a local fallback synthesizer.
- **Touchscreen is on a separate tablet/iPad:**
  Run `spade_server.py` and `Atelier SPADE` on the GPU PC, then set **SPADE Server URL** to `http://<PC_LAN_IP>:8000` and open `http://<PC_LAN_IP>:3000/?mode=touch` on the tablet.
- **`ModuleNotFoundError: No module named 'models.networks.sync_batchnorm'`:**
  Ensure you copied `Synchronized-BatchNorm-PyTorch/sync_batchnorm` into `SPADE/models/networks/` as shown in Step 2.1.
