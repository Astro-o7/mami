import { t, locale } from '../lib/i18n';

type Shape = { deg: number; radius: number; lean: number; peak: number; dir?: 1 | -1 };

/** Points of a turn seen from above (x to the right of the skier's start, y ahead), curving round `deg` on `radius` m. */
function arc(s: Shape, steps = 24): [number, number][] {
  const side = s.dir === -1 ? 1 : -1; // left turn: to the skier's left
  const th = (Math.min(s.deg, 200) * Math.PI) / 180;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const f = (th * i) / steps;
    return [side * s.radius * (1 - Math.cos(f)), s.radius * Math.sin(f)];
  });
}

/**
 * The average and the hardest turn drawn side by side, to the same scale: the track from above
 * (its real radius in metres) and a skier from behind leaning as far as you did.
 */
export function TurnShapes({ avg, max }: { avg: Shape; max: Shape }) {
  const shapes = [
    { s: avg, label: t('Average turn', 'Gemiddelde bocht'), color: 'var(--accent, #7cc4ff)' },
    { s: max, label: t('Hardest turn', 'Sterkste bocht'), color: 'var(--gold, #f5c86a)' }
  ];
  // one scale for both tracks, so a wide and a tight turn look as they are
  const pts = shapes.map(({ s }) => arc(s));
  const span = Math.max(4, ...pts.flat().map(([x, y]) => Math.max(Math.abs(x), Math.abs(y))));
  const k = 44 / span;
  const deg = (x: number) => `${Math.round(x)}°`;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 12 }}>
      {shapes.map(({ s, label, color }, i) => {
        // skiing up the page, so a left turn goes left here and leans left from behind
        const p = pts[i].map(([x, y]) => `${(50 + x * k).toFixed(1)},${(56 - y * k).toFixed(1)}`);
        const lean = Math.max(0, Math.min(70, s.lean));
        return (
          <div key={label} style={{ border: '1px solid var(--card-line, var(--line))', borderRadius: 14, padding: '10px 8px 8px', textAlign: 'center' }}>
            <div className="small" style={{ fontWeight: 700 }}>{label}</div>
            <svg viewBox="0 0 100 62" width="100%" role="img" aria-label={`${label}: ${deg(s.deg)}, ${Math.round(s.radius)} m`}>
              <title>{t('From above', 'Van boven')}</title>
              <line x1="50" y1="2" x2="50" y2="60" stroke="var(--line)" strokeDasharray="2 3" />
              <polyline points={p.join(' ')} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx={p[0].split(',')[0]} cy={p[0].split(',')[1]} r="2.5" fill={color} />
            </svg>
            <div className="muted small num">
              {deg(s.deg)} · {Math.round(s.radius).toLocaleString(locale())} m
            </div>
            <svg viewBox="0 0 100 70" width="100%" role="img" aria-label={`${t('lean', 'kanteling')} ${deg(lean)}`} style={{ marginTop: 6 }}>
              <title>{t('From behind', 'Van achteren')}</title>
              <line x1="8" y1="62" x2="92" y2="62" stroke="var(--line)" strokeWidth="2" />
              {/* upright, for reference */}
              <line x1="50" y1="62" x2="50" y2="10" stroke="var(--line)" strokeDasharray="2 3" />
              <line x1="38" y1="60" x2="62" y2="60" stroke={color} strokeWidth="3" strokeLinecap="round" />
              <g transform={`rotate(${(s.dir === -1 ? 1 : -1) * lean} 50 60)`}>
                <line x1="45" y1="59" x2="48" y2="38" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                <line x1="55" y1="59" x2="52" y2="38" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                <line x1="50" y1="38" x2="50" y2="20" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
                <line x1="50" y1="26" x2="38" y2="34" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                <line x1="50" y1="26" x2="62" y2="34" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                <circle cx="50" cy="13" r="5" fill="currentColor" />
              </g>
            </svg>
            <div className="muted small num">
              {deg(lean)} · {s.peak.toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} g
            </div>
          </div>
        );
      })}
    </div>
  );
}
