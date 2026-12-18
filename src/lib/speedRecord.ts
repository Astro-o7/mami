import type { DaySummary } from './tracker/types';

/**
 * A new personal top speed, worth one quiet moment: only against earlier real days (the first
 * day sets the bar, it doesn't break it), only by a whole km/h, never twice for the same number.
 * Returns the new and the old record in km/h, or null.
 */
export function speedRecordNews(today: DaySummary, days: Record<string, DaySummary>, announcedKmh: number): { kmh: number; was: number } | null {
  if (today.simulated) return null;
  let before = 0;
  for (const [date, d] of Object.entries(days)) if (date < today.date && !d.simulated) before = Math.max(before, d.maxSpeed);
  const kmh = Math.round(today.maxSpeed * 3.6);
  const was = Math.round(before * 3.6);
  if (was <= 0 || kmh < was + 1 || kmh <= announcedKmh) return null;
  return { kmh, was };
}

interface CrewSpeed {
  uid: string;
  name: string;
  today?: { date: string; maxSpeed: number };
}

function crewTop(stats: CrewSpeed[], date: string) {
  let best: { uid: string; name: string; kmh: number } | null = null;
  for (const m of stats) {
    if (m.today?.date !== date || !m.today.maxSpeed) continue;
    const kmh = Math.round(m.today.maxSpeed * 3.6);
    if (!best || kmh > best.kmh) best = { uid: m.uid, name: m.name, kmh };
  }
  return best;
}

/**
 * Someone else just took the crew's top speed of the day: news once per number, by a whole
 * km/h, never on the first snapshot (that's the state of play, not something that happened)
 * and never about yourself (your own record has its own moment).
 */
export function crewTopNews(prev: CrewSpeed[] | null, next: CrewSpeed[], me: string | undefined, date: string, announcedKmh: number): { name: string; kmh: number; was: number } | null {
  if (!prev) return null;
  const before = crewTop(prev, date);
  const now = crewTop(next, date);
  if (!before || !now || now.uid === me) return null;
  if (now.kmh < before.kmh + 1 || now.kmh <= announcedKmh) return null;
  return { name: now.name, kmh: now.kmh, was: before.kmh };
}
