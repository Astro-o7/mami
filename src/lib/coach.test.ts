import { describe, expect, it } from 'vitest';
import { store } from './store';
import { runTalk } from './coach';
import type { DayTurn } from './turns';

const turns = (left: number, right: number): DayTurn[] =>
  Array.from({ length: 10 }, (_, i) => ({ t: i * 1000, dir: (i % 2 ? -1 : 1) as 1 | -1, ms: 1000, deg: 60, lean: i % 2 ? right : left, peak: 1.2, v: 10 }));

describe('the voice coach', () => {
  it('names the weaker side, the top speed and the sprint, in Dutch', () => {
    store.set({ settings: { ...store.get().settings, lang: 'nl' } });
    const s = runTalk({ turns: turns(35, 28), maxSpeed: 15, sprint: { name: 'Fasching-sprint', ms: 24_300, rank: 2, of: 5 } });
    expect(s).toContain('10 bochten, carvescore');
    expect(s).toContain('naar rechts kantel je 7 graden minder');
    expect(s).toContain('Sterkste bocht 35 graden');
    expect(s).toContain('Topsnelheid 54 kilometer per uur');
    expect(s).toContain('Fasching-sprint: 24,3 seconden, plaats 2 van 5');
  });
  it('praises an even run, says nothing it does not know, and speaks English too', () => {
    store.set({ settings: { ...store.get().settings, lang: 'en' } });
    const s = runTalk({ turns: turns(32, 31) });
    expect(s).toContain('Left and right just as deep');
    expect(s).not.toContain('Top speed');
    expect(runTalk({ turns: [] })).toBe('Run done.');
  });
});
