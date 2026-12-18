import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Rolling, Seg } from '../components/motion';
import { AnimatePresence, m } from 'motion/react';
import { locale, t } from '../lib/i18n';
import { Avatar, MapSkeleton, Page } from '../components/ui';
import { JumpTest } from '../components/JumpTest';
import { Icon } from '../components/icons';
import { flight, KICKERS, spin, startParkTracker } from '../lib/park';
import { keepGpsActive, recordJump } from '../lib/services';
import { dateKey, store, toast, useStore } from '../lib/store';
import type { KickerSize, ParkJump } from '../lib/backend/types';

const ParkScene = lazy(() => import('../components/ParkScene').then((m) => ({ default: m.ParkScene })));

/** When you compare one person's jumps, each jump gets its own colour. */
const JUMP_COLORS = ['#2F7DF6', '#E5484D', '#F5A524', '#12A594', '#8E4EC6', '#E54666', '#0090FF', '#46A758'];

const num = (v: number, d: number) => v.toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d });

/**
 * The fun park: turn the tracker on at the top, jump, and every jump of the crew shows up as
 * an arc over the kicker. Height and distance come from the airtime and the kicker's shape.
 */
export function Park({ onBack }: { onBack: () => void }) {
  const me = useStore((s) => s.me)!;
  const backend = useStore((s) => s.backend)!;
  const [kicker, setKicker] = useState<KickerSize>('M');
  const [jumps, setJumps] = useState<ParkJump[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [play, setPlay] = useState(0);
  const [on, setOn] = useState(false);
  const [inAir, setInAir] = useState(false);
  const [pocket, setPocket] = useState(false);
  const [test, setTest] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const stop = useRef<(() => void) | null>(null);
  const kickerRef = useRef(kicker);
  kickerRef.current = kicker;

  useEffect(() => backend.onJumps(dateKey(), setJumps), [backend]);
  useEffect(() => () => {
    stop.current?.();
    keepGpsActive(false);
  }, []);

  const onKicker = useMemo(() => jumps.filter((j) => j.kicker === kicker), [jumps, kicker]);
  // everyone who jumped on this kicker today, me first
  const people = useMemo(() => {
    const m = new Map<string, { uid: string; name: string; color: string; n: number }>();
    for (const j of onKicker) {
      const p = m.get(j.by) ?? { uid: j.by, name: j.by === me.uid ? t('You', 'Jij') : j.byName.split(' ')[0], color: j.color, n: 0 };
      p.n++;
      m.set(j.by, p);
    }
    return [...m.values()].sort((a, b) => (a.uid === me.uid ? -1 : b.uid === me.uid ? 1 : a.name.localeCompare(b.name)));
  }, [onKicker, me.uid]);
  const shown = useMemo(
    () =>
      onKicker
        .filter((j) => !hidden.has(j.by))
        .map((j) => ({ ...j, f: flight(KICKERS[j.kicker as KickerSize], j.airMs) }))
        .sort((a, b) => b.t - a.t),
    [onKicker, hidden]
  );
  const solo = new Set(shown.map((j) => j.by)).size === 1;
  const colorOf = (j: (typeof shown)[number], i: number) => (solo ? JUMP_COLORS[(shown.length - 1 - i) % JUMP_COLORS.length] : j.color);
  const scene = useMemo(() => shown.map((j, i) => ({ id: j.id, color: colorOf(j, i), flight: j.f })), [shown, solo]);
  const toggle = (uid: string) =>
    setHidden((h) => {
      const n = new Set(h);
      if (n.has(uid)) n.delete(uid);
      else n.add(uid);
      return n;
    });
  const only = (uid: string) => setHidden(new Set(people.filter((p) => p.uid !== uid).map((p) => p.uid)));

  // a new jump of mine: show it straight away
  const mineCount = jumps.filter((j) => j.by === me.uid).length;
  const seen = useRef(mineCount);
  useEffect(() => {
    if (mineCount > seen.current) {
      const last = [...jumps].reverse().find((j) => j.by === me.uid);
      if (last) {
        setSelected(last.id);
        setPlay((p) => p + 1);
      }
    }
    seen.current = mineCount;
  }, [mineCount]);

  const start = async () => {
    const s = await startParkTracker(
      (j) => {
        navigator.vibrate?.(60);
        void backend.addJump({ t: Date.now(), date: dateKey(), airMs: j.airMs, v: j.v, deg: j.deg, kicker: kickerRef.current });
        // and in your own jump history (shared above already, with its kicker)
        const live = store.get().live;
        void recordJump({ t: Date.now(), ms: j.airMs, v: j.v || undefined, lat: live?.lat, lng: live?.lng, pi: live?.pi, src: 'park' }, { share: false });
      },
      setInAir
    );
    if (!s) return toast('alert', t('Motion sensor blocked', 'Bewegingssensor geblokkeerd'), t('Allow motion access in your phone settings.', 'Sta bewegingstoegang toe in je telefooninstellingen.'));
    stop.current = s;
    keepGpsActive(true);
    setOn(true);
  };
  const end = () => {
    stop.current?.();
    stop.current = null;
    keepGpsActive(false);
    setOn(false);
    setPocket(false);
  };

  const best = (key: (j: (typeof shown)[number]) => number) => shown.reduce<(typeof shown)[number] | null>((b, j) => (!b || key(j) > key(b) ? j : b), null);
  const records = [
    { label: t('Highest', 'Hoogste'), j: best((j) => j.f.height), val: (j: (typeof shown)[number]) => `${num(j.f.height, 1)} m` },
    { label: t('Furthest', 'Verste'), j: best((j) => j.f.distance), val: (j: (typeof shown)[number]) => `${num(j.f.distance, 1)} m` },
    { label: t('Most spin', 'Meeste draai'), j: best((j) => spin(j.deg)), val: (j: (typeof shown)[number]) => `${spin(j.deg)}°` }
  ];

  return (
    <Page title="Speeltuin" onBack={onBack}>
      <div className="park">
        <div className="between" style={{ margin: '4px 0 10px' }}>
          <span className="muted small">{t('Kicker size', 'Schansmaat')}</span>
          <Seg>
            {(['S', 'M', 'L'] as const).map((k) => (
              <button key={k} className={kicker === k ? 'on' : ''} onClick={() => setKicker(k)}>
                {t(...KICKERS[k].label)}
              </button>
            ))}
          </Seg>
        </div>

        {people.length > 1 && (
          <div className="chips park-people">
            <button className={`chip ${hidden.size === 0 ? 'on' : ''}`} onClick={() => setHidden(new Set())}>
              {t('Everyone', 'Iedereen')}
            </button>
            {people.some((p) => p.uid === me.uid) && (
              <button className={`chip ${solo && !hidden.has(me.uid) ? 'on' : ''}`} onClick={() => only(me.uid)}>
                {t('Just me', 'Alleen ik')}
              </button>
            )}
            {people.map((p) => (
              <button key={p.uid} className={`crew-chip ${hidden.has(p.uid) ? 'off' : 'on'}`} onClick={() => toggle(p.uid)} aria-pressed={!hidden.has(p.uid)}>
                <Avatar uid={p.uid} name={p.name} color={p.color} />
                <span>
                  <b>{p.name}</b> <span className="muted">{p.n}</span>
                </span>
              </button>
            ))}
          </div>
        )}

        <div className="park-stage">
          <Suspense fallback={<MapSkeleton className="park-scene" />}>
            <ParkScene kicker={KICKERS[kicker]} jumps={scene} selected={selected} play={play} />
          </Suspense>
          {!shown.length && <div className="park-empty muted small">{onKicker.length ? t('Everyone is switched off.', 'Iedereen staat uit.') : t('No jumps on this kicker today yet.', 'Nog geen sprongen op deze schans vandaag.')}</div>}
        </div>

        <div className="card park-tracker">
          {!on ? (
            <>
              <div className="grow">
                <b>{t('Park tracker', 'Park tracker')}</b>
                <div className="sub">{t('Keeps the screen on while you ride; the sensor stops when it goes off.', 'Houdt het scherm aan tijdens je run; de sensor stopt als het uitgaat.')}</div>
              </div>
              <button className="btn primary" onClick={start}>
                {t('Turn on', 'Aanzetten')}
              </button>
            </>
          ) : (
            <>
              <span className={`park-dot ${inAir ? 'air' : ''}`} aria-hidden="true" />
              <div className="grow">
                <b>{inAir ? t('In the air', 'In de lucht') : t('Ready', 'Klaar om te springen')}</b>
                <div className="sub">{t('Pocket screen: black, so nothing gets tapped.', 'Zakscherm: zwart, zodat er niets per ongeluk wordt aangetikt.')}</div>
              </div>
              <div className="park-actions">
                <button className="btn sm" onClick={() => setPocket(true)}>
                  {t('Pocket screen', 'Zakscherm')}
                </button>
                <button className="btn sm quiet" onClick={end}>
                  {t('Stop', 'Stop')}
                </button>
              </div>
            </>
          )}
        </div>

        {!!shown.length && (
          <div className="statgrid park-records">
            {records.map((r) => (
              <button key={r.label} className="stat" onClick={() => r.j && (setSelected(r.j.id), setPlay((p) => p + 1))}>
                <span className="label">{r.label}</span>
                <span className="value num">{r.j ? <Rolling text={r.val(r.j)} /> : '–'}</span>
                <span className="muted small">{r.j ? r.j.byName.split(' ')[0] : ''}</span>
              </button>
            ))}
          </div>
        )}

        <div className="park-list">
          <AnimatePresence initial={false}>
          {shown.map((j, i) => (
            <m.button
              layout="position"
              key={j.id}
              initial={{ opacity: 0, y: -10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.15 } }}
              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              className={`list-item ${selected === j.id ? 'on' : ''}`}
              onClick={() => (setSelected(j.id), setPlay((p) => p + 1))}
            >
              {solo ? <span className="park-swatch" style={{ background: colorOf(j, i) }} aria-hidden="true" /> : <Avatar uid={j.by} name={j.byName} color={j.color} />}
              <span style={{ flex: 1, minWidth: 0 }}>
                <b style={{ display: 'block' }}>{solo ? `${t('Jump', 'Sprong')} ${shown.length - i}` : j.by === me.uid ? t('You', 'Jij') : j.byName}</b>
                <span className="muted small num">
                  {num(j.airMs / 1000, 2)} s · {new Date(j.t).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}
                  {spin(j.deg) ? ` · ${spin(j.deg)}°` : ''}
                </span>
              </span>
              <span style={{ textAlign: 'right' }} className="num">
                <b style={{ display: 'block' }}>↑ {num(j.f.height, 1)} m</b>
                <span className="muted small">→ {num(j.f.distance, 1)} m</span>
              </span>
            </m.button>
          ))}
          </AnimatePresence>
        </div>

        <div className="muted small" style={{ margin: '14px 2px 12px' }}>
          {t(
            'Measured: time in the air (motion sensor) and spins (gyroscope). Height and distance are worked out from the airtime and the kicker size you pick; GPS is too coarse to see a landing.',
            'Gemeten: tijd in de lucht (bewegingssensor) en draaien (gyroscoop). Hoogte en afstand zijn berekend uit de tijd in de lucht en de schansmaat die je kiest; GPS is te grof om een landing te zien.'
          )}
        </div>
        <button className="btn ghost block" style={{ marginBottom: 24 }} onClick={() => setTest(true)}>
          <Icon name="bolt" size={16} /> {t('Test the jump meter first', 'Test eerst de springmeter')}
        </button>
      </div>
      {test && <JumpTest onClose={() => setTest(false)} />}

      {pocket && (
        <div className="pocket" onDoubleClick={() => setPocket(false)}>
          <span className={`park-dot ${inAir ? 'air' : ''}`} aria-hidden="true" />
          <div>{t('Park tracker on', 'Park tracker aan')}</div>
          <div className="small">{t('Double-tap to wake', 'Dubbeltik om terug te gaan')}</div>
        </div>
      )}
    </Page>
  );
}
