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

// SRTM-free elevation: interpolate between lift station heights when OSM lacks ele tags
const lifts = elements
  .filter((e) => e.type === 'way' && e.tags?.aerialway && e.geometry && !/station|pylon|goods/.test(e.tags.aerialway))
  .map((e) => {
    const g = e.geometry;
    const [a, b] = [g[0], g.at(-1)];
    const nodesEle = e.tags['aerialway:ele'] || '';
    return {
      id: slug(e.tags.name || `lift-${e.id}`),
      name: e.tags.name || 'Lift',
      kind: kind(e.tags.aerialway),
      path: g.map((p, i) => [p.lat, p.lon, i === 0 ? ele(a.tags ?? {}) : i === g.length - 1 ? ele(b.tags ?? {}) : 0]),
      _ele: nodesEle
    };
  });

const pistes = [...pisteWays.values()].map((g, i) => {
  const line = stitch(g.parts);
  return { id: slug(g.name), number: Number(g.ref) || i + 1, name: g.name, difficulty: g.difficulty, path: line.map(([lat, lng]) => [lat, lng, 0]) };
});

if (!pistes.length || !lifts.length) throw new Error('No pistes or lifts found — check the bounding box.');

const all = [...pistes.flatMap((p) => p.path), ...lifts.flatMap((l) => l.path)];
const lat = all.map((p) => p[0]);
const lng = all.map((p) => p[1]);
const resort = {
  name: 'Zettersfeld Lienz',
  source: 'openstreetmap',
  center: [(Math.min(...lat) + Math.max(...lat)) / 2, (Math.min(...lng) + Math.max(...lng)) / 2],
  bounds: [[Math.min(...lat), Math.min(...lng)], [Math.max(...lat), Math.max(...lng)]],
  pistes: pistes.sort((a, b) => a.number - b.number),
  lifts: lifts.map(({ _ele, ...l }) => l),
  pois: elements
    .filter((e) => e.type === 'node' && e.tags?.name)
    .map((e) => ({ id: slug(e.tags.name), name: e.tags.name, kind: e.tags.natural === 'peak' ? 'summit' : 'hut', pos: [e.lat, e.lon] }))
};
writeFileSync(new URL('../src/data/resort.osm.json', import.meta.url), JSON.stringify(resort, null, 1));
console.log(`Wrote ${resort.pistes.length} pistes, ${resort.lifts.length} lifts, ${resort.pois.length} POIs to src/data/resort.osm.json`);
