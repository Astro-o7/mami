// Kept apart from the 3D map, so screens that only need this don't pull the 3D engine in.

/** Position on a flat track at time t (linear between points), or null outside it. */
export function trackAt(flat: number[], t: number): { lat: number; lng: number; v: number } | null {
  const n = flat.length / 4;
  if (n < 2 || t < flat[0] || t > flat[(n - 1) * 4]) return null;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (flat[mid * 4] <= t) lo = mid;
    else hi = mid;
  }
  const a = lo * 4;
  const b = hi * 4;
  // gaps over 5 min are breaks: stay put at the last point
  if (flat[b] - flat[a] > 300_000) return { lat: flat[a + 1], lng: flat[a + 2], v: 0 };
  const k = (t - flat[a]) / Math.max(1, flat[b] - flat[a]);
  return { lat: flat[a + 1] + (flat[b + 1] - flat[a + 1]) * k, lng: flat[a + 2] + (flat[b + 2] - flat[a + 2]) * k, v: flat[a + 3] + (flat[b + 3] - flat[a + 3]) * k };
}
