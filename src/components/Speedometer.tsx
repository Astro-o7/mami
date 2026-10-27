import type { Activity } from '../lib/tracker/types';
import { t } from '../lib/i18n';
import { ActivityChip } from './ui';

const SWEEP = 240;
const R = 118;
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

export function Speedometer({ kmh, maxKmh, activity, active }: { kmh: number; maxKmh: number; activity: Activity; active: boolean }) {
  const scale = maxKmh > 95 || kmh > 95 ? 140 : maxKmh > 75 || kmh > 75 ? 100 : 80;
  const deg = (Math.min(kmh, scale) / scale) * SWEEP;
  const maxDeg = (Math.min(maxKmh, scale) / scale) * SWEEP;
  const step = scale > 100 ? 20 : 10;
  const ticks = [];
  for (let v = 0; v <= scale; v += step / 2) {
    const d = (v / scale) * SWEEP;
    const major = v % step === 0 && v % (step * 2) === 0;
    const [x1, y1] = polar(d, R - 16);
    const [x2, y2] = polar(d, R - (major ? 26 : 21));
    const [tx, ty] = polar(d, R - 40);
    ticks.push(
      <g key={v}>
        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--faint)" strokeWidth={major ? 2 : 1.25} strokeLinecap="round" />
        {major && (
          <text x={tx} y={ty + 4} textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--muted)" fontFamily="var(--font-num)">
            {v}
          </text>
        )}
      </g>
    );
  }
  const [mx, my] = polar(maxDeg, R);
  return (
    <div className="speedo">
      <svg viewBox="0 0 300 262">
        <path d={arc(0, SWEEP)} stroke="var(--bg-2)" strokeWidth="10" fill="none" strokeLinecap="round" />
        {deg > 0.5 && <path d={arc(0, deg)} stroke="var(--accent)" strokeWidth="10" fill="none" strokeLinecap="round" />}
        {ticks}
        {maxKmh > 0 && (
          <g>
            <circle cx={mx} cy={my} r="6.5" fill="var(--bg)" stroke="var(--bad)" strokeWidth="2.5" />
          </g>
        )}
      </svg>
      <div className="readout">
        <div className="big" style={active ? undefined : { color: 'var(--faint)' }}>
          {active ? Math.round(kmh) : 0}
        </div>
        <div className="kmh">km/h</div>
        <div className="badge">{active ? <ActivityChip activity={activity} /> : <span className="chip">{t('Not tracking', 'Niet actief')}</span>}</div>
      </div>
    </div>
  );
}

/**
 * The dial for people who'd rather not see their speed: kilometres skied today, with the ring
 * filling up towards 3,000 m of vertical.
 */
export function DistanceDial({ km, vertical, activity, active }: { km: number; vertical: number; activity: Activity; active: boolean }) {
  const GOAL = 3000;
  const deg = Math.min(1, vertical / GOAL) * SWEEP;
  return (
    <div className="speedo">
      <svg viewBox="0 0 300 262">
        <path d={arc(0, SWEEP)} stroke="var(--bg-2)" strokeWidth="10" fill="none" strokeLinecap="round" />
        {deg > 0.5 && <path d={arc(0, deg)} stroke="var(--accent)" strokeWidth="10" fill="none" strokeLinecap="round" />}
        <text x={polar(0)[0]} y={polar(0)[1] + 26} textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--muted)" fontFamily="var(--font-num)">
          0
        </text>
        <text x={polar(SWEEP)[0]} y={polar(SWEEP)[1] + 26} textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--muted)" fontFamily="var(--font-num)">
          3000 m
        </text>
      </svg>
      <div className="readout">
        <div className="big" style={active || km ? undefined : { color: 'var(--faint)' }}>
          {km.toFixed(1)}
        </div>
        <div className="kmh">{t('km today', 'km vandaag')} · {Math.round(vertical).toLocaleString()} m ↓</div>
        <div className="badge">{active ? <ActivityChip activity={activity} /> : <span className="chip">{t('Not tracking', 'Niet actief')}</span>}</div>
      </div>
    </div>
  );
}
