import { useMemo, useRef, useState } from 'react';
import { t } from '../lib/i18n';
import type L from 'leaflet';
import { MAP_STYLES, MapView, tileUrl } from '../components/MapView';
import { MeetupForm, SosModal } from '../components/MeetupForm';
import { Icon } from '../components/icons';
import { Avatar } from '../components/ui';
import { resort } from '../data/resort';
import { haversine } from '../lib/geo';
import { store, useStore } from '../lib/store';

export function MapScreen() {
  const me = useStore((s) => s.me)!;
  const locations = useStore((s) => s.locations);
  const meetups = useStore((s) => s.meetups);
  const live = useStore((s) => s.live);
  const myActivity = useStore((s) => s.activity);
  const share = useStore((s) => s.settings.shareLocation);
  const mapStyle = useStore((s) => s.settings.mapStyle) ?? 'snow';
  const [layersOpen, setLayersOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [pick, setPick] = useState<[number, number] | null>(null);
  const [form, setForm] = useState(false);
  const [sos, setSos] = useState(false);
  const map = useRef<L.Map | null>(null);

  // my own dot comes from local GPS even when I'm not sharing
  const everyone = useMemo(() => {
    const others = locations.filter((l) => l.uid !== me.uid);
    return live ? [...others, { uid: me.uid, name: me.name, color: me.color, lat: live.lat, lng: live.lng, speed: live.v, activity: myActivity, t: live.t }] : others;
  }, [locations, live, me, myActivity]);
  const upcoming = meetups.filter((m) => m.at > Date.now() - 30 * 60_000);
  const friends = everyone
    .filter((l) => l.uid !== me.uid)
    .map((l) => ({ ...l, dist: live ? haversine(live.lat, live.lng, l.lat, l.lng) : null }))
    .sort((a, b) => (a.dist ?? 0) - (b.dist ?? 0) || a.name.localeCompare(b.name));

  return (
    <div className="screen full">
      <MapView
        members={everyone}
        meUid={me.uid}
        meetups={upcoming}
        pick={pick}
        onReady={(m) => (map.current = m)}
        onPick={
          picking
            ? (lat, lng) => {
                setPick([lat, lng]);
                setPicking(false);
                setForm(true);
              }
            : undefined
        }
      />

      <div className="map-overlay-top" style={{ justifyContent: 'flex-end' }}>
        <button className="icon-btn sos" aria-label={t('Emergency', 'Noodgeval')} onClick={() => setSos(true)}>
          SOS
        </button>
      </div>

      {picking && (
        <div style={{ position: 'absolute', top: 'calc(64px + var(--safe-t))', left: 12, right: 12, zIndex: 500 }} className="toast">
          <div className="ico">
            <Icon name="pin" size={18} />
          </div>
          <div style={{ flex: 1 }}>
            <b>{t('Tap the map where you want to meet', 'Tik op de kaart waar je wilt afspreken')}</b>
          </div>
          <button className="chip" onClick={() => setPicking(false)}>
            {t('Cancel', 'Annuleer')}
          </button>
        </div>
      )}

      <div className="map-overlay-right">
        <button className="icon-btn" aria-label={t('Map style', 'Kaartstijl')} onClick={() => setLayersOpen((o) => !o)}>
          <Icon name="layers" />
        </button>
        <button className="icon-btn" aria-label={t('Show me', 'Toon mij')} onClick={() => (live ? map.current?.flyTo([live.lat, live.lng], 16) : map.current?.flyToBounds(resort.bounds))}>
          <Icon name="locate" />
        </button>
        <button className="icon-btn accent" aria-label={t('New meetup', 'Nieuwe afspraak')} onClick={() => setForm(true)}>
          <Icon name="plus" />
        </button>
      </div>

      {layersOpen && (
        <div className="layer-picker" role="dialog" aria-label={t('Map style', 'Kaartstijl')}>
          <div className="between" style={{ marginBottom: 10 }}>
            <b>{t('Map style', 'Kaartstijl')}</b>
            <button aria-label={t('Close', 'Sluiten')} onClick={() => setLayersOpen(false)}>
              <Icon name="close" size={18} />
            </button>
          </div>
          <div className="layer-options">
            {MAP_STYLES.map((m) => (
              <button
                key={m.id}
                className={mapStyle === m.id ? 'on' : ''}
                onClick={() => {
                  store.set((s) => ({ settings: { ...s.settings, mapStyle: m.id } }));
                  setLayersOpen(false);
                }}
              >
                <img src={tileUrl(m.id, 14, 8773, 5771)} alt="" />
                <span>{t(...m.label)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="sheet" style={{ padding: '12px 0 12px' }}>
        <div className="between" style={{ padding: '0 16px 10px' }}>
          <b style={{ fontWeight: 700 }}>{t('Your crew', 'Je crew')}</b>
          <span className="muted small">{share ? (live ? t('You’re visible', 'Je bent zichtbaar') : t('Start tracking to show up', 'Start met meten om zichtbaar te zijn')) : t('You’re hidden', 'Je bent verborgen')}</span>
        </div>
        <div className="chips" style={{ padding: '0 16px', gap: 8 }}>
          {friends.length === 0 && <span className="muted small">{t('Nobody is on the mountain yet.', 'Nog niemand op de berg.')}</span>}
          {friends.map((l) => (
            <button key={l.uid} className="crew-chip" onClick={() => map.current?.flyTo([l.lat, l.lng], 16)}>
              <Avatar name={l.name} color={l.color} />
              <span style={{ display: 'grid', textAlign: 'left' }}>
                <b>{l.name.split(' ')[0]}</b>
                <span className="muted">{l.activity === 'ski' ? `${Math.round(l.speed * 3.6)} km/h` : l.activity === 'lift' ? t('On a lift', 'In de lift') : t('Break', 'Pauze')}{l.dist != null ? ` · ${l.dist > 1000 ? `${(l.dist / 1000).toFixed(1)} km` : `${Math.round(l.dist)} m`}` : ''}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      {form && (
        <MeetupForm
          at={pick ?? undefined}
          onClose={() => {
            setForm(false);
            setPick(null);
          }}
          onPickOnMap={() => {
            setForm(false);
            setPicking(true);
          }}
        />
      )}
      {sos && <SosModal onClose={() => setSos(false)} />}
    </div>
  );
}
