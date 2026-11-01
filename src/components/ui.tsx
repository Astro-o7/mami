import { useEffect, useRef, useState, type ReactNode } from 'react';
import { locale, t, kmh } from '../lib/i18n';
import { difficultyColor, difficultyName, pisteById, liftById } from '../data/resort';
import { speedOn, useStore } from '../lib/store';
import { Icon, IconBack, type IconName } from './icons';

export function Avatar({ name, color, size }: { name: string; color: string; size?: 'lg' }) {
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return (
    <div className={`avatar ${size ?? ''}`} style={{ background: color }}>
      {initials}
    </div>
  );
}

export function Stat({ label, value, unit, hero, icon }: { label: string; value: ReactNode; unit?: string; hero?: boolean; icon?: IconName }) {
  return (
    <div className={`stat ${hero ? 'hero' : ''}`}>
      <div className="label">
        {icon && <Icon name={icon} size={14} />}
        {label}
      </div>
      <div className="value">
        {value}
        {unit && <span className="unit">{unit}</span>}
      </div>
    </div>
  );
}

/** A piste as the crew knows it: its colour and number, like on the piste map. */
export function PisteName({ id, size }: { id: string; size?: 'sm' | 'lg' }) {
  const p = pisteById.get(id);
  if (!p) return <span>{liftById.get(id)?.name ?? 'Off piste'}</span>;
  return (
    <span className={`piste-badge ${p.difficulty} ${size ?? ''}`} style={{ background: difficultyColor[p.difficulty] }} aria-label={`${difficultyName[p.difficulty]} ${p.label}`} title={`${difficultyName[p.difficulty]} ${p.label}`}>
      {p.label}
    </span>
  );
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <>
      <div className="section-title">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </>
  );
}

export function Modal({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ width: 36, height: 4, borderRadius: 2, background: 'var(--line-2)', margin: '0 auto 8px' }} />
        {children}
      </div>
    </div>
  );
}

export function Page({ title, onBack, children, right }: { title: string; onBack: () => void; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="page">
      <div className="page-head">
        <button className="icon-btn" onClick={onBack} aria-label={t('Back', 'Terug')}>
          <IconBack />
        </button>
        <h2>{title}</h2>
        {right}
      </div>
      <div style={{ padding: '16px 16px calc(40px + var(--safe-b))' }}>{children}</div>
    </div>
  );
}

export function Switch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="switch">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <i />
    </label>
  );
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="toasts">
      {toasts.slice(-3).map((t) => (
        <div className={`toast ${t.tone ?? ''}`} key={t.id}>
          <div className={`ico ${t.tone ?? ''}`}>
            <Icon name={t.icon} size={18} />
          </div>
          <div>
            <b>{t.title}</b>
            {t.body && <span>{t.body}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <div className="empty">
      <div className="ico-tile">
        <Icon name={icon} size={22} />
      </div>
      <div>{children}</div>
    </div>
  );
}

/** Activity as a status chip: coloured dot + label, no emoji. */
export function ActivityChip({ activity, speedKmh }: { activity: 'ski' | 'lift' | 'idle'; speedKmh?: number }) {
  const fast = useStore(speedOn);
  const text = activity === 'ski' ? (speedKmh != null && fast ? `${t('Skiing', 'Skiën')} · ${speedKmh} ${kmh()}` : t('Skiing', 'Skiën')) : activity === 'lift' ? t('On a lift', 'In de lift') : t('Paused', 'Pauze');
  return (
    <span className={`chip ${activity === 'ski' ? 'good' : activity === 'lift' ? 'warn' : ''}`}>
      <i className="dot" />
      <span style={{ color: 'var(--text)' }}>{text}</span>
    </span>
  );
}

export function Rank({ i }: { i: number }) {
  return <div className={`rank r${i + 1}`}>{i + 1}</div>;
}

/**
 * A number that counts up to its value when it first shows (and eases to a new value when it
 * changes), for the big totals. Plain text when the system asks for less motion.
 */
export function CountUp({ value, format = (v) => Math.round(v).toLocaleString(locale()), ms = 900 }: { value: number; format?: (v: number) => string; ms?: number }) {
  const [shown, setShown] = useState(() => (reducedMotion() ? value : 0));
  const from = useRef(shown);
  useEffect(() => {
    if (reducedMotion()) return setShown(value);
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      const v = a + (value - a) * (1 - Math.pow(1 - k, 3));
      from.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return <span className="count-up">{format(shown)}</span>;
}

const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
