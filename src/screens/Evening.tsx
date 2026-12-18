import { useEffect, useMemo, useState } from 'react';
import { locale, t, runsWord } from '../lib/i18n';
import { Icon, type IconName } from '../components/icons';
import { Avatar, CountUp, Page, Section } from '../components/ui';
import { VoteCard } from '../components/Games';
import { AWARDS } from './Recap';
import type { KickerSize, MemberStats, ParkJump } from '../lib/backend/types';
import { fmtKm } from '../lib/geo';
import { flight, KICKERS, spin } from '../lib/park';
import { extraOn, speedOn, toast, useStore } from '../lib/store';
import { useWeather, weatherIcon } from '../lib/weather';
import { liftById } from '../data/resort';
import { NO_QUEUE } from '../lib/queue';

const num = (v: number, d = 0) => v.toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d });

interface Highlight {
  icon: IconName;
  title: string;
  who: { name: string; color: string; me: boolean };
  value: string;
}

/**
 * The evening summary for the whole crew, ready from 17:00: what the group did together,
 * who won what, the Speeltuin records, the vote and tomorrow's weather. Shareable as text
 * for the group chat.
 */
export function Evening({ date, onBack }: { date: string; onBack: () => void }) {
  const extras = useStore((s) => extraOn(s, 'vote'));
  const me = useStore((s) => s.me)!;
  const backend = useStore((s) => s.backend)!;
  const stats = useStore((s) => s.stats);
  const fast = useStore(speedOn);
  const wx = useWeather();
  const [jumps, setJumps] = useState<ParkJump[]>([]);
  useEffect(() => backend.onJumps(date, setJumps), [backend, date]);

  const today = useMemo(() => stats.filter((s) => s.today?.date === date && (s.today.skiDistance > 0 || s.today.runs > 0)), [stats, date]);
  const total = {
    km: today.reduce((a, s) => a + s.today!.skiDistance, 0),
    vertical: today.reduce((a, s) => a + s.today!.vertical, 0),
    runs: today.reduce((a, s) => a + s.today!.runs, 0),
    lifts: today.reduce((a, s) => a + (s.today!.lifts ?? 0), 0)
  };
  const who = (s: { by?: string; uid?: string; name?: string; byName?: string; color: string }) => {
    const uid = s.uid ?? s.by!;
    return { name: uid === me.uid ? t('You', 'Jij') : (s.name ?? s.byName ?? '?').split(' ')[0], color: s.color, me: uid === me.uid };
  };

  const highlights: Highlight[] = useMemo(() => {
    const out: Highlight[] = [];
    for (const a of AWARDS) {
      if (a.speed && !fast) continue;
      const best = today
        .map((s) => ({ s, v: a.pick(s.today!) }))
        .filter((x): x is { s: MemberStats; v: number } => x.v != null && x.v > 0)
        .sort((x, y) => (a.lowest ? x.v - y.v : y.v - x.v))[0];
      if (best) out.push({ icon: a.icon, title: t(...a.title), who: who(best.s), value: a.fmt(best.v) });
    }
    const vert = today.slice().sort((a, b) => b.today!.vertical - a.today!.vertical)[0];
    if (vert) out.splice(1, 0, { icon: 'mountain', title: t('Most vertical', 'Meeste hoogtemeters'), who: who(vert), value: `${num(vert.today!.vertical)} m` });
    // the longest queue anyone stood in today, for sympathy
    const waits = today.flatMap((s) => (s.today!.waits ?? []).filter((w) => !NO_QUEUE.has(w.l)).map((w) => ({ s, w }))).sort((a, b) => b.w.s - a.w.s)[0];
    if (waits && waits.w.s >= 120)
      out.push({ icon: 'clock', title: `${t('Longest queue', 'Langste wachtrij')} · ${liftById.get(waits.w.l)?.name ?? ''}`, who: who(waits.s), value: `${Math.round(waits.w.s / 60)} min` });
    return out;
  }, [today, fast, me.uid]);

  const park = useMemo(() => {
    // the Speeltuin kickers (jumps elsewhere on the mountain have no kicker to draw an arc over)
    const onKickers = jumps.filter((j) => j.kicker !== '-');
    if (!onKickers.length) return null;
    const withF = onKickers.map((j) => ({ j, f: flight(KICKERS[j.kicker as KickerSize], j.airMs) }));
    const high = withF.slice().sort((a, b) => b.f.height - a.f.height)[0];
    const far = withF.slice().sort((a, b) => b.f.distance - a.f.distance)[0];
    const twist = withF.filter((x) => spin(x.j.deg) > 0).sort((a, b) => b.j.deg - a.j.deg)[0];
    return { n: onKickers.length, high, far, twist };
  }, [jumps]);

  const tomorrow = wx?.days[1];

  const share = async () => {
    const lines = [
      `${t('Mami evening summary', 'Mami avondoverzicht')} · ${new Date(date).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })}`,
      `${today.length} ${t('skiers', 'skiërs')} · ${fmtKm(total.km)} km · ${num(total.vertical)} ${t('m down', 'm omlaag')} · ${total.runs} ${runsWord(total.runs)}`,
      '',
      ...highlights.map((h) => `• ${h.title}: ${h.who.me ? me.name.split(' ')[0] : h.who.name} (${h.value})`),
      ...(park ? [`• ${t('Speeltuin', 'Speeltuin')}: ${park.n} ${t('jumps', 'sprongen')}, ${t('highest', 'hoogste')} ${park.high.j.byName.split(' ')[0]} ${num(park.high.f.height, 1)} m`] : []),
      ...(tomorrow ? ['', `${t('Tomorrow', 'Morgen')}: ${Math.round(tomorrow.max)}°${tomorrow.snow >= 1 ? `, ${Math.round(tomorrow.snow)} cm ${t('fresh snow', 'verse sneeuw')}` : ''}`] : []),
      '',
      'Snow happy together ❄'
    ];
    const text = lines.join('\n');
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        toast('check', t('Copied', 'Gekopieerd'), t('Paste it in the group chat.', 'Plak het in de groepsapp.'));
      }
    } catch {
      /* share sheet closed */
    }
  };

  return (
    <Page
      title={t('Evening summary', 'Avondoverzicht')}
      onBack={onBack}
      right={
        <button className="icon-btn" onClick={share} aria-label={t('Share', 'Delen')}>
          <Icon name="share" />
        </button>
      }
    >
      <div className="card evening-hero contour">
        <div className="eyebrow">{new Date(date).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        <div className="evening-total num">
          <CountUp value={total.km} format={(v) => fmtKm(v)} />
          <span> km {t('together', 'samen')}</span>
        </div>
        <div className="muted">
          {today.length} {t('skiers', 'skiërs')} · {num(total.vertical)} {t('m down', 'm omlaag')} · {total.runs} {runsWord(total.runs)} · {total.lifts} {t('lift rides', 'liftritten')}
        </div>
        <div className="evening-faces">
          {today.slice(0, 14).map((s) => (
            <Avatar key={s.uid} uid={s.uid} name={s.name} color={s.color} />
          ))}
          {today.length > 14 && <span className="avatar more">+{today.length - 14}</span>}
        </div>
      </div>

      {highlights.length > 0 && (
        <Section title={t('Highlights', 'Hoogtepunten')}>
          <div className="card tight">
            {highlights.map((h) => (
              <div key={h.title} className={`list-item ${h.who.me ? 'me-row' : ''}`}>
                <div className="ico-tile" style={{ color: 'var(--gold)', background: 'rgba(245,200,106,.12)' }}>
                  <Icon name={h.icon} size={18} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="muted small">{h.title}</div>
                  <b>{h.who.name}</b>
                </div>
                <span className="value-cell" style={{ fontSize: 16 }}>
                  {h.value}
                </span>
              </div>
            ))}
          </div>
        </Section>
      )}

      {park && fast && (
        <Section title={`Speeltuin · ${park.n} ${t('jumps', 'sprongen')}`}>
          <div className="grid3 statgrid">
            {[
              { label: t('Highest', 'Hoogste'), x: park.high, v: `${num(park.high.f.height, 1)} m` },
              { label: t('Furthest', 'Verste'), x: park.far, v: `${num(park.far.f.distance, 1)} m` },
              ...(park.twist ? [{ label: t('Most spin', 'Meeste draai'), x: park.twist, v: `${spin(park.twist.j.deg)}°` }] : [])
            ].map((r) => (
              <div key={r.label} className="stat">
                <div className="label">{r.label}</div>
                <div className="value" style={{ fontSize: 21 }}>{r.v}</div>
                <div className="muted small">{who(r.x.j).name}</div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {extras && (
        <Section title={t('Vote: crash, style & MVP', 'Stemmen: crash, stijl & MVP')}>
          <VoteCard date={date} />
        </Section>
      )}

      {tomorrow && wx && (
        <Section title={t('Tomorrow', 'Morgen')}>
          <div className="card flex" style={{ gap: 12 }}>
            <div className="ico-tile">
              <Icon name={weatherIcon(tomorrow.code)} size={20} />
            </div>
            <div style={{ flex: 1 }}>
              <b className="num">
                {Math.round(tomorrow.max)}° / {Math.round(tomorrow.min)}°
              </b>
              <div className="muted small">
                {tomorrow.snow >= 1 ? `❄ ${Math.round(tomorrow.snow)} cm ${t('fresh snow', 'verse sneeuw')}` : t('No snow expected', 'Geen sneeuw verwacht')}
                {tomorrow.wind >= 60 ? ` · ${t('strong gusts', 'harde windstoten')}` : ''}
              </div>
            </div>
          </div>
        </Section>
      )}

      <button className="btn primary block mt2" onClick={share} style={{ marginBottom: 24 }}>
        <Icon name="share" size={18} /> {t('Share in the group chat', 'Deel in de groepsapp')}
      </button>
    </Page>
  );
}
