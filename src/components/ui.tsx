import type { ReactNode } from 'react';
import { difficultyColor, pisteById, liftById } from '../data/resort';
import { useStore } from '../lib/store';
import { IconBack } from './icons';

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

export function Stat({ label, value, unit, hero, icon }: { label: string; value: ReactNode; unit?: string; hero?: boolean; icon?: string }) {
  return (
    <div className={`stat ${hero ? 'hero' : ''}`}>
      <div className="label">
        {icon && <span>{icon}</span>}
        {label}
      </div>
      <div className="value">
        {value}
        {unit && <span className="unit">{unit}</span>}
      </div>
    </div>
  );
}

export function PisteName({ id }: { id: string }) {
  const p = pisteById.get(id);
  if (!p) return <span>{liftById.get(id)?.name ?? 'Off piste'}</span>;
  return (
    <span className="flex" style={{ gap: 8 }}>
      <i className="diff" style={{ background: difficultyColor[p.difficulty] }} />
      <span>
        <span className="muted num">{p.number}</span> {p.name}
      </span>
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
        <div style={{ width: 40, height: 5, borderRadius: 3, background: 'var(--line-2)', margin: '0 auto 8px' }} />
        {children}
      </div>
    </div>
  );
}

export function Page({ title, onBack, children, right }: { title: string; onBack: () => void; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="page">
      <div className="page-head">
        <button className="icon-btn" onClick={onBack} aria-label="Back">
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
        <div className="toast" key={t.id}>
          <div className="ico">{t.icon}</div>
          <div>
            <b>{t.title}</b>
            {t.body && <span>{t.body}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}
