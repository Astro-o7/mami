// Downloads OpenTopoMap terrain tiles for Zettersfeld into public/tiles so the map has a real
// background offline (and in hosts that block third-party images). Run: node scripts/fetch-tiles.mjs
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';

const [S, W, N, E] = [46.832, 12.73, 46.892, 12.812];
const ZOOMS = [12, 13, 14, 15, 16];
const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat, z) => Math.floor(((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z);

let n = 0;
for (const z of ZOOMS) {
  for (let x = lon2x(W, z); x <= lon2x(E, z); x++) {
    for (let y = lat2y(N, z); y <= lat2y(S, z); y++) {
      const dir = new URL(`../public/tiles/${z}/${x}/`, import.meta.url);
      const file = new URL(`${y}.png`, dir);
      if (existsSync(file)) continue;
      mkdirSync(dir, { recursive: true });
      let ok = false;
      for (let attempt = 0; attempt < 3 && !ok; attempt++) {
        try {
          const sub = 'abc'[(x + y + attempt) % 3];
          const res = await fetch(`https://${sub}.tile.opentopomap.org/${z}/${x}/${y}.png`, { headers: { 'User-Agent': 'MamiSkiApp/1.0 (personal group ski app; github.com/Astro-o7/Claude-Code)' } });
          if (!res.ok) throw new Error(String(res.status));
          writeFileSync(file, Buffer.from(await res.arrayBuffer()));
          ok = true;
        } catch (e) {
          console.warn(`tile ${z}/${x}/${y} attempt ${attempt + 1}: ${e.message}`);
          await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
        }
      }
      if (!ok) continue;
      n++;
      await new Promise((r) => setTimeout(r, 150)); // be gentle with the volunteer-run tile servers
    }
  }
}
console.log(`Downloaded ${n} tiles`);
