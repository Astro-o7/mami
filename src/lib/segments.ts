// Sprints: the steepest 300 m of each piste, timed on their own with a crew leaderboard (the
// LINES / Strava "segment" idea). Found from the piste's own height profile, so there's nothing
// to keep up by hand. Their times travel with the piste times under the key "seg:<piste>".
import { pathLength, pointAlong } from './geo';
import { resort, type Piste } from '../data/resort';

export const SPRINT_M = 300;
export const SEG = 'seg:';

export interface Sprint {
  /** the key its times are kept under: "seg:<piste id>" */
  id: string;
  piste: string;
  /** metres along the piste where it starts and ends */
  from: number;
  to: number;
  /** height lost, m */
  drop: number;
}

let cache: Sprint[] | null = null;

/** The steepest stretch of a piste, or null when it's too short or flat to race. */
export function steepest(p: Pick<Piste, 'id' | 'path'>, len = SPRINT_M): Sprint | null {
  const total = pathLength(p.path);
  if (total < len + 120) return null;
  let best: Sprint | null = null;
  // from 30 m in: you have to cross the start line on the piste, not join it at the very top
  for (let f = 30; f + len <= total; f += 10) {
    const drop = pointAlong(p.path, f)[2] - pointAlong(p.path, f + len)[2];
    if (!best || drop > best.drop) best = { id: SEG + p.id, piste: p.id, from: Math.round(f), to: Math.round(f + len), drop: Math.round(drop) };
  }
  return best && best.drop >= 25 ? best : null;
}

/** Every piste's sprint (not the ski route or the beginner slope). */
export function sprints(): Sprint[] {
  cache ??= resort.pistes.filter((p) => p.difficulty !== 'route' && p.difficulty !== 'green').map((p) => steepest(p)).filter((s): s is Sprint => !!s);
  return cache;
}

export const sprintFor = (piste: string) => sprints().find((s) => s.piste === piste);
export const isSprint = (key: string) => key.startsWith(SEG);
export const sprintName = (name: string) => `${name}-sprint`;
