import { describe, expect, it } from 'vitest';
import { liftQueues } from './queue';
import { queueTime } from './tracker/analyze';
import { liftById } from '../data/resort';
import type { MemberStats } from './backend/types';
import type { TrackPoint } from './tracker/types';

let uid = 0;
const member = (waits: { l: string; t: number; s: number }[]) => ({ uid: `u${uid++}`, today: { waits } }) as unknown as MemberStats;

describe('lift queues', () => {
  it('takes the median of the last 40 minutes per lift', () => {
    const now = 10_000_000;
    const q = liftQueues([member([{ l: 'a', t: now - 60_000, s: 60 }, { l: 'b', t: now - 3_600_000, s: 900 }]), member([{ l: 'a', t: now - 120_000, s: 600 }]), member([{ l: 'a', t: now - 200_000, s: 120 }])], [], now);
    expect(q).toHaveLength(1); // b is too old
    expect(q[0]).toMatchObject({ lift: 'a', s: 120, n: 3, level: 'short' });
  });

  it('measures the standing time at the bottom station', () => {
    const lift = liftById.get('steinermandl')!;
    const [lat, lng] = lift.path[0];
    const pt = (t: number, dLat: number, v: number): TrackPoint => ({ t, lat: lat + dLat, lng, alt: 1800, v }) as TrackPoint;
    // skiing in from 300 m away, 4 minutes in the queue, then the ride
    const pts = [pt(0, 0.0027, 8), pt(20_000, 0.0013, 6), pt(40_000, 0.0003, 1), ...Array.from({ length: 24 }, (_, i) => pt(50_000 + i * 10_000, 0.0001, 0.3)), pt(290_000, -0.0002, 2.5)];
    const ms = queueTime(pts, pts.length - 1, 'steinermandl')!;
    expect(ms).toBeGreaterThan(240_000);
    expect(ms).toBeLessThan(260_000);
  });
});
