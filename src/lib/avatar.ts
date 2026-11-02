// Profile pictures: cropped to a centred square and shrunk to 160 px JPEG (~10 kB), small enough
// to travel inline with the stats document so everyone's faces show without extra downloads.
import type { State } from './store';

const SIZE = 160;

export async function avatarFromFile(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const c = document.createElement('canvas');
    c.width = c.height = SIZE;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, SIZE, SIZE);
    return c.toDataURL('image/jpeg', 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Someone's picture, from your own profile or the crew's stats. */
export function photoOf(s: State, uid?: string): string | undefined {
  if (!uid) return undefined;
  if (uid === s.me?.uid) return s.me.photo;
  return s.stats.find((x) => x.uid === uid)?.photo;
}
