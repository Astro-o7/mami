// Contour lines of the real Zettersfeld, for the app's quiet background texture.
//   node scripts/contours.mjs
// Reads public/dem/zettersfeld.png (see fetch-dem.mjs) and writes public/contours.svg: every
// 25 m a thin line, every 100 m a slightly stronger one. The SVG is used as a CSS mask, so the
// colour comes from the theme. Marching squares, segments joined into lines and thinned.
import { readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const meta = JSON.parse(readFileSync(new URL('../public/dem/zettersfeld.json', import.meta.url)));
const png = PNG.sync.read(readFileSync(new URL('../public/dem/zettersfeld.png', import.meta.url)));
const N = meta.size;
const h = (c, r) => (png.data[(r * N + c) * 4] * 256 + png.data[(r * N + c) * 4 + 1]) / meta.scale;

// the ski area and a little around it (the slopes above Lienz), as grid rows and columns
const crop = { s: 46.85, n: 46.888, w: 12.76, e: 12.822 };
const col = (lng) => Math.round(((lng - meta.w) / (meta.e - meta.w)) * (N - 1));
const row = (lat) => Math.round(((meta.n - lat) / (meta.n - meta.s)) * (N - 1));
const c0 = col(crop.w), c1 = col(crop.e), r0 = row(crop.n), r1 = row(crop.s);
const W = c1 - c0, H = r1 - r0;
const SCALE = 4; // svg units per grid cell

function level(z) {
  const segs = [];
  for (let r = r0; r < r1; r++)
    for (let c = c0; c < c1; c++) {
      const a = h(c, r), b = h(c + 1, r), d = h(c, r + 1), e = h(c + 1, r + 1);
      const pts = [];
      const edge = (p, q, x0, y0, x1, y1) => {
        if ((p < z) !== (q < z)) {
          const k = (z - p) / (q - p);
          pts.push([(x0 + (x1 - x0) * k - c0) * SCALE, (y0 + (y1 - y0) * k - r0) * SCALE]);
        }
      };
      edge(a, b, c, r, c + 1, r);
      edge(b, e, c + 1, r, c + 1, r + 1);
      edge(d, e, c, r + 1, c + 1, r + 1);
      edge(a, d, c, r, c, r + 1);
      if (pts.length === 2) segs.push(pts);
      else if (pts.length === 4) segs.push([pts[0], pts[1]], [pts[2], pts[3]]);
    }
  // join segments into lines
  const key = (p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`;
  const ends = new Map();
  for (const s of segs) for (const p of s) (ends.get(key(p)) ?? ends.set(key(p), []).get(key(p))).push(s);
  const used = new Set();
  const lines = [];
  for (const s of segs) {
    if (used.has(s)) continue;
    used.add(s);
    const line = [...s];
    for (const dir of [1, 0]) {
      for (;;) {
        const tip = dir ? line[line.length - 1] : line[0];
        const next = (ends.get(key(tip)) ?? []).find((x) => !used.has(x));
        if (!next) break;
        used.add(next);
        const far = key(next[0]) === key(tip) ? next[1] : next[0];
        dir ? line.push(far) : line.unshift(far);
      }
    }
    if (line.length > 3) lines.push(line);
  }
  return lines;
}

// thin a line (Douglas-Peucker): keep the points that matter to its shape (keeps the file small)
function thin(line, tol = 0.8) {
  if (line.length < 3) return line;
  const [a, b] = [line[0], line[line.length - 1]];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  let far = 0, at = 0;
  for (let i = 1; i < line.length - 1; i++) {
    const p = line[i];
    const dist = len > 1e-9 && (a[0] !== b[0] || a[1] !== b[1]) ? Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / len : Math.hypot(p[0] - a[0], p[1] - a[1]);
    if (dist > far) (far = dist), (at = i);
  }
  if (far <= tol) return [a, b];
  return [...thin(line.slice(0, at + 1), tol).slice(0, -1), ...thin(line.slice(at), tol)];
}
// round off the grid's corners: one pass of Chaikin's corner cutting
function smooth(line) {
  const out = [line[0]];
  for (let i = 0; i < line.length - 1; i++) {
    const [a, b] = [line[i], line[i + 1]];
    out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
  }
  out.push(line[line.length - 1]);
  return out;
}
const d = (lines) => lines.map((l) => 'M' + thin(smooth(smooth(l))).map((p) => `${Math.round(p[0])} ${Math.round(p[1])}`).join('L')).join('');

let minor = '', major = '';
for (let z = Math.ceil(meta.min / 25) * 25; z < meta.max; z += 25) {
  const path = d(level(z));
  if (z % 100 === 0) major += path;
  else minor += path;
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W * SCALE} ${H * SCALE}" preserveAspectRatio="xMidYMid slice"><g fill="none" stroke="#000" stroke-linejoin="round" stroke-linecap="round"><path d="${minor}" stroke-width="0.9"/><path d="${major}" stroke-width="1.8"/></g></svg>\n`;
writeFileSync(new URL('../public/contours.svg', import.meta.url), svg);
console.log(`public/contours.svg: ${W}×${H} cells, ${(svg.length / 1024).toFixed(0)} KB`);
