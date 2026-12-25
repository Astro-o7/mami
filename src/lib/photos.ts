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

// ---------- clips: a few seconds of video, made small in the phone ----------
// No file storage: the video goes inline into one Firestore document, like the walkie-talkie
// audio. So it is cut to 5 s, scaled to ~360p, re-encoded at a low bitrate and silent.

export const CLIP_MAX_MS = 5000;
const CLIP_SIDE = 640; // the long side: 640×360 for a landscape phone video
const CLIP_CAP = 600_000; // base64 characters, under the rules' 620 000

const readAsDataUrl = (b: Blob) =>
  new Promise<string>((ok, bad) => {
    const r = new FileReader();
    r.onload = () => ok(r.result as string);
    r.onerror = () => bad(r.error);
    r.readAsDataURL(b);
  });

/** data:video/webm;codecs=vp8;base64,… → data:video/webm;base64,… (what the rules accept) */
export function cleanVideoUrl(url: string, mime: string): string | null {
  const b64 = url.slice(url.indexOf(',') + 1);
  const kind = /mp4|quicktime/.test(mime) ? 'mp4' : /webm/.test(mime) ? 'webm' : null;
  return kind && b64 ? `data:video/${kind};base64,${b64}` : null;
}

const once = (el: HTMLElement, ev: string) => new Promise<void>((ok, bad) => {
  el.addEventListener(ev, () => ok(), { once: true });
  el.addEventListener('error', () => bad(new Error('video')), { once: true });
});

/** Plays the start of the video onto a small canvas and records that canvas. */
async function reencode(v: HTMLVideoElement, c: HTMLCanvasElement, ms: number, bps: number): Promise<string | null> {
  const types = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
  const mime = typeof MediaRecorder !== 'undefined' ? types.find((x) => MediaRecorder.isTypeSupported(x)) : undefined;
  if (!mime || !c.captureStream) return null;
  const g = c.getContext('2d')!;
  const rec = new MediaRecorder(c.captureStream(24), { mimeType: mime, videoBitsPerSecond: bps });
  const parts: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const done = new Promise<void>((ok) => (rec.onstop = () => ok()));
  v.currentTime = 0;
  await once(v, 'seeked').catch(() => {});
  let on = true;
  const draw = () => {
    if (!on) return;
    g.drawImage(v, 0, 0, c.width, c.height);
    requestAnimationFrame(draw);
  };
  draw();
  rec.start(250);
  await v.play();
  await new Promise<void>((ok) => {
    const stopAt = setTimeout(ok, ms);
    v.onended = () => (clearTimeout(stopAt), ok());
  });
  on = false;
  v.pause();
  rec.stop();
  await done;
  return cleanVideoUrl(await readAsDataUrl(new Blob(parts, { type: mime })), mime);
}

/** A video file → a small silent clip of at most 5 s, plus a poster frame. */
export async function makeClip(file: File): Promise<{ ms: number; data: string; poster: string }> {
  const url = URL.createObjectURL(file);
  try {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = url;
    await once(v, 'loadeddata');
    const full = Number.isFinite(v.duration) ? v.duration * 1000 : CLIP_MAX_MS;
    const ms = Math.round(Math.max(300, Math.min(CLIP_MAX_MS, full)));
    const k = Math.min(1, CLIP_SIDE / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas');
    c.width = Math.round((v.videoWidth * k) / 2) * 2;
    c.height = Math.round((v.videoHeight * k) / 2) * 2;
    // the poster: a frame a little way in (the first is often black)
    v.currentTime = Math.min(0.4, ms / 2000);
    await once(v, 'seeked').catch(() => {});
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
    const poster = c.toDataURL('image/jpeg', 0.62);
    let data = await reencode(v, c, ms, 450_000).catch(() => null);
    if (data && data.length > CLIP_CAP) data = await reencode(v, c, ms, 220_000).catch(() => null);
    // no recorder here (or it failed): a short, small original is fine as it is
    if (!data && full <= 5500 && file.size < (CLIP_CAP * 3) / 4) data = cleanVideoUrl(await readAsDataUrl(file), file.type);
    if (!data || data.length > CLIP_CAP) throw new Error('too big');
    return { ms, data, poster };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function addClip(file: File) {
  const backend = store.get().backend;
  if (!backend) return;
  toast('camera', t('Making your clip…', 'Je clip wordt gemaakt…'), t('The first 5 seconds, small and without sound', 'De eerste 5 seconden, klein en zonder geluid'), 6000);
  try {
    const [clip, pos] = await Promise.all([makeClip(file), whereAmI()]);
    await backend.addClip({ ms: clip.ms, data: clip.data }, { t: Date.now(), data: clip.poster, ...(pos ?? {}) });
    bumpFlag('photos');
    toast('check', t('Clip shared with the crew', 'Clip gedeeld met de crew'));
  } catch {
    toast('alert', t('Couldn’t make that clip', 'Clip maken lukte niet'), t('Try a shorter video', 'Probeer een kortere video'), 4500, 'bad');
  }
}

/** Opens the camera (or the library) for a video and shares a clip of it. */
export function pickClip() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'video/*';
  input.onchange = () => {
    const f = input.files?.[0];
    if (f) void addClip(f);
  };
  input.click();
}
