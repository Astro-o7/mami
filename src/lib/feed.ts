// "Today in the crew": what happened, newest first, made only from things the app already
// knows for certain (no guessing): first lifts, jumps, photos, meetups and lift reports.
import type { IconName } from '../components/icons';
import type { LiftStatus, Meetup, MemberStats, ParkJump, Photo, SnowReport } from './backend/types';
import { snowEmoji, snowLabel } from './snow';
import { liftById, pisteById } from '../data/resort';
import { t, locale } from './i18n';

export interface FeedItem {
  t: number;
  icon: IconName;
  uid: string;
  name: string;
  color: string;
  text: string;
}

const first = (n: string) => n.split(' ')[0];
const secs = (ms: number) => (ms / 1000).toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function crewFeed(o: { date: string; me: string; stats: MemberStats[]; jumps: ParkJump[]; photos: Photo[]; meetups: Meetup[]; lifts: LiftStatus[]; snow?: SnowReport[]; sporty: boolean; dayStart: number }): FeedItem[] {
  const out: FeedItem[] = [];
  const who = (uid: string) => o.stats.find((s) => s.uid === uid);
  const you = (uid: string, name: string) => (uid === o.me ? t('You', 'Jij') : first(name));
  for (const s of o.stats) {
    if (s.today?.date === o.date && s.today.firstLift) out.push({ t: s.today.firstLift, icon: 'lift', uid: s.uid, name: s.name, color: s.color, text: `${you(s.uid, s.name)} ${t('took the first lift of the day', 'nam de eerste lift van de dag')}` });
  }
  if (o.sporty) {
    // the best jump per person today, not every hop
    const best = new Map<string, ParkJump>();
    for (const j of o.jumps) if (j.date === o.date && (!best.has(j.by) || j.airMs > best.get(j.by)!.airMs)) best.set(j.by, j);
    for (const j of best.values()) out.push({ t: j.t, icon: 'park', uid: j.by, name: j.byName, color: j.color, text: `${you(j.by, j.byName)} ${t('jumped', 'sprong')} ${secs(j.airMs)} s ${t('in the air', 'in de lucht')}${j.kicker !== '-' ? ' (Speeltuin)' : ''}` });
  }
  for (const p of o.photos) if (p.t >= o.dayStart) out.push({ t: p.t, icon: p.clip ? 'play' : 'camera', uid: p.by, name: p.byName, color: p.color, text: `${you(p.by, p.byName)} ${p.clip ? t('shared a clip', 'deelde een clip') : t('shared a photo', 'deelde een foto')}${p.caption ? `: “${p.caption}”` : ''}` });
  for (const m of o.meetups)
    if (m.createdAt >= o.dayStart && m.id !== 'seed') {
      const s = who(m.by);
      out.push({ t: m.createdAt, icon: m.kind === 'sos' ? 'alert' : 'pin', uid: m.by, name: m.byName, color: s?.color ?? '#94a3b8', text: m.kind === 'sos' ? `${you(m.by, m.byName)} ${t('asked for help', 'vroeg om hulp')}` : `${you(m.by, m.byName)} ${t('called a meetup', 'maakte een afspraak')}: ${m.title}` });
    }
  for (const l of o.lifts)
    if (l.date === o.date && l.how === 'report') {
      const s = who(l.by);
      const lift = liftById.get(l.lift)?.name ?? l.lift;
      const state = { open: t('is running', 'draait'), closed: t('is closed', 'is dicht'), stopped: t('has stopped', 'staat stil') }[l.state];
      out.push({ t: l.t, icon: 'lift', uid: l.by, name: l.byName, color: s?.color ?? '#94a3b8', text: `${you(l.by, l.byName)}: ${lift} ${state}` });
    }
  for (const r of o.snow ?? [])
    if (r.date === o.date) {
      const s = who(r.by);
      const p = pisteById.get(r.piste);
      out.push({ t: r.t, icon: 'snow', uid: r.by, name: r.byName, color: s?.color ?? '#94a3b8', text: `${you(r.by, r.byName)}: ${p ? (p.label ?? p.number) : ''}${p?.nick ? ` (${p.nick})` : ''} ${t('is', 'is')} ${snowLabel(r.state).toLowerCase()} ${snowEmoji[r.state]}` });
    }
  return out.sort((a, b) => b.t - a.t);
}
