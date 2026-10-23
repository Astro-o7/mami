import type { Activity } from '../lib/tracker/types';

const SWEEP = 240;
const R = 120;
const C = 150;

function polar(deg: number, r = R): [number, number] {
  const a = ((deg - 90 - SWEEP / 2) * Math.PI) / 180;
  return [C + r * Math.cos(a), C + r * Math.sin(a)];
}

function arc(from: number, to: number, r = R) {
  const [x1, y1] = polar(from, r);
  const [x2, y2] = polar(to, r);
  return `M ${x1} ${y1} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}`;
}

const label: Record<Activity, string> = { ski: '⛷️ Skiing', lift: '🚡 On a lift', idle: '☕ Standing still' };

export function Speedometer({ kmh, maxKmh, activity, active }: { kmh: number; maxKmh: number; activity: Activity; active: boolean }) {
  const scale = maxKmh > 95 || kmh > 95 ? 140 : maxKmh > 75 || kmh > 75 ? 100 : 80;
  const deg = (Math.min(kmh, scale) / scale) * SWEEP;
  const maxDeg = (Math.min(maxKmh, scale) / scale) * SWEEP;
  const ticks = [];
  for (let v = 0; v <= scale; v += 10) {
    const d = (v / scale) * SWEEP;
    const major = v % (scale > 100 ? 20 : 20) === 0;
    const [x1, y1] = polar(d, R - 18);
    const [x2, y2] = polar(d, R - (major ? 30 : 24));
    const [tx, ty] = polar(d, R - 44);
    ticks.push(
      <g key={v}>
        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="rgba(185,226,255,.45)" strokeWidth={major ? 2.5 : 1.5} strokeLinecap="round" />
        {major && (
          <text x={tx} y={ty + 4} textAnchor="middle" fontSize="11" fontWeight="700" fill="rgba(142,163,200,.9)">
            {v}
          </text>
        )}
      </g>
    );
  }
  const [mx, my] = polar(maxDeg, R);
  return (
    <div className="speedo">
      <svg viewBox="0 0 300 270">
        <defs>
          <linearGradient id="spd" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stopColor="#7CC4FF" />
            <stop offset="0.6" stopColor="#B9E2FF" />
            <stop offset="1" stopColor="#FF8FA3" />
          </linearGradient>
          <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="6" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <path d={arc(0, SWEEP)} stroke="rgba(5,12,30,.7)" strokeWidth="18" fill="none" strokeLinecap="round" />
        {deg > 0.5 && <path d={arc(0, deg)} stroke="url(#spd)" strokeWidth="18" fill="none" strokeLinecap="round" filter="url(#glow)" style={{ transition: 'd .4s' }} />}
        {ticks}
        {maxKmh > 0 && <circle cx={mx} cy={my} r="6" fill="#FF6B6B" stroke="#fff" strokeWidth="2.5" />}
      </svg>
      <div className="readout">
        <div className="big" style={active ? undefined : { opacity: 0.3 }}>{active ? Math.round(kmh) : 0}</div>
        <div className="kmh">km/h</div>
        <div className="badge">
          {active ? <span className={`chip ${activity === 'ski' ? 'good' : activity === 'lift' ? 'warn' : ''}`}>{label[activity]}</span> : <span className="chip">Tracking off</span>}
        </div>
      </div>
    </div>
  );
}
