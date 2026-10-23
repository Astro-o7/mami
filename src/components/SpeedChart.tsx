import { useMemo, useRef, useState } from 'react';
import type { Segment, TrackPoint } from '../lib/tracker/types';
import { fmtTime } from '../lib/geo';

const W = 600;
const H = 180;
const PAD = { l: 30, r: 8, t: 22, b: 22 };

/** Speed over time; drag to scrub — the parent moves a marker on the map in sync. */
export function SpeedChart({ points, segments, onScrub, height = H }: { points: TrackPoint[]; segments: Segment[]; onScrub?: (i: number | null) => void; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);

  const model = useMemo(() => {
    if (points.length < 2) return null;
    const t0 = points[0].t;
    const t1 = points[points.length - 1].t;
    const span = Math.max(1, t1 - t0);
    let maxV = 0;
    let maxI = 0;
    points.forEach((p, i) => {
      if (p.v > maxV) {
        maxV = p.v;
        maxI = i;
      }
    });
    const top = Math.max(30, Math.ceil((maxV * 3.6) / 10) * 10 + 5);
    const x = (t: number) => PAD.l + ((t - t0) / span) * (W - PAD.l - PAD.r);
    const y = (v: number) => H - PAD.b - ((v * 3.6) / top) * (H - PAD.t - PAD.b);
    // bucket to ~1 px resolution keeping each bucket's peak so maxima survive
    const buckets = new Map<number, TrackPoint>();
    for (const p of points) {
      const bx = Math.round(x(p.t));
      const cur = buckets.get(bx);
      if (!cur || p.v > cur.v) buckets.set(bx, p);
    }
    const pts = [...buckets.entries()].sort((a, b) => a[0] - b[0]);
    let line = '';
    let lastX = -1;
    for (const [bx, p] of pts) {
      // break the line across recording gaps
      line += `${line && bx - lastX < 12 ? 'L' : 'M'}${bx},${y(p.v).toFixed(1)}`;
      lastX = bx;
    }
    const area = `${line} L${pts[pts.length - 1][0]},${H - PAD.b} L${pts[0][0]},${H - PAD.b} Z`;
    const lifts = segments.filter((s) => s.kind === 'lift').map((s) => [x(points[s.i0].t), x(points[s.i1].t)]);
    const grid = [];
    for (let v = 0; v <= top; v += top > 80 ? 20 : 10) grid.push(v);
    const hours: number[] = [];
    const h0 = new Date(t0);
    h0.setMinutes(0, 0, 0);
    for (let t = h0.getTime() + 3600_000; t < t1; t += 3600_000) hours.push(t);
    return { x, y, line, area, lifts, grid, top, maxI, hours, t0, span };
  }, [points, segments]);

  if (!model) return <div className="empty small">No speed data yet — start tracking to see your graph.</div>;

  const pick = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    const sx = ((clientX - r.left) / r.width) * W;
    const t = model.t0 + ((sx - PAD.l) / (W - PAD.l - PAD.r)) * model.span;
    let lo = 0;
    let hi = points.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (points[mid].t < t) lo = mid + 1;
      else hi = mid;
    }
    setHover(lo);
    onScrub?.(lo);
  };

  const hp = hover != null ? points[hover] : null;
  const maxP = points[model.maxI];
  return (
    <div
      className="chart"
      ref={ref}
      onPointerDown={(e) => {
        (e.target as Element).setPointerCapture?.(e.pointerId);
        pick(e.clientX);
      }}
      onPointerMove={(e) => (e.buttons || e.pointerType === 'mouse') && pick(e.clientX)}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') {
          setHover(null);
          onScrub?.(null);
        }
      }}
    >
      <svg viewBox={`0 0 ${W} ${H}`} style={{ height }} preserveAspectRatio="none">
        <defs>
          <linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#7CC4FF" stopOpacity=".55" />
            <stop offset="1" stopColor="#7CC4FF" stopOpacity="0" />
          </linearGradient>
        </defs>
        {model.lifts.map(([a, b], i) => (
          <rect key={i} x={a} y={PAD.t} width={Math.max(1, b - a)} height={H - PAD.t - PAD.b} fill="rgba(255,200,87,.1)" />
        ))}
        {model.grid.map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={model.y(v / 3.6)} y2={model.y(v / 3.6)} stroke="rgba(160,190,255,.08)" />
            <text x={PAD.l - 6} y={model.y(v / 3.6) + 4} textAnchor="end" fontSize="10" fill="#5d7099" fontWeight="600">
              {v}
            </text>
          </g>
        ))}
        {model.hours.map((t) => (
          <text key={t} x={model.x(t)} y={H - 6} textAnchor="middle" fontSize="10" fill="#5d7099" fontWeight="600">
            {new Date(t).getHours()}:00
          </text>
        ))}
        <path d={model.area} fill="url(#area)" />
        <path d={model.line} fill="none" stroke="#B9E2FF" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
        <circle cx={model.x(maxP.t)} cy={model.y(maxP.v)} r="4" fill="#FF6B6B" stroke="#fff" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        {hp && (
          <>
            <line x1={model.x(hp.t)} x2={model.x(hp.t)} y1={PAD.t} y2={H - PAD.b} stroke="#fff" strokeWidth="1" vectorEffect="non-scaling-stroke" />
            <circle cx={model.x(hp.t)} cy={model.y(hp.v)} r="4" fill="#fff" vectorEffect="non-scaling-stroke" />
          </>
        )}
      </svg>
      {hp ? (
        <div className="tip" style={{ left: `${(model.x(hp.t) / W) * 100}%` }}>
          {Math.round(hp.v * 3.6)} km/h · {fmtTime(hp.t)}
        </div>
      ) : (
        <div className="tip" style={{ left: `${(model.x(maxP.t) / W) * 100}%`, background: '#FF6B6B', color: '#fff' }}>
          Max {Math.round(maxP.v * 3.6)} km/h
        </div>
      )}
    </div>
  );
}
