// Photos for the crew wall: shrunk to a small JPEG in the browser so they fit in a Firestore
// document, and pinned where they were taken.
import { t } from './i18n';
import { bumpFlag, store, toast } from './store';

const MAX_SIDE = 720;

async function shrink(file: File): Promise<string> {
  const bmp = await createImageBitmap(file); // applies the camera's EXIF rotation
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c.toDataURL('image/jpeg', 0.62);
}

/** Your position: the live track if it's fresh, otherwise one quick GPS fix. */
async function whereAmI(): Promise<{ lat: number; lng: number } | null> {
  const live = store.get().live;
  if (live && Date.now() - live.t < 5 * 60_000) return { lat: live.lat, lng: live.lng };
  if (!('geolocation' in navigator)) return null;
  return new Promise((res) =>
    navigator.geolocation.getCurrentPosition(
      (p) => res({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => res(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60_000 }
    )
  );
}

export async function addPhoto(file: File, caption?: string) {
  const backend = store.get().backend;
  if (!backend) return;
  try {
    const [data, pos] = await Promise.all([shrink(file), whereAmI()]);
    await backend.addPhoto({ t: Date.now(), data, caption: caption?.trim() || undefined, ...(pos ?? {}) });
    bumpFlag('photos');
    toast('check', t('Photo shared with the crew', 'Foto gedeeld met de crew'), pos ? undefined : t('No location, so it’s not on the map.', 'Geen locatie, dus niet op de kaart.'));
  } catch {
    toast('alert', t('Couldn’t add that photo', 'Foto toevoegen lukte niet'), undefined, 4500, 'bad');
  }
}

/** Opens the camera (or the photo library) and shares the result. */
export function pickPhoto() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = () => {
    const f = input.files?.[0];
    if (f) void addPhoto(f);
  };
  input.click();
}
