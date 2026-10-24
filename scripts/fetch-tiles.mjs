// Downloads background tiles for Zettersfeld into public/tiles/<style>/ so the map works offline
// (and in hosts that block third-party images). Run: node scripts/fetch-tiles.mjs
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';

const [S, W, N, E] = [46.832, 12.73, 46.892, 12.812];
const ZOOMS = [12, 13, 14, 15, 16];
const UA = { 'User-Agent': 'MamiSkiApp/1.0 (personal group ski app; github.com/Astro-o7/Claude-Code)' };
const STYLES = {
  // clean white relief, like a printed piste map
  snow: { ext: 'jpg', url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/${z}/${y}/${x}` },
  topo: { ext: 'png', url: (z, x, y, a) => `https://${'abc'[(x + y + a) % 3]}.tile.opentopomap.org/${z}/${x}/${y}.png` },
  satellite: { ext: 'jpg', url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}` }
};
const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat, z) => Math.floor(((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z);

for (const [name, style] of Object.entries(STYLES)) {
  let n = 0;
  for (const z of ZOOMS) {
    for (let x = lon2x(W, z); x <= lon2x(E, z); x++) {
      for (let y = lat2y(N, z); y <= lat2y(S, z); y++) {
        const dir = new URL(`../public/tiles/${name}/${z}/${x}/`, import.meta.url);
        const file = new URL(`${y}.${style.ext}`, dir);
        if (existsSync(file)) continue;
        mkdirSync(dir, { recursive: true });
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const res = await fetch(style.url(z, x, y, attempt), { headers: UA });
            if (!res.ok) throw new Error(String(res.status));
            writeFileSync(file, Buffer.from(await res.arrayBuffer()));
            n++;
            break;
          } catch (e) {
            console.warn(`${name} ${z}/${x}/${y} attempt ${attempt + 1}: ${e.message}`);
            await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
          }
        }
        await new Promise((r) => setTimeout(r, 100)); // be gentle with the tile servers
      }
    }
  }
  console.log(`${name}: downloaded ${n} tiles`);
}
