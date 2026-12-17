// Map matching for what the map shows: your dot (and what the crew sees) is pulled onto the lift
// line or piste you're on, so a vague GPS fix doesn't make it jump around. On a lift the line
// is exact (lifts are straight), so the dot rides it. On a piste the pull grows with how vague
// the fix is: a sharp fix stays where it is (you may be on the edge of a 40 m piste), a fix of
// ±40 m is pulled most of the way to the middle. Off the pistes nothing changes. Only for
// display and sharing: the day's analysis keeps the measured points.
import { liftById, pisteById, pisteLines } from '../data/resort';
import { pointAlong, projectOnPath } from './geo';
import type { Activity, TrackPoint } from './tracker/types';

/** further than this from the piste's line: off piste, left alone */
const OFF_PISTE = 45;

export function snapPoint(p: Pick<TrackPoint, 'lat' | 'lng' | 'acc' | 'lf' | 'la' | 'pi'>, activity: Activity): { lat: number; lng: number } {
  if (activity === 'lift' && p.lf && p.la != null) {
    const lift = liftById.get(p.lf);
    if (lift) {
      const [lat, lng] = pointAlong(lift.path, p.la);
      return { lat, lng };
    }
  }
  if (activity !== 'lift' && p.pi) {
    const piste = pisteById.get(p.pi);
    if (piste) {
      let best: { dist: number; along: number; line: (typeof piste.path) } | null = null;
      for (const line of pisteLines(piste)) {
        const pr = projectOnPath(p.lat, p.lng, line);
        if (!best || pr.dist < best.dist) best = { dist: pr.dist, along: pr.along, line };
      }
      if (best && best.dist <= OFF_PISTE) {
        const w = Math.max(0, Math.min(0.85, (p.acc - 8) / 35));
        if (w > 0) {
          const [lat, lng] = pointAlong(best.line, best.along);
          return { lat: p.lat + (lat - p.lat) * w, lng: p.lng + (lng - p.lng) * w };
        }
      }
    }
  }
  return { lat: p.lat, lng: p.lng };
}
