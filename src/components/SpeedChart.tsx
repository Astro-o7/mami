import { useEffect, useMemo, useRef, useState } from 'react';
import { t, kmh } from '../lib/i18n';
import type { Segment, TrackPoint } from '../lib/tracker/types';
import { fmtTime } from '../lib/geo';
import { sustainedSpeed } from '../lib/tracker/analyze';
import { Icon } from './icons';

const H = 200;
const PAD = { l: 28, r: 6, t: 26, b: 22 };
const OV_H = 44;
const MIN_SPAN = 60_000; // never zoom closer than one minute

const clampWin = (a: number, b: number, t0: number, t1: number): [number, number] => {
  const span = Math.min(Math.max(b - a, MIN_SPAN), t1 - t0);
  let s = Math.max(t0, a);
  if (s + span > t1) s = t1 - span;
  return [s, s + span];
};

function idxAt(points: TrackPoint[], t: number) {
  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function tickStep(span: number) {
  const m = 60_000;
  for (const s of [m, 2 * m, 5 * m, 10 * m, 15 * m, 30 * m, 60 * m, 120 * m]) if (span / s <= 6) return s;
  return 180 * m;
}

/** Peak-preserving path for the points between two times, scaled into a box. */
function buildPath(points: TrackPoint[], ta: number, tb: number, x: (t: number) => number, y: (v: number) => number, floorY: number) {
  const i0 = Math.max(0, idxAt(points, ta) - 1);
  const i1 = Math.min(points.length - 1, idxAt(points, tb) + 1);
  const buckets = new Map<number, TrackPoint>();
  for (let i = i0; i <= i1; i++) {
    const p = points[i];
    const bx = Math.round(x(p.t) * 2) / 2;
    const cur = buckets.get(bx);
    if (!cur || p.v > cur.v) buckets.set(bx, p);
  }
  const pts = [...buckets.entries()].sort((a, b) => a[0] - b[0]);
  let line = '';
  let lastT = -Infinity;
  for (const [bx, p] of pts) {
    line += `${line && p.t - lastT < 90_000 ? 'L' : 'M'}${bx},${y(p.v).toFixed(1)}`;
    lastT = p.t;
  }
  // close each stretch of the line on its own so recording gaps (lunch) stay empty
  const area = line
    .split('M')
    .filter(Boolean)
    .map((seg) => {
      const xs = seg.split('L').map((p) => p.split(',')[0]);
      return `M${seg} L${xs[xs.length - 1]},${floorY} L${xs[0]},${floorY} Z`;
    })
    .join(' ');
  return { line, area, i0, i1 };
}

/**
 * Speed over time. One finger scrubs (the parent moves a marker on the map), two fingers
 * pinch-zoom, and the overview strip below pans and resizes the zoom window.
 */
export function SpeedChart({ points, segments, onScrub }: { points: TrackPoint[]; segments: Segment[]; onScrub?: (i: number | null) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  // draw at the real pixel width so labels are never stretched
  const [W, setW] = useState(340);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(200, Math.round(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const ovRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const t0 = points[0]?.t ?? 0;
  const t1 = points[points.length - 1]?.t ?? 1;
  // null = whole day (keeps following a live recording); reset when a different day/run is shown
  const [win, setWinRaw] = useState<[number, number] | null>(null);
  useEffect(() => setWinRaw(null), [t0]);
  const setWin = (w: [number, number] | null) => setWinRaw(w && w[1] - w[0] < (t1 - t0) * 0.995 ? w : null);

  const [a, b] = win && win[0] >= t0 && win[1] <= t1 ? win : [t0, t1];
  const span = Math.max(1, b - a);
  const zoomed = span < (t1 - t0) * 0.98;

  const model = useMemo(() => {
    if (points.length < 2) return null;
    const ia = idxAt(points, a);
    const ib = idxAt(points, b);
    let maxV = 0; // y-scale: highest reading in view
    let maxI = ia; // marker: same "held for two fixes" top speed as the stats and map
    let maxS = 0;
    for (let i = ia; i <= ib; i++) {
      maxV = Math.max(maxV, points[i].v);
      const sv = sustainedSpeed(points, i);
      if (sv > maxS) {
        maxS = sv;
        maxI = i;
      }
    }
    const top = Math.max(20, Math.ceil((maxV * 3.6 + 3) / 10) * 10);
    const x = (t: number) => PAD.l + ((t - a) / span) * (W - PAD.l - PAD.r);
    const y = (v: number) => H - PAD.b - ((v * 3.6) / top) * (H - PAD.t - PAD.b);
    const { line, area } = buildPath(points, a, b, x, y, H - PAD.b);
    const lifts = segments
      .filter((s) => s.kind === 'lift' && points[s.i1] && points[s.i1].t > a && points[s.i0].t < b)
      .map((s) => [Math.max(PAD.l, x(points[s.i0].t)), Math.min(W - PAD.r, x(points[s.i1].t))]);
    const grid: number[] = [];
    const gstep = top > 80 ? 20 : 10;
    for (let v = 0; v <= top; v += gstep) grid.push(v);
    const step = tickStep(span);
    const ticks: number[] = [];
    for (let t = Math.ceil(a / step) * step; t < b; t += step) ticks.push(t);
    return { x, y, line, area, lifts, grid, top, maxI, maxS, ticks };
  }, [points, segments, a, b, span, W]);

  const overview = useMemo(() => {
    if (points.length < 2) return null;
    let maxV = 0;
    for (const p of points) maxV = Math.max(maxV, p.v);
    const x = (t: number) => ((t - t0) / Math.max(1, t1 - t0)) * W;
    const y = (v: number) => OV_H - 3 - (v / Math.max(1, maxV)) * (OV_H - 8);
    return buildPath(points, t0, t1, x, y, OV_H);
  }, [points, t0, t1, W]);

  // ----- gestures on the main chart -----
  const pointers = useRef(new Map<number, number>());
  const pinch = useRef<{ d0: number; win: [number, number]; anchorT: number } | null>(null);
  const fracOf = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    const sx = ((clientX - r.left) / r.width) * W;
    return Math.min(1, Math.max(0, (sx - PAD.l) / (W - PAD.l - PAD.r)));
  };
  const scrubTo = (clientX: number) => {
    const i = idxAt(points, a + fracOf(clientX) * span);
    setHover(i);
    onScrub?.(i);
  };
  const zoomAround = (t: number, factor: number) => {
    const newSpan = span * factor;
    const f = (t - a) / span;
    setWin(clampWin(t - f * newSpan, t - f * newSpan + newSpan, t0, t1));
  };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAround(a + fracOf(e.clientX) * span, e.deltaY > 0 ? 1.25 : 0.8);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  // ----- gestures on the overview strip -----
  const drag = useRef<{ mode: 'pan' | 'l' | 'r'; startX: number; win: [number, number] } | null>(null);
  const ovT = (clientX: number) => {
    const r = ovRef.current!.getBoundingClientRect();
    return t0 + ((clientX - r.left) / r.width) * (t1 - t0);
  };

  if (!model || !overview)
    return (
      <div ref={boxRef} className="empty small">
        {t('No speed data yet. Start tracking to see your graph.', 'Nog geen snelheidsdata. Start met meten om je grafiek te zien.')}
      </div>
    );

  const hp = hover != null && points[hover] && points[hover].t >= a && points[hover].t <= b ? points[hover] : null;
  const maxP = points[model.maxI];
  const ovX = (t: number) => ((t - t0) / Math.max(1, t1 - t0)) * 100;

  return (
    <div ref={boxRef}>
      <div className="between" style={{ marginBottom: 8 }}>
        <span className="muted small num" style={{ fontSize: 13 }}>
          {fmtTime(a)} – {fmtTime(b)}
        </span>
        <div className="zoombar">
          <button className="icon-btn" aria-label={t('Zoom out', 'Uitzoomen')} disabled={!zoomed} onClick={() => zoomAround(hp?.t ?? a + span / 2, 2)}>
            <Icon name="minus" />
          </button>
          <button className="icon-btn" aria-label={t('Zoom in', 'Inzoomen')} disabled={span <= MIN_SPAN} onClick={() => zoomAround(hp?.t ?? a + span / 2, 0.5)}>
            <Icon name="plus" />
          </button>
          <button className="icon-btn" aria-label={t('Show whole day', 'Hele dag tonen')} disabled={!zoomed} onClick={() => setWin(null)}>
            <Icon name="reset" />
          </button>
        </div>
      </div>

      <div
        className="chart"
        ref={ref}
        onPointerDown={(e) => {
          (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
          pointers.current.set(e.pointerId, e.clientX);
          if (pointers.current.size === 2) {
            const [x1, x2] = [...pointers.current.values()];
            pinch.current = { d0: Math.max(10, Math.abs(x2 - x1)), win: [a, b], anchorT: a + fracOf((x1 + x2) / 2) * span };
          } else scrubTo(e.clientX);
        }}
        onPointerMove={(e) => {
          if (!pointers.current.has(e.pointerId)) {
            if (e.pointerType === 'mouse') scrubTo(e.clientX);
            return;
          }
          pointers.current.set(e.pointerId, e.clientX);
          if (pinch.current && pointers.current.size === 2) {
            const [x1, x2] = [...pointers.current.values()];
            const p = pinch.current;
            const newSpan = ((p.win[1] - p.win[0]) * p.d0) / Math.max(10, Math.abs(x2 - x1));
            const f = fracOf((x1 + x2) / 2);
            setWin(clampWin(p.anchorT - f * newSpan, p.anchorT - f * newSpan + newSpan, t0, t1));
          } else if (!pinch.current) scrubTo(e.clientX);
        }}
        onPointerUp={(e) => {
          pointers.current.delete(e.pointerId);
          if (pointers.current.size < 2) pinch.current = null;
        }}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          pinch.current = null;
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') {
            setHover(null);
            onScrub?.(null);
          }
        }}
        style={{ touchAction: 'pan-y' }}
      >
        <svg viewBox={`0 0 ${W} ${H}`} style={{ height: H }}>
          <defs>
            <linearGradient id="spd-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#7CC4FF" stopOpacity=".38" />
              <stop offset="1" stopColor="#7CC4FF" stopOpacity="0" />
            </linearGradient>
            <clipPath id="spd-clip">
              <rect x={PAD.l} y={0} width={W - PAD.l - PAD.r} height={H} />
            </clipPath>
          </defs>
          {model.lifts.map(([x1, x2], i) => (
            <rect key={i} x={x1} y={PAD.t} width={Math.max(1, x2 - x1)} height={H - PAD.t - PAD.b} fill="rgba(251,191,74,.08)" />
          ))}
          {model.grid.map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={W - PAD.r} y1={model.y(v / 3.6)} y2={model.y(v / 3.6)} stroke="rgba(148,178,235,.09)" vectorEffect="non-scaling-stroke" />
              <text x={PAD.l - 6} y={model.y(v / 3.6) + 4} textAnchor="end" fontSize="11" fill="#5b6b8f" fontWeight="600" fontFamily="var(--font-num)">
                {v}
              </text>
            </g>
          ))}
          {model.ticks.map((t) => (
            <text key={t} x={model.x(t)} y={H - 5} textAnchor="middle" fontSize="11" fill="#5b6b8f" fontWeight="600" fontFamily="var(--font-num)">
              {fmtTime(t)}
            </text>
          ))}
          <g clipPath="url(#spd-clip)">
            <path d={model.area} fill="url(#spd-area)" />
            <path d={model.line} fill="none" stroke="#B9E2FF" strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          </g>
          <circle cx={model.x(maxP.t)} cy={model.y(maxP.v)} r="3.5" fill="#F87171" stroke="#0a1430" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
          {hp && (
            <>
              <line x1={model.x(hp.t)} x2={model.x(hp.t)} y1={PAD.t} y2={H - PAD.b} stroke="#e8effb" strokeWidth="1" vectorEffect="non-scaling-stroke" />
              <circle cx={model.x(hp.t)} cy={model.y(hp.v)} r="3.5" fill="#e8effb" vectorEffect="non-scaling-stroke" />
            </>
          )}
        </svg>
        {hp ? (
          <div className="tip" style={{ left: `${Math.min(88, Math.max(12, (model.x(hp.t) / W) * 100))}%` }}>
            <b>{Math.round(hp.v * 3.6)}</b> {kmh()} · {fmtTime(hp.t)}
          </div>
        ) : (
          <div className="tip" style={{ left: `${Math.min(88, Math.max(12, (model.x(maxP.t) / W) * 100))}%`, background: 'var(--bad)', color: '#fff' }}>
            {t('Max', 'Max')} <b>{Math.round(model.maxS * 3.6)}</b> {kmh()}
          </div>
        )}
      </div>

      <div
        className="overview"
        ref={ovRef}
        onPointerDown={(e) => {
          (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
          const r = ovRef.current!.getBoundingClientRect();
          const px = e.clientX - r.left;
          const ax = (ovX(a) / 100) * r.width;
          const bx = (ovX(b) / 100) * r.width;
          let mode: 'pan' | 'l' | 'r' = 'pan';
          if (zoomed && Math.abs(px - ax) < 16) mode = 'l';
          else if (zoomed && Math.abs(px - bx) < 16) mode = 'r';
          else if (px < ax || px > bx) {
            // tap outside the window: centre it there (or start a 30-minute window)
            const t = ovT(e.clientX);
            const s = zoomed ? span : Math.min(30 * 60_000, t1 - t0);
            setWin(clampWin(t - s / 2, t + s / 2, t0, t1));
          }
          drag.current = { mode, startX: e.clientX, win: [a, b] };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const r = ovRef.current!.getBoundingClientRect();
          const dt = ((e.clientX - d.startX) / r.width) * (t1 - t0);
          if (d.mode === 'pan') {
            const s = d.win[1] - d.win[0];
            setWin(clampWin(d.win[0] + dt, d.win[0] + dt + s, t0, t1));
          } else if (d.mode === 'l') setWin(clampWin(Math.min(d.win[0] + dt, d.win[1] - MIN_SPAN), d.win[1], t0, t1));
          else setWin(clampWin(d.win[0], Math.max(d.win[1] + dt, d.win[0] + MIN_SPAN), t0, t1));
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <svg viewBox={`0 0 ${W} ${OV_H}`} style={{ height: OV_H }} preserveAspectRatio="none">
          <rect x="0" y="0" width={W} height={OV_H} rx="8" fill="var(--bg-2)" />
          <path d={overview.area} fill="rgba(124,196,255,.22)" />
          <path d={overview.line} fill="none" stroke="rgba(185,226,255,.6)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          {zoomed && (
            <>
              <rect x="0" y="0" width={(ovX(a) / 100) * W} height={OV_H} fill="rgba(5,10,25,.6)" />
              <rect x={(ovX(b) / 100) * W} y="0" width={W - (ovX(b) / 100) * W} height={OV_H} fill="rgba(5,10,25,.6)" />
            </>
          )}
          <rect x={(ovX(a) / 100) * W} y="1" width={Math.max(2, ((ovX(b) - ovX(a)) / 100) * W)} height={OV_H - 2} rx="6" fill="none" stroke="var(--accent)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        </svg>
        {zoomed && (
          <>
            <i style={{ position: 'absolute', top: 12, bottom: 12, left: `calc(${ovX(a)}% - 3px)`, width: 6, borderRadius: 3, background: 'var(--accent)' }} />
            <i style={{ position: 'absolute', top: 12, bottom: 12, left: `calc(${ovX(b)}% - 3px)`, width: 6, borderRadius: 3, background: 'var(--accent)' }} />
          </>
        )}
      </div>
      <div className="muted small center" style={{ marginTop: 8 }}>
        {t('Drag the graph to follow yourself on the map · pinch or use + to zoom', 'Sleep over de grafiek om jezelf op de kaart te volgen · knijp of gebruik + om te zoomen')}
      </div>
    </div>
  );
}
