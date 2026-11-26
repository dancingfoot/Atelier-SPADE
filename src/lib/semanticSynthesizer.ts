import { CLASS_BY_ID } from './cocoLabels';

/**
 * Lightweight browser-only preview renderer used when no local SPADE GPU server is connected.
 * For authentic photorealistic SPADE synthesis matching nvlabs.github.io/SPADE/, connect
 * spade_server.py running against your dancingfoot/SPADE PyTorch checkpoint.
 */

function hash2(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x: number, y: number, seed: number, octaves = 4): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += amp * smoothNoise(x * freq, y * freq, seed + i * 31);
    freq *= 2.04;
    amp *= 0.5;
  }
  return val;
}

function ridgedFbm(x: number, y: number, seed: number, octaves = 4): number {
  let val = 0;
  let amp = 0.55;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(smoothNoise(x * freq, y * freq, seed + i * 47) * 2 - 1);
    val += amp * n * n;
    freq *= 2.1;
    amp *= 0.5;
  }
  return val;
}

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : n | 0;
}

export function renderLabelMapPreviewUrl(labels: Uint8Array, w: number, h: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const data = img.data;
  for (let i = 0; i < labels.length; i++) {
    const cls = CLASS_BY_ID.get(labels[i]);
    const p = i * 4;
    data[p] = cls ? cls.rgb[0] : 95;
    data[p + 1] = cls ? cls.rgb[1] : 219;
    data[p + 2] = cls ? cls.rgb[2] : 255;
    data[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

export function synthesizeSemanticLandscape(
  labels: Uint8Array,
  srcW: number,
  srcH: number,
  outW: number,
  outH: number,
  seed = 42
): { imageDataUrl: string; inferenceMs: number } {
  const t0 = performance.now();
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.createImageData(outW, outH);
  const out = imgData.data;

  // Light direction from upper right
  const lx = 0.65;
  const ly = -0.55;
  const lz = 0.52;

  for (let y = 0; y < outH; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y / outH) * srcH));
    const ny = y / outH;
    for (let x = 0; x < outW; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x / outW) * srcW));
      const nx = x / outW;
      const clsId = labels[sy * srcW + sx];

      const n1 = fbm(nx * 8, ny * 8, seed, 4);
      const n2 = fbm(nx * 24, ny * 24, seed + 101, 3);
      const detail = fbm(nx * 64, ny * 64, seed + 223, 2);

      let r = 135;
      let g = 185;
      let b = 228;

      switch (clsId) {
        case 156: {
          // Sky with realistic Rayleigh gradient + warm sun scatter
          const horizon = Math.pow(Math.min(1, ny * 1.45), 1.3);
          const sunDist = Math.hypot((nx - 0.74) * 1.4, ny - 0.22);
          const sunCore = Math.max(0, 1 - sunDist * 4.5);
          const sunGlow = Math.max(0, 1 - sunDist * 1.7);
          r = 46 + horizon * 138 + sunGlow * 54 + sunCore * 55 + n1 * 8;
          g = 104 + horizon * 102 + sunGlow * 38 + sunCore * 48 + n1 * 7;
          b = 186 + horizon * 54 + sunGlow * 14 + sunCore * 25;
          break;
        }
        case 105: {
          // Volumetric clouds with sunlit top & cool shadowed base
          const wisp = fbm(nx * 6 + n1 * 0.35, ny * 10, seed + 7, 4);
          const wispUp = fbm(nx * 6 + n1 * 0.35, (ny - 0.015) * 10, seed + 7, 4);
          const topLight = Math.max(0.25, Math.min(1.0, 0.72 + (wisp - wispUp) * 5.0));
          r = 166 + topLight * 84;
          g = 172 + topLight * 78;
          b = 186 + topLight * 66;
          break;
        }
        case 119: {
          r = 208 + n1 * 28;
          g = 214 + n1 * 26;
          b = 220 + n1 * 22;
          break;
        }
        case 134: {
          // Mountain with slope-based directional lighting + atmospheric perspective
          const eps = 0.008;
          const h0 = ridgedFbm(nx * 7, ny * 7, seed + 19, 4);
          const hx = ridgedFbm((nx + eps) * 7, ny * 7, seed + 19, 4);
          const hy = ridgedFbm(nx * 7, (ny + eps) * 7, seed + 19, 4);
          const dx = (hx - h0) / eps;
          const dy = (hy - h0) / eps;
          const invLen = 1 / Math.hypot(dx, dy, 1);
          const ndotl = Math.max(0.18, (-dx * lx - dy * ly + lz) * invLen);
          const haze = Math.max(0, 1 - ny * 1.45) * 0.38;
          const rockR = (54 + detail * 42) * ndotl + 32;
          const rockG = (56 + detail * 38) * ndotl + 34;
          const rockB = (62 + detail * 34) * ndotl + 40;
          r = rockR * (1 - haze) + 155 * haze;
          g = rockG * (1 - haze) + 176 * haze;
          b = rockB * (1 - haze) + 206 * haze;
          break;
        }
        case 126: {
          const slope = n1 * 0.65 + n2 * 0.35;
          r = 62 + slope * 62;
          g = 98 + slope * 58;
          b = 62 + slope * 34;
          break;
        }
        case 158: {
          // Sunlit snow with cool shadow pockets
          const eps = 0.008;
          const h0 = ridgedFbm(nx * 8, ny * 8, seed + 19, 3);
          const hx = ridgedFbm((nx + eps) * 8, ny * 8, seed + 19, 3);
          const hy = ridgedFbm(nx * 8, (ny + eps) * 8, seed + 19, 3);
          const ndotl = Math.max(0.45, (-(hx - h0) / eps * lx - (hy - h0) / eps * ly + lz) / Math.hypot((hx - h0) / eps, (hy - h0) / eps, 1));
          r = 165 + ndotl * 88 + detail * 10;
          g = 178 + ndotl * 76 + detail * 10;
          b = 202 + ndotl * 52 + detail * 8;
          break;
        }
        case 149: {
          const strata = ridgedFbm(nx * 14, ny * 26, seed + 55, 4);
          r = 64 + strata * 74 + detail * 16;
          g = 58 + strata * 64 + detail * 14;
          b = 54 + strata * 54 + detail * 12;
          break;
        }
        case 153: {
          const ripple = fbm(nx * 24, ny * 12, seed + 88, 3);
          r = 192 + ripple * 44;
          g = 166 + ripple * 36;
          b = 122 + ripple * 28;
          break;
        }
        case 110: {
          r = 110 + n1 * 48 + detail * 18;
          g = 78 + n1 * 36 + detail * 14;
          b = 54 + n1 * 24 + detail * 10;
          break;
        }
        case 168: {
          // Layered evergreen / deciduous foliage
          const crown = fbm(nx * 32, ny * 32, seed + 131, 4);
          const needles = detail;
          const sunTip = Math.max(0, crown - 0.5) * 95;
          r = 18 + crown * 34 + sunTip * 0.72 + needles * 12;
          g = 46 + crown * 62 + sunTip + needles * 18;
          b = 26 + crown * 24 + needles * 8;
          break;
        }
        case 96: {
          const leaf = fbm(nx * 38, ny * 38, seed + 141, 3);
          r = 38 + leaf * 48 + detail * 14;
          g = 86 + leaf * 68 + detail * 18;
          b = 42 + leaf * 34 + detail * 10;
          break;
        }
        case 123: {
          const blade = fbm(nx * 44, ny * 22, seed + 173, 4);
          r = 64 + blade * 62 + detail * 18;
          g = 114 + blade * 72 + detail * 20;
          b = 44 + blade * 30 + detail * 10;
          break;
        }
        case 118: {
          const petal = hash2(Math.floor(x / 2), Math.floor(y / 2), seed + 211);
          if (petal > 0.78) {
            r = 224; g = 74; b = 96;
          } else if (petal > 0.64) {
            r = 242; g = 198; b = 82;
          } else {
            r = 66 + n2 * 44; g = 114 + n2 * 56; b = 46 + n2 * 24;
          }
          break;
        }
        case 127: {
          const timber = Math.abs(Math.sin(nx * 85)) > 0.86 ? -20 : 0;
          r = 182 + n1 * 28 + timber;
          g = 150 + n1 * 24 + timber;
          b = 118 + n1 * 18 + timber;
          break;
        }
        case 95: {
          const grid = x % 14 < 5 && y % 18 < 9 ? 28 : -10;
          r = 122 + n1 * 24 + grid;
          g = 130 + n1 * 24 + grid;
          b = 142 + n1 * 26 + grid;
          break;
        }
        case 94: {
          r = 124 + n2 * 36;
          g = 96 + n2 * 28;
          b = 72 + n2 * 20;
          break;
        }
        case 148: {
          r = 84 + detail * 34;
          g = 82 + detail * 32;
          b = 80 + detail * 30;
          break;
        }
        default: {
          r = 88; g = 144; b = 188;
        }
      }

      const p = (y * outW + x) * 4;
      out[p] = clampByte(r);
      out[p + 1] = clampByte(g);
      out[p + 2] = clampByte(b);
      out[p + 3] = 255;
    }
  }

  // Water reflection pass
  for (let y = 0; y < outH; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y / outH) * srcH));
    const ny = y / outH;
    for (let x = 0; x < outW; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x / outW) * srcW));
      const clsId = labels[sy * srcW + sx];
      if (clsId !== 154 && clsId !== 147 && clsId !== 177) continue;

      const nx = x / outW;
      const wave = (fbm(nx * 26, ny * 62, seed + 307, 3) - 0.5) * 18;
      const mirrorY = Math.max(0, Math.min(outH - 1, Math.floor(y * 0.44 + wave)));
      const mirrorX = Math.max(0, Math.min(outW - 1, Math.floor(x + wave * 0.9)));
      const mp = (mirrorY * outW + mirrorX) * 4;

      const tintR = clsId === 154 ? 18 : 28;
      const tintG = clsId === 154 ? 66 : 92;
      const tintB = clsId === 154 ? 122 : 132;
      const shimmer = Math.max(0, fbm(nx * 46, ny * 96, seed + 401, 2) - 0.64) * 165;

      const p = (y * outW + x) * 4;
      out[p] = clampByte(out[mp] * 0.56 + tintR * 0.44 + shimmer);
      out[p + 1] = clampByte(out[mp + 1] * 0.58 + tintG * 0.42 + shimmer);
      out[p + 2] = clampByte(out[mp + 2] * 0.60 + tintB * 0.40 + shimmer * 1.1);
      out[p + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // Subtle boundary feathering across semantic transitions
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 0.22;
  ctx.filter = 'blur(2.5px)';
  ctx.drawImage(canvas, 0, 0);
  ctx.restore();

  return {
    imageDataUrl: canvas.toDataURL('image/jpeg', 0.92),
    inferenceMs: Math.round((performance.now() - t0) * 10) / 10,
  };
}
