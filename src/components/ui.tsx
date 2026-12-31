import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { AnimatePresence, m, useDragControls } from 'motion/react';
import { Rolling, Words } from './motion';
import { locale, t, kmh } from '../lib/i18n';
import { difficultyColor, pisteById, liftById, pisteTitle } from '../data/resort';
import { dismissToast, speedOn, useStore } from '../lib/store';
import type { RouteStep } from '../lib/route';
import { photoOf } from '../lib/avatar';
import { Icon, IconBack, type IconName } from './icons';

/** A face: the profile picture when there is one, the initials on their colour otherwise. */
export function Avatar({ name, color, size, uid, photo }: { name: string; color: string; size?: 'lg'; uid?: string; photo?: string }) {
  const known = useStore((s) => photoOf(s, uid));
  const src = photo ?? known;
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return (
    <div className={`avatar ${size ?? ''} ${src ? 'has-photo' : ''}`} style={{ background: color }}>
      {src ? <img src={src} alt="" /> : initials}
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
        {typeof value === 'number' || (typeof value === 'string' && /^[\d.,:\s]+$/.test(value)) ? <Rolling text={String(value)} /> : value}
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
    <span className={`piste-badge ${p.difficulty} ${size ?? ''}`} style={{ background: difficultyColor[p.difficulty] }} aria-label={pisteTitle(p)} title={pisteTitle(p)}>
      {p.label}
    </span>
  );
}

/** What you should know before taking this leg: closed, stopped, a queue right now, or too hard. */
function LegNews({ s }: { s: RouteStep }) {
  const [text, tone] = s.closed
    ? [t('closed, no other way', 'dicht, geen andere weg'), 'bad']
    : s.stopped
      ? [t('stopped', 'staat stil'), 'warn']
      : s.queue != null && s.queue >= 60
        ? [t(`${Math.round(s.queue / 60)} min queue`, `${Math.round(s.queue / 60)} min rij`), s.queue >= 480 ? 'warn' : '']
        : s.hard
          ? [t('no easier way', 'geen makkelijkere weg'), 'warn']
          : [];
  return text ? <span className={`pill ${tone}`}>{text}</span> : null;
}

/**
 * A route as a line-and-node diagram: each leg is a stretch of rail in its own colour (pistes
 * in their difficulty colour, lifts dotted), with a node where you change, ending at the place.
 */
export function RouteLine({ steps, to, max = 5 }: { steps: RouteStep[]; to?: string; max?: number }) {
  const shown = steps.slice(0, max);
  return (
    <ol className="route-line" aria-label={t('The way there', 'De weg erheen')}>
      {shown.map((s, i) => {
        const p = s.kind === 'ski' ? pisteById.get(s.id) : undefined;
        const min = Math.max(1, Math.round(s.seconds / 60));
        return (
          <li key={i} className={s.kind} style={p ? ({ '--leg': difficultyColor[p.difficulty] } as CSSProperties) : undefined}>
            <span className="leg" aria-hidden="true" />
            <span className="node" aria-hidden="true" />
            {s.kind === 'lift' ? (
              <span className="flex" style={{ gap: 6 }}>
                <Icon name="lift" size={14} /> {liftById.get(s.id)?.name ?? ''}
              </span>
            ) : (
              <span className="flex" style={{ gap: 6 }}>
                <PisteName id={s.id} size="sm" /> {p ? <span className="muted">{p.nick ?? p.name}</span> : null}
              </span>
            )}
            <LegNews s={s} />
            <span className="leg-min">{min} min</span>
          </li>
        );
      })}
      {steps.length > max && (
        <li className="more">
          <span className="leg" aria-hidden="true" />
          <span className="muted">{t(`${steps.length - max} more`, `nog ${steps.length - max}`)}</span>
        </li>
      )}
      {to && (
        <li className="end">
          <span className="node" aria-hidden="true" />
          <b>{to}</b>
        </li>
      )}
    </ol>
  );
}

/** While the 3D mountain loads: the real contour lines, breathing slowly, and a quiet line of text. */
export function MapSkeleton({ className = 'map' }: { className?: string }) {
  return (
    <div className={`${className} map-skeleton`} role="status" aria-label={t('Loading the mountain', 'De berg wordt geladen')}>
      <span>{t('Loading the mountain', 'De berg wordt geladen')}</span>
    </div>
  );
}

/** Rows shaped like what is coming, instead of a spinner. */
export function SkeletonRows({ rows = 3 }: { rows?: number }) {
  return (
    <div className="skeleton-rows" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton-row">
          <i className="sk-dot" />
          <i className="sk-line" style={{ width: `${70 - i * 12}%` }} />
        </div>
      ))}
    </div>
  );
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <>
      <div className="section-title">
        <Words as="h2" text={title} stagger={0.05} />
        {action}
      </div>
      {children}
    </>
  );
}

/** A spring that settles without wobbling: for things that move in and out of view. */
export const SHEET_SPRING = { type: 'spring', bounce: 0, visualDuration: 0.3 } as const;

/**
 * A bottom sheet. It slides up on a spring, and closes by sliding down: from a tap on the
 * backdrop, or by dragging the handle down (a flick is enough).
 */
export function Modal({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  const drag = useDragControls();
  const close = () => setOpen(false);
  return (
    <AnimatePresence onExitComplete={onClose}>
      {open && (
        <m.div className="modal-bg" key="sheet" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.22 }} onClick={close}>
          <m.div
            className="modal"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={SHEET_SPRING}
            drag="y"
            dragListener={false}
            dragControls={drag}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.04, bottom: 0.8 }}
            onDragEnd={(_, i) => (i.offset.y > 110 || i.velocity.y > 600) && close()}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-grab" onPointerDown={(e) => drag.start(e)} aria-hidden="true">
              <i />
            </div>
            {children}
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}

/**
 * A full-screen page over the tabs. It slides in from the right and back out when you leave,
 * by the back button or by swiping from the left edge, like a phone's own pages.
 */
export function Page({ title, onBack, children, right }: { title: string; onBack: () => void; children: ReactNode; right?: ReactNode }) {
  const [open, setOpen] = useState(true);
  const drag = useDragControls();
  const back = () => setOpen(false);
  return (
    <AnimatePresence onExitComplete={onBack}>
      {open && (
        <m.div
          className="page"
          key="page"
          initial={{ x: '35%', opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: '100%', opacity: 0.6 }}
          transition={SHEET_SPRING}
          drag="x"
          dragListener={false}
          dragControls={drag}
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={{ left: 0, right: 0.9 }}
          onDragEnd={(_, i) => (i.offset.x > 100 || i.velocity.x > 600) && back()}
        >
          <div className="page-edge" onPointerDown={(e) => drag.start(e)} aria-hidden="true" />
          <PageBody title={title} back={back} right={right}>
            {children}
          </PageBody>
        </m.div>
      )}
    </AnimatePresence>
  );
}

function PageBody({ title, back, children, right }: { title: string; back: () => void; children: ReactNode; right?: ReactNode }) {
  return (
    <>
      <div className="page-head">
        <button className="icon-btn" onClick={back} aria-label={t('Back', 'Terug')}>
          <IconBack />
        </button>
        <Words as="h2" text={title} stagger={0.05} />
        {right}
      </div>
      <div style={{ padding: '16px 16px calc(40px + var(--safe-b))' }}>{children}</div>
    </>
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
      <AnimatePresence initial={false}>
      {toasts.slice(-3).map((t) => (
        <m.div
          className={`toast ${t.tone ?? ''}`}
          key={t.id}
          layout
          initial={{ opacity: 0, y: -24, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -16, scale: 0.96, transition: { duration: 0.18 } }}
          transition={{ type: 'spring', bounce: 0, visualDuration: 0.3 }}
          // tap or flick it up to make it go away
          drag="y"
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0.6, bottom: 0.05 }}
          onDragEnd={(_, i) => (i.offset.y < -24 || i.velocity.y < -300) && dismissToast(t.id)}
          onTap={(e) => !(e.target as Element).closest?.('.toast-act') && dismissToast(t.id)}
        >
          <div className={`ico ${t.tone ?? ''}`}>
            <Icon name={t.icon} size={18} />
          </div>
          <div>
            <b>{t.title}</b>
            {t.body && <span>{t.body}</span>}
          </div>
          {t.action && (
            <button className="toast-act" onClick={t.action.run}>
              {t.action.label}
            </button>
          )}
        </m.div>
      ))}
      </AnimatePresence>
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
