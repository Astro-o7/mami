import { describe, expect, it } from 'vitest';
import { downsample, normalize, pickType, plainType, toDataUrl, VOICE_RATE, VOICE_TYPES, wav } from './voice';

describe('walkie-talkie recordings', () => {
  it('downsamples 48 kHz to 8 kHz, keeping a tone', () => {
    const x = Float32Array.from({ length: 48_000 }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / 48_000));
    const y = downsample(x, 48_000);
    expect(y.length).toBe(8000);
    // still a 440 Hz tone: about 880 zero crossings a second
    let z = 0;
    for (let i = 1; i < y.length; i++) if (Math.sign(y[i]) !== Math.sign(y[i - 1])) z++;
    expect(z).toBeGreaterThan(860);
    expect(z).toBeLessThan(900);
  });
  it('turns a quiet recording up, a loud one down, never past full scale', () => {
    expect(Math.max(...normalize(Float32Array.of(0.05, -0.1)).map(Math.abs))).toBeCloseTo(0.8, 5); // at most 8×
    expect(Math.max(...normalize(Float32Array.of(0.5, -1.4)).map(Math.abs))).toBeCloseTo(0.9, 5);
  });
  it('writes a valid 8-bit WAV that every phone plays, ~160 kB for 15 s as text', () => {
    const w = wav(Float32Array.of(-1, 0, 1));
    const s = String.fromCharCode(...w.subarray(0, 4)) + String.fromCharCode(...w.subarray(8, 16));
    expect(s).toBe('RIFFWAVEfmt ');
    const v = new DataView(w.buffer);
    expect(v.getUint32(24, true)).toBe(VOICE_RATE);
    expect(v.getUint16(34, true)).toBe(8);
    expect([...w.subarray(44)]).toEqual([0, 128, 255]);
    const url = toDataUrl(wav(new Float32Array(15 * VOICE_RATE)));
    expect(url.startsWith('data:audio/wav;base64,UklGR')).toBe(true);
    expect(url.length).toBeLessThan(170_000);
  });
  it('records with the phone’s speech codec: AAC where it can (plays everywhere), else Opus, else none (WAV)', () => {
    expect(pickType(() => true)).toBe('audio/mp4;codecs=mp4a.40.2');
    const chrome = new Set(['audio/webm;codecs=opus', 'audio/webm']);
    expect(pickType((t) => chrome.has(t))).toBe('audio/webm;codecs=opus');
    expect(pickType((t) => t === 'audio/mp4')).toBe('audio/mp4'); // Safari: AAC
    expect(pickType(() => false)).toBeNull();
    expect(pickType(() => { throw new Error('old'); })).toBeNull();
    expect(VOICE_TYPES.every((t) => /^audio\/(webm|ogg|mp4|aac)/.test(t))).toBe(true); // all allowed by the Firestore rule
  });
  it('stores the type without codec details, as the Firestore rule expects', () => {
    expect(plainType('data:audio/webm;codecs=opus;base64,GkXf')).toBe('data:audio/webm;base64,GkXf');
    expect(plainType('data:audio/mp4;base64,AAAA')).toBe('data:audio/mp4;base64,AAAA');
    expect(plainType('data:audio/ogg; codecs="opus";base64,T2dn')).toBe('data:audio/ogg;base64,T2dn');
  });
});
