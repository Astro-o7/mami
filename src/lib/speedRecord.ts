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
