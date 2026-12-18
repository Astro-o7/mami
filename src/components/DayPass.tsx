import { useEffect, useMemo, useState } from 'react';
import { renderPass, sharePicture } from '../lib/passImage';
import { toast } from '../lib/store';
import { Icon } from './icons';
import { Modal } from './ui';
import { t, kmh, locale, runsWord } from '../lib/i18n';
import { difficultyColor, pisteById } from '../data/resort';
import { fmtKm, fmtTime } from '../lib/geo';
import type { DaySummary, TrackPoint } from '../lib/tracker/types';

const W = 320;
const H = 190;
const PAD = 14;

/**
 * The day as a lift pass: the route drawn like a piste map (each run in its piste's colour, the
 * lifts as thin lines between their stations), the numbers set like the print on a ticket, the
 * real contour lines behind it. Made to be screenshotted.
 */
export function DayPass({ day, points, name, fast }: { day: DaySummary; points: TrackPoint[]; name: string; fast: boolean }) {
  const drawing = useMemo(() => draw(day, points), [day, points]);
  const date = new Date(day.date).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase());
  const lifts = day.lifts.length;
  const stats: [string, string, string?][] = [
    [t('Skied', 'Geskied'), fmtKm(day.skiDistance), 'km'],
    [t('Vertical', 'Hoogtemeters'), Math.round(day.vertical).toLocaleString(locale()), 'm'],
    fast ? [t('Top', 'Top'), String(Math.round(day.maxSpeed * 3.6)), kmh()] : [t('Lift rides', 'Liftritten'), String(lifts)],
    [runsWord(day.runs.length).replace(/^./, (c) => c.toUpperCase()), String(day.runs.length)],
    fast ? [t('Lift rides', 'Liftritten'), String(lifts)] : [t('Lifts', 'Liften'), fmtKm(day.liftDistance), 'km'],
    [t('On the mountain', 'Op de berg'), day.firstLift && day.lastRun ? `${fmtTime(day.firstLift)}–${fmtTime(day.lastRun)}` : '–']
  ];
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const share = async () => {
    setBusy(true);
    try {
      const blob = await renderPass({
        eyebrow: 'Mami · Zettersfeld',
        date,
        name,
        stats,
        footer: 'mami-tracker.vercel.app',
        drawing: drawing && { w: W, h: H, lifts: drawing.lifts, runs: drawing.runs.map((r) => ({ pts: r.pts, color: r.paint, black: r.black })) },
      });
      const how = await sharePicture(blob, `mami-${day.date}.png`, t('My day on the mountain', 'Mijn dag op de berg'));
      if (how === 'unsupported') setShown(URL.createObjectURL(blob)); // no share sheet here: show it, to keep or screenshot
    } catch {
      toast('alert', t('Could not make the picture', 'Plaatje maken lukte niet'), undefined, 4000, 'bad');
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => () => void (shown && URL.revokeObjectURL(shown)), [shown]);
  return (
    <>
    <section className="day-pass" aria-label={t('Your day', 'Je dag')}>
      <header>
        <span className="eyebrow">Mami · Zettersfeld</span>
        <span className="pass-date">{date}</span>
      </header>
      <div className="pass-name">{name}</div>
      {drawing && (
        <svg viewBox={`0 0 ${W} ${H}`} className="pass-route" role="img" aria-label={t('Your route today', 'Je route vandaag')}>
          {drawing.lifts.map((l, i) => (
            <g key={`l${i}`} className="pass-lift">
              <line x1={l[0][0]} y1={l[0][1]} x2={l[1][0]} y2={l[1][1]} />
              <circle cx={l[0][0]} cy={l[0][1]} r={3} />
              <circle cx={l[1][0]} cy={l[1][1]} r={3} />
            </g>
          ))}
          {drawing.runs.map((r, i) => (
            <polyline key={`c${i}`} points={r.d} className={`pass-casing ${r.black ? 'black' : ''}`} />
          ))}
          {drawing.runs.map((r, i) => (
            <polyline key={`r${i}`} points={r.d} stroke={r.color} className="pass-run" />
          ))}
        </svg>
      )}
      <div className="pass-perf" aria-hidden="true" />
      <dl className="pass-stats">
        {stats.map(([k, v, u]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>
              {v}
              {u && <small>{u}</small>}
            </dd>
          </div>
        ))}
      </dl>
    </section>
    <button className="btn block pass-share" onClick={share} disabled={busy}>
      <Icon name="share" size={18} /> {busy ? t('Making the picture', 'Plaatje maken') : t('Share your day', 'Deel je dag')}
    </button>
    {shown && (
      <Modal onClose={() => setShown(null)}>
        <img src={shown} alt={t('Your day as a picture', 'Je dag als plaatje')} className="pass-picture" />
        <p className="muted small center" style={{ margin: '10px 0 4px' }}>
          {t('Press and hold the picture to save or send it.', 'Houd het plaatje ingedrukt om het te bewaren of te versturen.')}
        </p>
        <a className="btn block" href={shown} download={`mami-${day.date}.png`}>
          {t('Download', 'Downloaden')}
        </a>
      </Modal>
    )}
    </>
  );
}

function draw(day: DaySummary, pts: TrackPoint[]) {
  if (pts.length < 2 || !day.runs.length) return null;
  let s = Infinity, n = -Infinity, w = Infinity, e = -Infinity;
  const used = [...day.runs, ...day.lifts];
  for (const r of used)
    for (let i = r.i0; i <= Math.min(r.i1, pts.length - 1); i++) {
      const p = pts[i];
      s = Math.min(s, p.lat);
      n = Math.max(n, p.lat);
      w = Math.min(w, p.lng);
      e = Math.max(e, p.lng);
    }
  if (!Number.isFinite(s)) return null;
  // metres, so the mountain keeps its shape; fit into the box, centred
  const k = Math.cos((((s + n) / 2) * Math.PI) / 180);
  const spanX = Math.max((e - w) * k, 1e-5);
  const spanY = Math.max(n - s, 1e-5);
  const scale = Math.min((W - PAD * 2) / spanX, (H - PAD * 2) / spanY);
  const ox = (W - spanX * scale) / 2;
  const oy = (H - spanY * scale) / 2;
  const xy = (p: { lat: number; lng: number }): [number, number] => [ox + (p.lng - w) * k * scale, oy + (n - p.lat) * scale];
  const runs = day.runs.map((r) => {
    const i1 = Math.min(r.i1, pts.length - 1);
    const step = Math.max(1, Math.floor((i1 - r.i0) / 120));
    const line: [number, number][] = [];
    for (let i = r.i0; i <= i1; i += step) line.push(xy(pts[i]));
    line.push(xy(pts[i1]));
    const diff = r.primary ? pisteById.get(r.primary)?.difficulty : undefined;
    return {
      pts: line,
      d: line.map((q) => q.map((v) => v.toFixed(1)).join(',')).join(' '),
      color: diff ? (diff === 'black' ? 'var(--piste-black)' : difficultyColor[diff]) : 'var(--muted)',
      // the same without CSS variables, for the picture
      paint: diff ? difficultyColor[diff] : '#93a3bd',
      black: diff === 'black',
    };
  });
  const lifts = day.lifts.filter((l) => l.i1 < pts.length).map((l) => [xy(pts[l.i0]), xy(pts[l.i1])] as const);
  return { runs, lifts };
}
