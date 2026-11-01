// Lift queues from the crew: everyone's phone knows how long they stood at the bottom station
// before boarding. The last 40 minutes of that, per lift, is a decent guess of the queue now.
import type { MemberStats } from './backend/types';

const FRESH = 40 * 60_000;

export type QueueLevel = 'short' | 'some' | 'long';
export interface Queue {
  lift: string;
  /** median wait, seconds */
  s: number;
  /** how many boardings it's based on */
  n: number;
  /** newest boarding */
  t: number;
  level: QueueLevel;
}

export const queueLevel = (s: number): QueueLevel => (s < 180 ? 'short' : s < 480 ? 'some' : 'long');

export function liftQueues(stats: MemberStats[], now = Date.now()): Queue[] {
  const by = new Map<string, { s: number; t: number }[]>();
  for (const st of stats)
    for (const w of st.today?.waits ?? []) {
      if (now - w.t > FRESH || w.t > now + 60_000) continue;
      by.set(w.l, [...(by.get(w.l) ?? []), w]);
    }
  return [...by.entries()]
    .map(([lift, ws]) => {
      const sorted = ws.map((w) => w.s).sort((a, b) => a - b);
      const s = sorted[Math.floor(sorted.length / 2)];
      return { lift, s, n: ws.length, t: Math.max(...ws.map((w) => w.t)), level: queueLevel(s) };
    })
    .sort((a, b) => b.t - a.t);
}
