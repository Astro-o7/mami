// Quick meetups and "will I make it?". Travel time on a ski area is rough: about 5 m/s as the
// crow flies when skiing there, plus a few minutes for a lift once it's further away.
import { resort } from '../data/resort';
import { t } from './i18n';
import { haversine } from './geo';
import { routeTo, type RouteOpts } from './route';

export const AT_SPOT_M = 90;

export function etaMinutes(distM: number) {
  return Math.round((distM / 5 + (distM > 800 ? 240 : 0)) / 60);
}

/** Minutes to get somewhere: over pistes and lifts when both ends are on the mountain, else the rough guess. */
export function travelMinutes(from: { lat: number; lng: number; alt?: number }, to: { lat: number; lng: number }, dist = haversine(from.lat, from.lng, to.lat, to.lng), opts?: RouteOpts) {
  const r = dist > AT_SPOT_M ? routeTo(from, to, opts) : null;
  return Math.max(1, r ? Math.round(r.seconds / 60) : etaMinutes(dist));
}

export interface QuickMeetup {
  title: string;
  place: string;
  pos: [number, number];
  at: number;
}

const poi = (id: string) => resort.pois.find((p) => p.id === id);
const at = (h: number, m: number, now: Date) => new Date(now).setHours(h, m, 0, 0);

/** One-tap meetups that make sense at this time of day. */
export function quickMeetups(now = new Date(), me?: { lat: number; lng: number }): QuickMeetup[] {
  const out: QuickMeetup[] = [];
  const hour = now.getHours() + now.getMinutes() / 60;
  const ms = now.getTime();
  const peppo = poi('moar');
  const alm = poi('die-alm');
  const home = poi('pension-zettersfeld');
  const gondola = resort.lifts.find((l) => l.id === 'zettersfeldbahn');
  if (me) out.push({ title: t('Meet here', 'Hier afspreken'), place: t('Where I am', 'Waar ik ben'), pos: [me.lat, me.lng], at: ms + 15 * 60_000 });
  // lunch: the next half hour between 12:00 and 13:30 that's at least 20 min away
  if (peppo && hour < 13.2) {
    const slots = [at(12, 0, now), at(12, 30, now), at(13, 0, now), at(13, 30, now)].filter((x) => x - ms >= 20 * 60_000);
    if (slots[0]) out.push({ title: t('Lunch', 'Lunch'), place: peppo.name, pos: peppo.pos, at: slots[0] });
  }
  // a coffee break, but not around lunch
  if (alm && (hour < 11 || (hour >= 13.5 && hour < 15.5))) out.push({ title: t('Coffee break', 'Koffiepauze'), place: alm.name, pos: alm.pos, at: ms + 30 * 60_000 });
  if (gondola && hour < 15.7) out.push({ title: t('Last run together', 'Laatste afdaling samen'), place: `${gondola.name}`, pos: [gondola.path[gondola.path.length - 1][0], gondola.path[gondola.path.length - 1][1]], at: at(15, 45, now) });
  if (home && hour < 16.3) out.push({ title: t('Après-ski', 'Après-ski'), place: home.name, pos: home.pos, at: at(16, 30, now) });
  return out;
}
