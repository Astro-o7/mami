// Builds a compact elevation grid of Zettersfeld from the free Terrarium DEM (AWS open data),
// used for the stylized 2D relief and the 3D mountain. Run: node scripts/fetch-dem.mjs
// Output: public/dem/zettersfeld.png (lossless; red = high byte, green = low byte of metres × 4)
//         public/dem/zettersfeld.json (bounds and size)
import { mkdirSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const [S, W, N, E] = [46.832, 12.738, 46.89, 12.822];
const Z = 14; // ~9.5 m per pixel here
const SIZE = 384; // output grid (≈ 17 m per cell)
const UA = { 'User-Agent': 'MamiSkiApp/1.0 (personal group ski app; github.com/Astro-o7/Claude-Code)' };

const lon2x = (lon) => ((lon + 180) / 360) * 2 ** Z * 256;
const lat2y = (lat) => ((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** Z * 256;

const tiles = new Map();
async function tile(tx, ty) {
  const key = `${tx}/${ty}`;
  if (!tiles.has(key)) {
    const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${tx}/${ty}.png`, { headers: UA });
    if (!res.ok) throw new Error(`DEM tile ${key}: ${res.status}`);
    tiles.set(key, PNG.sync.read(Buffer.from(await res.arrayBuffer())));
  }
  return tiles.get(key);
}
async function px(x, y) {
  const t = await tile(Math.floor(x / 256), Math.floor(y / 256));
  const i = ((Math.floor(y) % 256) * 256 + (Math.floor(x) % 256)) * 4;
  return t.data[i] * 256 + t.data[i + 1] + t.data[i + 2] / 256 - 32768;
}
// bilinear sample in global pixel space
async function sample(x, y) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const [a, b, c, d] = await Promise.all([px(x0, y0), px(x0 + 1, y0), px(x0, y0 + 1), px(x0 + 1, y0 + 1)]);
  return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
}

const out = new Uint16Array(SIZE * SIZE);
const [x0, x1, y0, y1] = [lon2x(W), lon2x(E), lat2y(N), lat2y(S)];
let min = Infinity, max = -Infinity;
for (let r = 0; r < SIZE; r++) {
  for (let c = 0; c < SIZE; c++) {
    const h = await sample(x0 + ((x1 - x0) * c) / (SIZE - 1), y0 + ((y1 - y0) * r) / (SIZE - 1));
    out[r * SIZE + c] = Math.max(0, Math.round(h * 4));
    min = Math.min(min, h);
    max = Math.max(max, h);
  }
}
mkdirSync(new URL('../public/dem/', import.meta.url), { recursive: true });
const png = new PNG({ width: SIZE, height: SIZE });
for (let i = 0; i < out.length; i++) {
  png.data[i * 4] = out[i] >> 8;
  png.data[i * 4 + 1] = out[i] & 255;
  png.data[i * 4 + 3] = 255;
}
writeFileSync(new URL('../public/dem/zettersfeld.png', import.meta.url), PNG.sync.write(png));
writeFileSync(new URL('../public/dem/zettersfeld.json', import.meta.url), JSON.stringify({ s: S, w: W, n: N, e: E, size: SIZE, scale: 4, min: Math.round(min), max: Math.round(max) }));
console.log(`DEM ${SIZE}×${SIZE}, ${Math.round(min)}–${Math.round(max)} m`);
