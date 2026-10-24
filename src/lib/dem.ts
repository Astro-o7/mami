// Elevation grid of Zettersfeld (public/dem/zettersfeld.png, built by scripts/fetch-dem.mjs) plus the
// stylized "Mami" relief drawn from it for the 2D map.

export interface Dem {
  s: number;
  w: number;
  n: number;
  e: number;
  size: number;
  data: Float32Array; // metres, row-major from the north-west corner
  min: number;
  max: number;
}

let loading: Promise<Dem | null> | null = null;

export function loadDem(): Promise<Dem | null> {
  loading ??= (async () => {
    try {
      const base = import.meta.env.BASE_URL;
      const meta = await (await fetch(`${base}dem/zettersfeld.json`)).json();
      // heights are packed into a lossless PNG: red = high byte, green = low byte of metres × scale
      const img = new Image();
      img.src = `${base}dem/zettersfeld.png`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = meta.size;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0);
      const px = ctx.getImageData(0, 0, meta.size, meta.size).data;
      const data = new Float32Array(meta.size * meta.size);
      for (let i = 0; i < data.length; i++) data[i] = (px[i * 4] * 256 + px[i * 4 + 1]) / meta.scale;
      return { ...meta, data } as Dem;
    } catch {
      return null;
    }
  })();
  return loading;
}

/** Elevation at fractional grid coordinates (col, row), bilinear. */
export function gridHeight(d: Dem, c: number, r: number): number {
  const n = d.size - 1;
  c = Math.min(n, Math.max(0, c));
  r = Math.min(n, Math.max(0, r));
  const c0 = Math.floor(c);
  const r0 = Math.floor(r);
  const c1 = Math.min(n, c0 + 1);
  const r1 = Math.min(n, r0 + 1);
  const fx = c - c0;
  const fy = r - r0;
  const a = d.data[r0 * d.size + c0];
  const b = d.data[r0 * d.size + c1];
  const cc = d.data[r1 * d.size + c0];
  const dd = d.data[r1 * d.size + c1];
  return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + cc * (1 - fx) * fy + dd * fx * fy;
}

export const toGrid = (d: Dem, lat: number, lng: number): [number, number] => [((lng - d.w) / (d.e - d.w)) * (d.size - 1), ((d.n - lat) / (d.n - d.s)) * (d.size - 1)];

export function heightAt(d: Dem, lat: number, lng: number): number {
  const [c, r] = toGrid(d, lat, lng);
  return gridHeight(d, c, r);
}

// --- stylized relief ---------------------------------------------------------

type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/** Elevation ramp in the Mami palette: deep valley navy → forest teal → snow. */
export const RAMP: [number, RGB][] = [
  [600, hex('#16264d')],
  [1200, hex('#1f4560')],
  [1650, hex('#2c6070')],
  [1900, hex('#5f8aa0')],
  [2000, hex('#c9dcec')],
  [2150, hex('#e9f1fa')],
  [2400, hex('#ffffff')]
];

export function rampColor(h: number): RGB {
  if (h <= RAMP[0][0]) return RAMP[0][1];
  for (let i = 1; i < RAMP.length; i++) {
    if (h <= RAMP[i][0]) {
      const [h0, c0] = RAMP[i - 1];
      const [h1, c1] = RAMP[i];
      const k = (h - h0) / (h1 - h0);
      return [c0[0] + (c1[0] - c0[0]) * k, c0[1] + (c1[1] - c0[1]) * k, c0[2] + (c1[2] - c0[2]) * k];
    }
  }
  return RAMP[RAMP.length - 1][1];
}

let reliefCache: string | null = null;

/**
 * Draws the stylized relief: hypsometric tint, soft hillshade from the north-west, and
 * 50 m / 250 m contour lines. Returns a data URL to drape over the map's bounds.
 */
export function renderRelief(d: Dem, px = 1024): string {
  if (reliefCache) return reliefCache;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = px;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(px, px);
  const step = (d.size - 1) / (px - 1);
  // metres per grid cell (for slope), roughly square here
  const cell = ((d.e - d.w) * 111_320 * Math.cos((((d.n + d.s) / 2) * Math.PI) / 180)) / (d.size - 1);
  const az = (315 * Math.PI) / 180;
  const alt = (40 * Math.PI) / 180;
  const h = new Float32Array(px * px);
  for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) h[y * px + x] = gridHeight(d, x * step, y * step);
  for (let y = 0; y < px; y++) {
    for (let x = 0; x < px; x++) {
      const i = y * px + x;
      const hl = h[y * px + Math.max(0, x - 1)];
      const hr = h[y * px + Math.min(px - 1, x + 1)];
      const hu = h[Math.max(0, y - 1) * px + x];
      const hd = h[Math.min(px - 1, y + 1) * px + x];
      const dzdx = (hr - hl) / (2 * cell * step);
      const dzdy = (hd - hu) / (2 * cell * step);
      const slope = Math.atan(Math.hypot(dzdx, dzdy));
      const aspect = Math.atan2(dzdy, -dzdx);
      const shade = Math.max(0, Math.cos(alt) * Math.cos(slope) + Math.sin(alt) * Math.sin(slope) * Math.cos(az - aspect));
      let [r, g, b] = rampColor(h[i]);
      // light faces brighten, shadow faces turn a cool blue rather than grey
      const k = 0.62 + 0.55 * shade;
      r = r * k;
      g = g * k;
      b = b * Math.min(1.15, k + 0.08);
      // contours: thin every 50 m, stronger every 250 m
      const band = Math.floor(h[i] / 50);
      if (band !== Math.floor(hr / 50) || band !== Math.floor(hd / 50)) {
        const major = Math.floor(h[i] / 250) !== Math.floor(hr / 250) || Math.floor(h[i] / 250) !== Math.floor(hd / 250);
        const a = major ? 0.22 : 0.1;
        r *= 1 - a;
        g *= 1 - a;
        b *= 1 - a * 0.6;
      }
      img.data[i * 4] = Math.min(255, r);
      img.data[i * 4 + 1] = Math.min(255, g);
      img.data[i * 4 + 2] = Math.min(255, b);
      img.data[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  reliefCache = canvas.toDataURL('image/jpeg', 0.9);
  return reliefCache;
}
