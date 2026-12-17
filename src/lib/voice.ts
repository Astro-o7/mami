// Walkie-talkie: short voice messages for the crew. Recorded as 8 kHz 8-bit WAV: radio
// quality, ~8 kB a second, and the one format every phone plays (the browsers' own recorders
// make webm on Android and mp4 on iPhone, which don't play on each other). Inline in the
// database like the photos, so no file storage is needed.

export const VOICE_RATE = 8000;
export const VOICE_MAX_MS = 15_000;

/** Averages a recording down to `rate` (the phone records at 44.1 or 48 kHz). */
export function downsample(input: Float32Array, from: number, rate = VOICE_RATE): Float32Array {
  if (from <= rate) return input;
  const k = from / rate;
  const out = new Float32Array(Math.floor(input.length / k));
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * k);
    const b = Math.min(input.length, Math.floor((i + 1) * k));
    let s = 0;
    for (let j = a; j < b; j++) s += input[j];
    out[i] = s / Math.max(1, b - a);
  }
  return out;
}

/** Louder to a steady level (phones in a pocket record quietly), never clipping. */
export function normalize(x: Float32Array): Float32Array {
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  if (peak < 1e-4) return x;
  const g = Math.min(8, 0.9 / peak);
  return x.map((v) => v * g);
}

/** 8-bit mono PCM WAV. */
export function wav(samples: Float32Array, rate = VOICE_RATE): Uint8Array {
  const out = new Uint8Array(44 + samples.length);
  const v = new DataView(out.buffer);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + samples.length, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate, true); // bytes a second
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  str(36, 'data');
  v.setUint32(40, samples.length, true);
  for (let i = 0; i < samples.length; i++) out[44 + i] = Math.max(0, Math.min(255, Math.round((samples[i] + 1) * 127.5)));
  return out;
}

export function toDataUrl(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:audio/wav;base64,${btoa(s)}`;
}

/** Biggest clip as text (the Firestore rule allows a bit more): 15 s at up to ~200 kbit/s. */
export const VOICE_MAX_CHARS = 500_000;
/** Speech codec bit rate: like a WhatsApp voice note, clear and small (15 s ≈ 60 kB). */
const VOICE_BPS = 32_000;

/**
 * What the phone's own recorder can make, best first. AAC in MP4 plays on every phone, so it comes
 * first; then Opus (Chrome/Android), which iPhones from iOS 15 also play.
 */
export const VOICE_TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/aac'];
export function pickType(supported: (t: string) => boolean): string | null {
  return VOICE_TYPES.find((t) => { try { return supported(t); } catch { return false; } }) ?? null;
}

/** Drops codec details from a data: URL's type (`data:audio/webm;codecs=opus;base64,` → `data:audio/webm;base64,`). */
export const plainType = (url: string) => url.replace(/^data:([a-z]+\/[a-z0-9.+-]+)[^,]*?;base64,/i, 'data:$1;base64,');

/** A data: URL for a recording, with the codec part of its type dropped (`data:audio/webm;base64,…`). */
export function blobUrl(b: Blob): Promise<string> {
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(plainType(String(r.result)));
    r.onerror = () => fail(r.error);
    r.readAsDataURL(b);
  });
}

type Rec = { stop: () => Promise<{ data: string; ms: number } | null>; cancel: () => void };

/** Records from the microphone until stop(); resolves with a data: URL and the clip's length. */
export async function record(): Promise<Rec> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  const MR = typeof MediaRecorder === 'undefined' ? null : MediaRecorder;
  const type = MR ? pickType((t) => MR.isTypeSupported(t)) : null;
  return MR && type ? recordCodec(stream, MR, type) : recordWav(stream);
}

/** The phone's speech codec (AAC or Opus), like a WhatsApp voice note. */
function recordCodec(stream: MediaStream, MR: typeof MediaRecorder, type: string): Rec {
  const rec = new MR(stream, { mimeType: type, audioBitsPerSecond: VOICE_BPS });
  const parts: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const done = new Promise<void>((ok) => (rec.onstop = () => ok()));
  const t0 = performance.now();
  rec.start();
  let t1 = 0;
  const end = () => {
    if (rec.state !== 'inactive') {
      t1 = performance.now();
      rec.stop();
    }
    stream.getTracks().forEach((tr) => tr.stop());
  };
  return {
    async stop() {
      end();
      await done;
      const ms = Math.min(VOICE_MAX_MS, Math.round(t1 - t0));
      if (ms < 400 || !parts.length) return null; // a tap, not a message
      const data = await blobUrl(new Blob(parts, { type: rec.mimeType || type }));
      return data.length < VOICE_MAX_CHARS ? { data, ms } : null;
    },
    cancel: end
  };
}

/** Fallback for phones without a recorder (iOS before 14.3): 8 kHz WAV, small but telephone-like. */
function recordWav(stream: MediaStream): Rec {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  const src = ctx.createMediaStreamSource(stream);
  // ScriptProcessor is old but works everywhere a WebView runs (AudioWorklet doesn't on older iPhones)
  const node = ctx.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];
  const t0 = performance.now();
  node.onaudioprocess = (e) => {
    if (performance.now() - t0 <= VOICE_MAX_MS) chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
  };
  src.connect(node);
  node.connect(ctx.destination);
  const end = () => {
    node.disconnect();
    src.disconnect();
    stream.getTracks().forEach((tr) => tr.stop());
    void ctx.close();
  };
  return {
    async stop() {
      end();
      const n = chunks.reduce((a, c) => a + c.length, 0);
      const ms = Math.round((n / ctx.sampleRate) * 1000);
      if (ms < 400) return null; // a tap, not a message
      const all = new Float32Array(n);
      let o = 0;
      for (const c of chunks) all.set(c, (o += c.length) - c.length);
      return { data: toDataUrl(wav(normalize(downsample(all, ctx.sampleRate)))), ms };
    },
    cancel: end
  };
}

let playing: HTMLAudioElement | null = null;
/** Plays a message (stopping one that is still playing); resolves when done. */
export function play(data: string): Promise<void> {
  playing?.pause();
  const a = new Audio(data);
  playing = a;
  return new Promise((ok, fail) => {
    a.onended = () => ok();
    a.onerror = () => fail(new Error('play'));
    a.play().catch(fail);
  });
}
