// The route planner with what's true right now: the crew's lift reports and the pistes you want.
import { useEffect, useMemo, useState } from 'react';
import { todayStatus } from './liftAlerts';
import { FRESH_MS, type RouteOpts } from './route';
import { useStore } from './store';

/** Changes only when a route could: a new report, a report getting old, or your own setting. */
export function useRouteOpts(): RouteOpts {
  const all = useStore((s) => s.liftStatus);
  const max = useStore((s) => s.settings.routeMax);
  const today = useStore((s) => s.todayKey);
  const [tick, setTick] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const now = useMemo(() => Date.now(), [all, tick]);
  useEffect(() => {
    // look again when the next report stops counting
    const ends = all.flatMap((s) => [s.t, s.queue?.t ?? 0]).map((t) => t + FRESH_MS).filter((t) => t > now);
    if (!ends.length) return;
    const id = setTimeout(() => setTick((n) => n + 1), Math.min(...ends) - now + 1000);
    return () => clearTimeout(id);
  }, [all, now]);
  return useMemo(() => ({ lifts: todayStatus(all, today), max, now }), [all, max, today, now]);
}
