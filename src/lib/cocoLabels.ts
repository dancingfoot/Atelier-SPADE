export interface SemanticClass {
  /** Exact tensor class index expected by dancingfoot/SPADE COCO-Stuff (0..182) */
  id: number;
  name: string;
  category: 'Atmosphere' | 'Terrain' | 'Water' | 'Flora' | 'Architecture';
  color: string;
  rgb: [number, number, number];
}

/**
 * Exact COCO-Stuff tensor indices matching dancingfoot/SPADE (`util/coco.py` + `data/pix2pix_dataset.py`).
 * Note: util/coco.py shifts tensor index by +1 (except 182 -> 0 'unlabeled').
 */
export const SEMANTIC_CLASSES: SemanticClass[] = [
  { id: 156, name: 'Sky', category: 'Atmosphere', color: '#5FDBFF', rgb: [95, 219, 255] },
  { id: 105, name: 'Clouds', category: 'Atmosphere', color: '#E2E8F0', rgb: [226, 232, 240] },
  { id: 119, name: 'Fog', category: 'Atmosphere', color: '#CBD5E1', rgb: [203, 213, 225] },

  { id: 134, name: 'Mountain', category: 'Terrain', color: '#78716C', rgb: [120, 113, 108] },
  { id: 126, name: 'Hill', category: 'Terrain', color: '#84A98C', rgb: [132, 169, 140] },
  { id: 158, name: 'Snow', category: 'Terrain', color: '#F8FAFC', rgb: [248, 250, 252] },
  { id: 149, name: 'Rock', category: 'Terrain', color: '#57534E', rgb: [87, 83, 78] },
  { id: 153, name: 'Sand', category: 'Terrain', color: '#E6C280', rgb: [230, 194, 128] },
  { id: 110, name: 'Dirt', category: 'Terrain', color: '#9C6644', rgb: [156, 102, 68] },

  { id: 154, name: 'Sea', category: 'Water', color: '#2563EB', rgb: [37, 99, 235] },
  { id: 147, name: 'River', category: 'Water', color: '#0EA5E9', rgb: [14, 165, 233] },
  { id: 177, name: 'Water', category: 'Water', color: '#38BDF8', rgb: [56, 189, 248] },

  { id: 168, name: 'Tree', category: 'Flora', color: '#2D6A4F', rgb: [45, 106, 79] },
  { id: 96, name: 'Bush', category: 'Flora', color: '#52B788', rgb: [82, 183, 136] },
  { id: 123, name: 'Grass', category: 'Flora', color: '#4ADE80', rgb: [74, 222, 128] },
  { id: 118, name: 'Flower', category: 'Flora', color: '#F43F5E', rgb: [244, 63, 94] },

  { id: 127, name: 'House', category: 'Architecture', color: '#B45309', rgb: [180, 83, 9] },
  { id: 95, name: 'Building', category: 'Architecture', color: '#94A3B8', rgb: [148, 163, 184] },
  { id: 94, name: 'Bridge', category: 'Architecture', color: '#78350F', rgb: [120, 53, 15] },
  { id: 148, name: 'Road', category: 'Architecture', color: '#334155', rgb: [51, 65, 85] },
];

export const CLASS_BY_ID = new Map<number, SemanticClass>(
  SEMANTIC_CLASSES.map((c) => [c.id, c])
);

export const DEFAULT_CLASS_ID = 156; // Sky

export interface StarterTemplate {
  id: string;
  label: string;
  paint: (labels: Uint8Array, w: number, h: number) => void;
}

function fillCircle(labels: Uint8Array, w: number, h: number, cx: number, cy: number, r: number, id: number) {
  const r2 = r * r;
  const minX = Math.max(0, Math.floor(cx - r));
  const maxX = Math.min(w - 1, Math.ceil(cx + r));
  const minY = Math.max(0, Math.floor(cy - r));
  const maxY = Math.min(h - 1, Math.ceil(cy + r));
  for (let y = minY; y <= maxY; y++) {
    const dy = y - cy;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      if (dx * dx + dy * dy <= r2) {
        labels[y * w + x] = id;
      }
    }
  }
}

function fillPolygonY(labels: Uint8Array, w: number, h: number, topYFn: (x: number) => number, bottomYFn: (x: number) => number, id: number) {
  for (let x = 0; x < w; x++) {
    const y0 = Math.max(0, Math.floor(topYFn(x)));
    const y1 = Math.min(h - 1, Math.ceil(bottomYFn(x)));
    for (let y = y0; y <= y1; y++) {
      labels[y * w + x] = id;
    }
  }
}

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    id: 'alpine-mirror',
    label: 'Alpine Mirror',
    paint: (labels, w, h) => {
      labels.fill(156); // Sky
      // Soft cloud bands
      fillCircle(labels, w, h, w * 0.22, h * 0.18, w * 0.08, 105);
      fillCircle(labels, w, h, w * 0.30, h * 0.17, w * 0.10, 105);
      fillCircle(labels, w, h, w * 0.38, h * 0.19, w * 0.07, 105);
      fillCircle(labels, w, h, w * 0.74, h * 0.22, w * 0.09, 105);
      fillCircle(labels, w, h, w * 0.82, h * 0.21, w * 0.07, 105);

      // Mountain ridge
      fillPolygonY(
        labels,
        w,
        h,
        (x) => {
          const nx = x / w;
          const peak1 = Math.exp(-Math.pow((nx - 0.32) / 0.18, 2)) * h * 0.30;
          const peak2 = Math.exp(-Math.pow((nx - 0.68) / 0.22, 2)) * h * 0.34;
          const ridge = Math.sin(nx * 18) * h * 0.015;
          return h * 0.54 - Math.max(peak1, peak2) + ridge;
        },
        () => h * 0.56,
        134 // Mountain
      );

      // Snow caps
      fillPolygonY(
        labels,
        w,
        h,
        (x) => {
          const nx = x / w;
          const peak1 = Math.exp(-Math.pow((nx - 0.32) / 0.18, 2)) * h * 0.30;
          const peak2 = Math.exp(-Math.pow((nx - 0.68) / 0.22, 2)) * h * 0.34;
          return h * 0.54 - Math.max(peak1, peak2);
        },
        (x) => {
          const nx = x / w;
          const peak1 = Math.exp(-Math.pow((nx - 0.32) / 0.18, 2)) * h * 0.30;
          const peak2 = Math.exp(-Math.pow((nx - 0.68) / 0.22, 2)) * h * 0.34;
          const mTop = h * 0.54 - Math.max(peak1, peak2);
          return mTop < h * 0.36 ? h * 0.36 + Math.sin(nx * 35) * h * 0.02 : -1;
        },
        158 // Snow
      );

      // Pine forest band
      fillPolygonY(
        labels,
        w,
        h,
        (x) => h * 0.52 + Math.sin((x / w) * 28) * h * 0.025,
        () => h * 0.62,
        168 // Tree
      );

      // Calm lake
      fillPolygonY(labels, w, h, () => h * 0.60, () => h * 0.88, 147); // River/Lake

      // Foreground meadow & rocks
      fillPolygonY(
        labels,
        w,
        h,
        (x) => h * 0.84 + Math.cos((x / w) * 6) * h * 0.03,
        () => h,
        123 // Grass
      );
      fillCircle(labels, w, h, w * 0.14, h * 0.89, w * 0.06, 149); // Rock
      fillCircle(labels, w, h, w * 0.84, h * 0.90, w * 0.05, 118); // Flower cluster
    },
  },
  {
    id: 'coastal-headland',
    label: 'Coastal Cliffs',
    paint: (labels, w, h) => {
      labels.fill(156); // Sky
      fillCircle(labels, w, h, w * 0.62, h * 0.20, w * 0.11, 105);
      fillCircle(labels, w, h, w * 0.72, h * 0.22, w * 0.08, 105);

      // Sea
      fillPolygonY(labels, w, h, () => h * 0.52, () => h * 0.82, 154);

      // Left headland cliff
      fillPolygonY(
        labels,
        w,
        h,
        (x) => {
          const nx = x / w;
          return nx < 0.45 ? h * 0.34 + nx * h * 0.48 : h + 10;
        },
        () => h * 0.78,
        149 // Rock
      );
      fillPolygonY(
        labels,
        w,
        h,
        (x) => {
          const nx = x / w;
          return nx < 0.38 ? h * 0.32 + nx * h * 0.38 : h + 10;
        },
        (x) => {
          const nx = x / w;
          return nx < 0.38 ? h * 0.40 + nx * h * 0.38 : -1;
        },
        126 // Hill
      );

      // Sandy cove
      fillPolygonY(
        labels,
        w,
        h,
        (x) => h * 0.76 + Math.sin((x / w) * 5) * h * 0.04,
        () => h,
        153 // Sand
      );
      fillCircle(labels, w, h, w * 0.86, h * 0.84, w * 0.08, 96); // Bush
    },
  },
  {
    id: 'meadow-pavilion',
    label: 'Meadow Pavilion',
    paint: (labels, w, h) => {
      labels.fill(156); // Sky
      fillCircle(labels, w, h, w * 0.28, h * 0.22, w * 0.10, 105);
      // Distant rolling hills
      fillPolygonY(
        labels,
        w,
        h,
        (x) => h * 0.50 + Math.sin((x / w) * 5.2) * h * 0.06,
        () => h * 0.68,
        126 // Hill
      );
      // Meadow
      fillPolygonY(labels, w, h, () => h * 0.65, () => h, 123);
      // Trees on left
      fillCircle(labels, w, h, w * 0.18, h * 0.54, w * 0.11, 168);
      fillCircle(labels, w, h, w * 0.30, h * 0.58, w * 0.09, 168);
      // House / pavilion
      fillPolygonY(
        labels,
        w,
        h,
        (x) => (x > w * 0.56 && x < w * 0.76 ? h * 0.50 : h + 10),
        () => h * 0.70,
        127 // House
      );
      // Winding path
      fillPolygonY(
        labels,
        w,
        h,
        () => h * 0.70,
        () => h,
        123
      );
      for (let y = Math.floor(h * 0.70); y < h; y++) {
        const t = (y - h * 0.70) / (h * 0.30);
        const cx = w * (0.64 - t * 0.16);
        const hw = w * (0.02 + t * 0.09);
        for (let x = Math.max(0, Math.floor(cx - hw)); x < Math.min(w, Math.ceil(cx + hw)); x++) {
          labels[y * w + x] = 148; // Road
        }
      }
      // Wildflowers
      fillCircle(labels, w, h, w * 0.22, h * 0.84, w * 0.06, 118);
      fillCircle(labels, w, h, w * 0.84, h * 0.82, w * 0.07, 118);
    },
  },
];
