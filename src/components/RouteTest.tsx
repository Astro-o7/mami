import { useMemo, useState } from 'react';
import { MapView } from './MapView';
import { RouteLine } from './ui';
import { Icon } from './icons';
import { Seg } from './motion';
import { t } from '../lib/i18n';
import { resort, pisteById, liftById } from '../data/resort';
import { routeTo } from '../lib/route';
import { fmtKm, haversine } from '../lib/geo';
import type { TrackPoint } from '../lib/tracker/types';

type Spot = { lat: number; lng: number; alt?: number; name?: string };

/** Somewhere on a random piste (its own altitude, so the planner knows you stand on it). */
function randomSpot(): Spot {
  const p = resort.pistes[Math.floor(Math.random() * resort.pistes.length)];
  const [lat, lng, alt] = p.path[Math.floor(Math.random() * p.path.length)];
  return { lat, lng, alt, name: `${t('Piste', 'Piste')} ${p.label ?? p.number}` };
}

const PLACES = resort.pois.filter((p) => p.kind === 'hut' || p.kind === 'home' || p.kind === 'park' || p.kind === 'meet');

/**
 * Test mode: try the route planner from anywhere on the mountain. Start on a random piste or tap a
 * start, pick where to go (a hut, a random spot, or a tap) and see the way, the steps and the time.
 */
export function RouteTest() {
  const [start, setStart] = useState<Spot>(randomSpot);
  const [goal, setGoal] = useState<Spot | null>(() => {
    const h = PLACES[Math.floor(Math.random() * PLACES.length)];
    return h ? { lat: h.pos[0], lng: h.pos[1], name: h.name } : null;
  });
  const [tap, setTap] = useState<'start' | 'goal'>('goal');
  const route = useMemo(() => (goal ? routeTo(start, goal) : null), [start, goal]);
  const scrub = { t: 0, lat: start.lat, lng: start.lng, alt: start.alt ?? 0, v: 0, acc: 5 } as TrackPoint;
  const dist = goal ? haversine(start.lat, start.lng, goal.lat, goal.lng) : 0;
  const meters = route?.steps.reduce((a, s) => a + s.meters, 0) ?? 0;

  return (
    <div className="card route-test">
      <div className="title" style={{ fontWeight: 700 }}>
        <Icon name="compass" size={18} /> {t('Try the route planner', 'Routeplanner testen')}
      </div>
      <div className="muted small" style={{ margin: '4px 0 10px' }}>
        {t('You stand at the blue dot, the pin is where you go. Tap the map to move one of them.', 'Je staat bij de blauwe stip, de speld is waar je heen gaat. Tik op de kaart om een van de twee te verplaatsen.')}
      </div>
      <Seg style={{ marginBottom: 8 }}>
        <button className={tap === 'start' ? 'on' : ''} onClick={() => setTap('start')}>
          {t('Tap sets start', 'Tik zet start')}
        </button>
        <button className={tap === 'goal' ? 'on' : ''} onClick={() => setTap('goal')}>
          {t('Tap sets goal', 'Tik zet bestemming')}
        </button>
      </Seg>
      <div className="map-mini" style={{ height: 320 }}>
        <MapView
          scrub={scrub}
          pick={goal ? [goal.lat, goal.lng] : null}
          route={route?.line ?? null}
          onPick={(lat, lng) => (tap === 'start' ? setStart({ lat, lng, name: t('Your tap', 'Jouw tik') }) : setGoal({ lat, lng, name: t('Your tap', 'Jouw tik') }))}
        />
      </div>
      <div className="flex" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        <button className="btn sm" onClick={() => setStart(randomSpot())}>
          <Icon name="repeat" size={15} /> {t('New random start', 'Nieuwe willekeurige start')}
        </button>
        <button className="btn sm" onClick={() => setGoal(randomSpot())}>
          <Icon name="target" size={15} /> {t('Random goal', 'Willekeurige bestemming')}
        </button>
      </div>
      <div className="chips" style={{ flexWrap: 'wrap', marginTop: 8 }}>
        {PLACES.map((p) => (
          <button key={p.id} className={`chip ${goal?.name === p.name ? 'on' : ''}`} onClick={() => setGoal({ lat: p.pos[0], lng: p.pos[1], name: p.name })}>
            {p.name}
          </button>
        ))}
      </div>
      <div style={{ marginTop: 12 }}>
        <div className="small">
          <b>{start.name ?? t('Start', 'Start')}</b> → <b>{goal?.name ?? '…'}</b>
        </div>
        {!goal ? null : !route ? (
          <div className="muted small" style={{ marginTop: 6 }}>
            {t('No way found from here: too far from any piste or lift. Pick a start on or near a piste.', 'Geen route gevonden: te ver van een piste of lift. Kies een start op of vlak bij een piste.')}
          </div>
        ) : route.steps.length === 0 ? (
          <div className="muted small" style={{ marginTop: 6 }}>
            {t(`Close enough to walk: ${Math.round(dist)} m.`, `Dichtbij genoeg om te lopen: ${Math.round(dist)} m.`)}
          </div>
        ) : (
          <>
            <div className="muted small" style={{ marginTop: 4 }}>
              ~{Math.max(1, Math.round(route.seconds / 60))} min · {fmtKm(meters)} km · {route.steps.length} {t('steps', 'stappen')} ·{' '}
              {route.steps.map((s) => (s.kind === 'lift' ? liftById.get(s.id)?.name ?? s.id : pisteById.get(s.id)?.label ?? s.id)).join(' → ')}
            </div>
            <RouteLine steps={route.steps} to={goal.name} max={12} />
          </>
        )}
      </div>
    </div>
  );
}
