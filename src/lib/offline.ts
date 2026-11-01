// No reception on the mountain: the Mami map (relief from the elevation grid) and the 3D map
// are part of the app, so they always work. The photo-style maps (snow, terrain, satellite)
// come as tiles; downloading a style fetches all of them once so the service worker keeps them.
import { useEffect, useState } from 'react';
import { ls } from './safeStorage';
import type { MapStyle } from './store';

const BOUNDS = { s: 46.832, w: 12.73, n: 46.892, e: 12.812 };
const ZOOMS = [12, 13, 14, 15, 16];
const EXT: Partial<Record<MapStyle, string>> = { snow: 'jpg', topo: 'png', satellite: 'jpg' };
export const TILE_STYLES = Object.keys(EXT) as MapStyle[];

const tx = (lng: number, z: number) => Math.floor(((lng + 180) / 360) * 2 ** z);
const ty = (lat: number, z: number) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

export function tileList(style: MapStyle): string[] {
  const out: string[] = [];
  for (const z of ZOOMS)
    for (let x = tx(BOUNDS.w, z); x <= tx(BOUNDS.e, z); x++)
      for (let y = ty(BOUNDS.n, z); y <= ty(BOUNDS.s, z); y++) out.push(`${import.meta.env.BASE_URL}tiles/${style}/${z}/${x}/${y}.${EXT[style]}`);
  return out;
}

const key = (style: MapStyle) => `mami.offline.${style}`;
export const offlineSince = (style: MapStyle) => ls.get(key(style));

/** Fetches every tile of a style, six at a time. Resolves with how many came in. */
export async function downloadStyle(style: MapStyle, onProgress: (done: number, total: number) => void): Promise<number> {
  const urls = tileList(style);
  let done = 0;
  let ok = 0;
  let i = 0;
  const worker = async () => {
    while (i < urls.length) {
      const url = urls[i++];
      try {
        if ((await fetch(url)).ok) ok++;
      } catch {
        /* a tile outside the area, or the connection dropped */
      }
      onProgress(++done, urls.length);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  if (ok > urls.length * 0.8) ls.set(key(style), new Date().toISOString().slice(0, 10));
  return ok;
}

export function useOnline() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}
