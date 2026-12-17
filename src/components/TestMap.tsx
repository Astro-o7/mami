import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { t } from '../lib/i18n';
import type { LiveLocation } from '../lib/backend/types';
import type { TestFix } from '../lib/testmode';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} u`;
}

/**
 * The location test's map: an ordinary street map (OpenStreetMap, online) of wherever you are, with
 * your own test track and the crew's live dots, so the live map can be tried far from Zettersfeld.
 */
export function TestMap({ fixes, crew, meUid }: { fixes: TestFix[]; crew: LiveLocation[]; meUid?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const fitted = useRef(false);

  useEffect(() => {
    const m = L.map(el.current!, { zoomControl: false, attributionControl: true }).setView([52.155, 5.39], 12); // Amersfoort until there's a fix
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    const now = Date.now();
    // the line and the dot follow the fixes the ski day's filter keeps; the circle shows how vague the newest one is
    const good = fixes.filter((f) => !f.bad);
    const pts: L.LatLngExpression[] = good.map((f) => [f.lat, f.lng]);
    if (pts.length > 1) L.polyline(pts, { color: '#7CC4FF', weight: 4, opacity: 0.9, lineJoin: 'round', smoothFactor: 1.5 }).addTo(g);
    const last = good[good.length - 1];
    const newest = fixes[fixes.length - 1];
    if (last) {
      L.circle([last.lat, last.lng], { radius: Math.min(newest?.acc ?? last.acc, 500), color: newest?.bad ? '#F5A524' : '#7CC4FF', weight: 1, fillOpacity: 0.12 }).addTo(g);
      L.circleMarker([last.lat, last.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#2F80ED', fillOpacity: 1 }).bindTooltip(t('You (test)', 'Jij (test)')).addTo(g);
    }
    const others = crew.filter((c) => c.uid !== meUid);
    for (const c of others) {
      const age = now - c.t;
      L.marker([c.lat, c.lng], {
        icon: L.divIcon({
          className: '',
          html: `<div class="test-dot" style="--c:${esc(c.color)};opacity:${age > 10 * 60_000 ? 0.45 : 1}"><i></i><span>${esc(c.name)} · ${ago(age)}</span></div>`,
          iconSize: [0, 0]
        })
      }).addTo(g);
    }
    // the first time there's something to show, frame it; after that the view is yours
    if (!fitted.current && (last || others.length)) {
      const all = [...(last ? [[last.lat, last.lng] as [number, number]] : []), ...others.map((c) => [c.lat, c.lng] as [number, number])];
      if (all.length === 1) m.setView(all[0], 16);
      else m.fitBounds(L.latLngBounds(all).pad(0.3), { maxZoom: 16 });
      fitted.current = true;
    }
  }, [fixes, crew, meUid]);

  return (
    <div className="test-map-wrap">
      <div ref={el} className="test-map" data-testid="test-map" />
      <button
        className="btn sm test-map-me"
        onClick={() => {
          const last = fixes[fixes.length - 1];
          if (last) map.current?.setView([last.lat, last.lng], 16);
        }}
      >
        {t('Me', 'Ik')}
      </button>
    </div>
  );
}
