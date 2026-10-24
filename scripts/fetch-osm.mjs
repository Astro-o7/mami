// Replaces the approximate built-in piste map with exact OpenStreetMap geometry.
// Run on a machine with internet access:  npm run fetch-osm
// Writes src/data/resort.osm.json, which the app uses automatically when present.
import { writeFileSync } from 'node:fs';

const BBOX = '46.83,12.725,46.895,12.815'; // Zettersfeld ski area incl. the valley gondola
const query = `[out:json][timeout:90];
(
  way["piste:type"="downhill"](${BBOX});
  relation["piste:type"="downhill"](${BBOX});
  way["aerialway"~"gondola|chair_lift|drag_lift|t-bar|j-bar|platter|rope_tow|magic_carpet|cable_car|mixed_lift"](${BBOX});
  node["natural"="peak"](${BBOX});
  node["amenity"~"restaurant|cafe|bar|fast_food"](${BBOX});
  way["amenity"~"restaurant|cafe|bar"](${BBOX});
  node["aerialway"="station"](${BBOX});
);
out geom tags;`;

// Overpass refuses anonymous clients, so identify ourselves; try mirrors in turn.
const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
let raw;
for (const url of MIRRORS) {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'User-Agent': 'MamiSkiApp/1.0 (personal group ski app; github.com/Astro-o7/Claude-Code)', Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ data: query })
    });
    if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
    raw = await res.json();
    console.log(`Fetched from ${url}`);
    break;
  } catch (e) {
    console.warn(`Overpass mirror ${url} failed: ${e.message}`);
  }
}
if (!raw) throw new Error('All Overpass mirrors failed');
const { elements } = raw;
// keep the raw answer so lift and hut names can be checked by hand
writeFileSync(new URL('../src/data/osm-raw.json', import.meta.url), JSON.stringify(raw));

const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const diff = (t) => (t['piste:difficulty'] === 'novice' || t['piste:difficulty'] === 'easy' ? 'blue' : t['piste:difficulty'] === 'intermediate' ? 'red' : t['piste:difficulty'] === 'advanced' || t['piste:difficulty'] === 'expert' ? 'black' : t['piste:difficulty'] === 'freeride' || t['piste:grooming'] === 'backcountry' ? 'route' : 'red');
const kind = (a) => ({ gondola: 'gondola', cable_car: 'gondola', chair_lift: 'chair4', 't-bar': 'tbar', drag_lift: 'tbar', j_bar: 'tbar', platter: 'button', rope_tow: 'button', magic_carpet: 'button' })[a] ?? 'chair4';
const ele = (t) => (t.ele ? Number(String(t.ele).replace(/[^0-9.]/g, '')) : 0);

// Pistes in OSM are often split over several ways; group them by name/ref.
const pisteWays = new Map();
for (const e of elements) {
  if (e.type !== 'way' || !e.tags?.['piste:type'] || e.tags['piste:type'] !== 'downhill' || !e.geometry) continue;
  if (e.tags.area === 'yes') continue;
  const name = e.tags['piste:name'] || e.tags.name || (e.tags['piste:ref'] || e.tags.ref ? `Piste ${e.tags['piste:ref'] || e.tags.ref}` : null);
  if (!name) continue;
  const key = slug(name);
  const g = pisteWays.get(key) ?? { name, ref: e.tags['piste:ref'] || e.tags.ref, difficulty: diff(e.tags), parts: [] };
  g.parts.push(e.geometry.map((p) => [p.lat, p.lon]));
  pisteWays.set(key, g);
}

// stitch parts end-to-start greedily; keep the longest chain
function stitch(parts) {
  const rest = parts.map((p) => p.slice());
  let line = rest.shift();
  const d = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * 0.68);
  while (rest.length) {
    let best = -1, flip = false, atEnd = true, bd = 0.0008;
    rest.forEach((p, i) => {
      const cands = [[d(line.at(-1), p[0]), false, true], [d(line.at(-1), p.at(-1)), true, true], [d(line[0], p.at(-1)), false, false], [d(line[0], p[0]), true, false]];
      for (const [dist, f, end] of cands) if (dist < bd) (bd = dist), (best = i), (flip = f), (atEnd = end);
    });
    if (best < 0) break;
    let p = rest.splice(best, 1)[0];
    if (flip) p = p.reverse();
    line = atEnd ? [...line, ...p.slice(1)] : [...p.slice(0, -1), ...line];
  }
  return line;
}

// ---- keep only the Zettersfeld ski area (the query box also catches Hochstein and town) ----
const AREA = { s: 46.854, n: 46.886, w: 12.775, e: 12.816 };
const inArea = ([lat, lng]) => lat >= AREA.s && lat <= AREA.n && lng >= AREA.w && lng <= AREA.e;
const mostlyIn = (pts) => pts.filter(inArea).length >= pts.length * 0.6;

// ---- real elevation from the free Terrarium DEM (AWS open data), sampled at z14 ----
const { PNG } = await import('pngjs');
const Z = 14;
const tileCache = new Map();
async function demTile(x, y) {
  const key = `${x}/${y}`;
  if (!tileCache.has(key)) {
    const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`, { headers: { 'User-Agent': 'MamiSkiApp/1.0' } });
    if (!res.ok) throw new Error(`DEM tile ${key}: ${res.status}`);
    tileCache.set(key, PNG.sync.read(Buffer.from(await res.arrayBuffer())));
  }
  return tileCache.get(key);
}
async function elevation(lat, lng) {
  const n = 2 ** Z;
  const fx = ((lng + 180) / 360) * n;
  const fy = ((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  const tile = await demTile(Math.floor(fx), Math.floor(fy));
  const px = Math.min(255, Math.floor((fx % 1) * 256));
  const py = Math.min(255, Math.floor((fy % 1) * 256));
  const i = (py * 256 + px) * 4;
  return Math.round(tile.data[i] * 256 + tile.data[i + 1] + tile.data[i + 2] / 256 - 32768);
}
const withAlt = async (path) => Promise.all(path.map(async ([lat, lng]) => [lat, lng, await elevation(lat, lng)]));

const lifts = [];
for (const e of elements) {
  if (e.type !== 'way' || !e.tags?.aerialway || !e.geometry || /station|pylon|goods/.test(e.tags.aerialway)) continue;
  const g = e.geometry.map((p) => [p.lat, p.lon]);
  if (!inArea(g[g.length - 1]) && !inArea(g[0])) continue; // the gondola starts in town but tops out on the mountain
  let path = await withAlt(g);
  if (path[0][2] > path[path.length - 1][2]) path = path.reverse(); // bottom → top
  lifts.push({ id: slug(e.tags.name || `lift-${e.id}`), name: e.tags.name || 'Lift', kind: kind(e.tags.aerialway), path });
}

const pistes = [];
let i = 0;
for (const g of pisteWays.values()) {
  const line = stitch(g.parts);
  if (!mostlyIn(line)) continue;
  let path = await withAlt(line);
  if (path[0][2] < path[path.length - 1][2]) path = path.reverse(); // top → bottom
  const route = /route/i.test(g.name);
  pistes.push({ id: slug(g.name), number: Number(g.ref) || ++i + 20, name: g.name, difficulty: route ? 'route' : g.difficulty, path });
}

if (!pistes.length || !lifts.length) throw new Error('No pistes or lifts found — check the bounding box.');

const center = (e) => (e.type === 'node' ? [e.lat, e.lon] : e.geometry ? [e.geometry.reduce((a, p) => a + p.lat, 0) / e.geometry.length, e.geometry.reduce((a, p) => a + p.lon, 0) / e.geometry.length] : null);
const pois = [];
for (const e of elements) {
  const t = e.tags ?? {};
  if (!t.name) continue;
  const isHut = /restaurant|cafe|bar/.test(t.amenity ?? '');
  const isPeak = t.natural === 'peak';
  if (!isHut && !isPeak) continue;
  const pos = center(e);
  if (!pos || !inArea(pos)) continue;
  if (pois.some((p) => p.name === t.name)) continue;
  pois.push({ id: slug(t.name), name: t.name, kind: isPeak ? 'summit' : 'hut', pos });
}

const all = [...pistes.flatMap((p) => p.path), ...lifts.flatMap((l) => l.path)].filter(inArea);
const lat = all.map((p) => p[0]);
const lng = all.map((p) => p[1]);
const resort = {
  name: 'Zettersfeld Lienz',
  source: 'openstreetmap',
  center: [(Math.min(...lat) + Math.max(...lat)) / 2, (Math.min(...lng) + Math.max(...lng)) / 2],
  bounds: [[Math.min(...lat), Math.min(...lng)], [Math.max(...lat), Math.max(...lng)]],
  pistes: pistes.sort((a, b) => a.number - b.number),
  lifts,
  pois
};
writeFileSync(new URL('../src/data/resort.osm.json', import.meta.url), JSON.stringify(resort, null, 1));
console.log(`Wrote ${resort.pistes.length} pistes, ${resort.lifts.length} lifts, ${resort.pois.length} POIs to src/data/resort.osm.json`);
for (const l of lifts) console.log(`  lift ${l.name}: ${l.path[0][2]} → ${l.path[l.path.length - 1][2]} m`);
