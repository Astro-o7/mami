import { useEffect, useMemo, useState } from 'react';
import { kmh, locale, t } from '../lib/i18n';
import { Icon } from '../components/icons';
import { Avatar, EmptyState, Page, PisteName, Rank, Section } from '../components/ui';
import { Rolling, Seg } from '../components/motion';
import { jumpEstimate, type DayJump } from '../lib/jumps';
import { hasNativePower } from '../lib/power';
import { fmtTime } from '../lib/geo';
import { dateKey, store, useStore } from '../lib/store';
import type { ParkJump } from '../lib/backend/types';

const secs = (ms: number) => (ms / 1000).toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const metres = (m: number) => m.toLocaleString(locale(), { maximumFractionDigits: m < 10 ? 1 : 0 });

/**
 * Your jumps: the personal best, today's, every day before, and the crew's best. The airtime is
 * measured; height and distance are estimates and say so.
 */
export function Jumps({ onBack }: { onBack: () => void }) {
  const me = useStore((s) => s.me)!;
  const air = useStore((s) => s.air);
  const stats = useStore((s) => s.stats);
  const backend = useStore((s) => s.backend)!;
  const live = useStore((s) => s.jumpsLive);
  const tracking = useStore((s) => s.tracking);
  const settingOn = useStore((s) => s.settings.jumps !== false);
  const [scope, setScope] = useState<'today' | 'trip'>('today');
  const today = dateKey();
  const [crewToday, setCrewToday] = useState<ParkJump[]>([]);
  useEffect(() => backend.onJumps(today, setCrewToday), [backend, today]);

  const all = useMemo(() => Object.values(air).flat().sort((a, b) => b.t - a.t), [air]);
  const best = all.reduce<DayJump | null>((b, j) => (!b || j.ms > b.ms ? j : b), null);
  const mine = air[today] ?? [];
  const days = Object.entries(air)
    .filter(([d, js]) => d !== today && js.length)
    .sort((a, b) => b[0].localeCompare(a[0]));

  // the crew's best airtime: today from the jumps themselves, the trip from everyone's stats
  const board = useMemo(() => {
    if (scope === 'today') {
      const by = new Map<string, { uid: string; name: string; color: string; ms: number; n: number }>();
      for (const j of crewToday) {
        const b = by.get(j.by) ?? { uid: j.by, name: j.byName, color: j.color, ms: 0, n: 0 };
        b.ms = Math.max(b.ms, j.airMs);
        b.n++;
        by.set(j.by, b);
      }
      return [...by.values()].sort((a, b) => b.ms - a.ms);
    }
    return stats
      .filter((s) => (s.air?.best ?? 0) > 0)
      .map((s) => ({ uid: s.uid, name: s.name, color: s.color, ms: s.air!.best, n: s.air!.count }))
      .sort((a, b) => b.ms - a.ms);
  }, [scope, crewToday, stats]);

  const status = hasNativePower()
    ? live
      ? { on: true, text: t('You’re on the Speeltuin: jumps are measured now, also with the screen off.', 'Je bent in de Speeltuin: sprongen worden nu gemeten, ook met het scherm uit.') }
      : { on: false, text: tracking && settingOn ? t('Switches on by itself on the Speeltuin (blue 7, from the Fasching down to the Bidner lift).', 'Gaat vanzelf aan in de Speeltuin (blauw 7, van de Fasching tot onder de Bidner-lift).') : tracking ? t('Jump detection is off (Settings › Speed).', 'Sprongmeting staat uit (Instellingen › Snelheid).') : t('Starts with your ski day, on the Speeltuin.', 'Start met je skidag, in de Speeltuin.') }
    : { on: false, text: t('In the browser, jumps are only measured with the Speeltuin tracker and the screen on. The Android and iPhone apps measure them by themselves on the Speeltuin, also with the screen off.', 'In de browser worden sprongen alleen gemeten met de Speeltuin-tracker en het scherm aan. De Android- en iPhone-app meten ze vanzelf in de Speeltuin, ook met het scherm uit.') };

  return (
    <Page title={t('Jumps', 'Sprongen')} onBack={onBack}>
      <div className="card jump-hero">
        <div className="eyebrow">{t('Personal best', 'Persoonlijk record')}</div>
        {best ? (
          <>
            <div className="jump-big num">
              <Rolling text={secs(best.ms)} />
              <span>s {t('in the air', 'in de lucht')}</span>
            </div>
            <div className="muted small">
              {new Date(best.t).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' })} · {fmtTime(best.t)}
              {best.pi ? ' · ' : ''}
              {best.pi && <PisteName id={best.pi} size="sm" />}
            </div>
            <Estimate j={best} />
          </>
        ) : (
          <div className="muted" style={{ marginTop: 6 }}>{t('No jumps yet.', 'Nog geen sprongen.')}</div>
        )}
        <div className={`jump-status ${status.on ? 'on' : ''}`}>
          <i aria-hidden="true" /> {status.text}
        </div>
      </div>

      <Section title={t('Today', 'Vandaag')} action={<span className="muted small num">{mine.length}</span>}>
        <div className="card tight">
          {!mine.length && <EmptyState icon="park">{t('No jumps today yet. Jumps are measured on the Speeltuin.', 'Vandaag nog geen sprongen. Sprongen worden gemeten in de Speeltuin.')}</EmptyState>}
          {mine
            .slice()
            .reverse()
            .map((j) => (
              <JumpRow key={j.t} j={j} best={best?.t === j.t} />
            ))}
        </div>
      </Section>

      <Section
        title={t('Crew', 'Crew')}
        action={
          <Seg style={{ padding: 2 }}>
            <button className={scope === 'today' ? 'on' : ''} onClick={() => setScope('today')} style={{ padding: '5px 10px', fontSize: 12 }}>
              {t('Today', 'Vandaag')}
            </button>
            <button className={scope === 'trip' ? 'on' : ''} onClick={() => setScope('trip')} style={{ padding: '5px 10px', fontSize: 12 }}>
              {t('Trip', 'Reis')}
            </button>
          </Seg>
        }
      >
        <div className="card tight">
          {!board.length && <div className="empty small">{t('Nobody has jumped yet.', 'Nog niemand gesprongen.')}</div>}
          {board.slice(0, 10).map((b, i) => (
            <div key={b.uid} className={`list-item ${b.uid === me.uid ? 'me-row' : ''}`}>
              <Rank i={i} />
              <Avatar uid={b.uid} name={b.name} color={b.color} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{b.uid === me.uid ? t('You', 'Jij') : b.name}</div>
                <div className="muted small">
                  {b.n} {b.n === 1 ? t('jump', 'sprong') : t('jumps', 'sprongen')}
                </div>
              </div>
              <span className="value-cell">
                {secs(b.ms)}
                <small>s</small>
              </span>
            </div>
          ))}
        </div>
      </Section>

      {days.length > 0 && (
        <Section title={t('Earlier days', 'Eerdere dagen')}>
          <div className="card tight">
            {days.map(([d, js]) => {
              const top = js.reduce((b, j) => (j.ms > b.ms ? j : b));
              return (
                <div key={d} className="list-item">
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600 }}>{new Date(d).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'short' })}</div>
                    <div className="muted small">
                      {js.length} {js.length === 1 ? t('jump', 'sprong') : t('jumps', 'sprongen')}
                    </div>
                  </div>
                  <span className="value-cell">
                    {secs(top.ms)}
                    <small>s</small>
                  </span>
                </div>
              );
            })}
          </div>
        </Section>
      )}

      <div className="muted small" style={{ margin: '16px 2px 10px' }}>
        {t(
          'Measured: the time in the air, by the motion sensor, to about 0.01 s in the app. Estimated: the height (as if landing on flat ground; on a kicker with a downhill landing you were lower) and the distance (GPS speed at take-off × airtime, ±25%). A jump only counts on the Speeltuin, at skiing speed by the GPS, so a dropped phone, a jolt on a lift or a mogul doesn’t.',
          'Gemeten: de tijd in de lucht, door de bewegingssensor, in de app tot op ongeveer 0,01 s. Geschat: de hoogte (alsof je op vlakke grond landt; op een schans met een aflopende landing was je lager) en de afstand (GPS-snelheid bij de afzet × tijd in de lucht, ±25%). Een sprong telt alleen in de Speeltuin en op skisnelheid volgens de GPS, dus een gevallen telefoon, een schok in de lift of een bult telt niet.'
        )}
      </div>
      <button className="btn ghost block" style={{ marginBottom: 24 }} onClick={() => store.set({ overlay: { kind: 'park' } })}>
        <Icon name="park" size={16} /> {t('To the Speeltuin (kicker arcs in 3D)', 'Naar de Speeltuin (sprongbogen in 3D)')}
      </button>
    </Page>
  );
}

function Estimate({ j }: { j: DayJump }) {
  const e = jumpEstimate(j.ms, j.v);
  return (
    <div className="jump-est">
      <span>
        ≈ {metres(e.height)} m <small>{t('high', 'hoog')}</small>
      </span>
      {e.distance != null && (
        <span>
          ≈ {metres(e.distance)} m <small>{t('far', 'ver')}</small>
        </span>
      )}
      <span className="muted small">{t('estimates', 'schattingen')}</span>
    </div>
  );
}

function JumpRow({ j, best }: { j: DayJump; best: boolean }) {
  const e = jumpEstimate(j.ms, j.v);
  return (
    <div className="list-item">
      <div className="ico-tile" style={best ? { color: 'var(--gold)', background: 'rgba(245,200,106,.14)' } : undefined}>
        <Icon name={best ? 'trophy' : j.src === 'park' ? 'park' : 'sparkle'} size={18} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="flex" style={{ gap: 8, fontWeight: 600 }}>
          {fmtTime(j.t)}
          {j.pi && <PisteName id={j.pi} size="sm" />}
          {j.src === 'park' && <span className="muted small">Speeltuin</span>}
        </div>
        <div className="muted small">
          ≈ {metres(e.height)} m {t('high', 'hoog')}
          {e.distance != null ? ` · ≈ ${metres(e.distance)} m ${t('far', 'ver')}` : ''}
          {j.v ? ` · ${Math.round(j.v * 3.6)} ${kmh()} ${t('take-off', 'afzet')}` : ''}
        </div>
      </div>
      <span className="value-cell">
        {secs(j.ms)}
        <small>s</small>
      </span>
    </div>
  );
}
