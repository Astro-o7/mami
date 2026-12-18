import type { CSSProperties, SVGProps } from 'react';

// One monoline icon set (24px grid, 1.75 stroke) used everywhere: UI, toasts, achievements and
// map markers, so the app reads as one system instead of a mix of emoji styles.
const PATHS = {
  gauge: '<path d="M12 14l4-4"/><path d="M3.3 17a10 10 0 1 1 17.4 0"/><circle cx="12" cy="14" r="1.5"/>',
  map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 20a6.5 6.5 0 0 0-2.5-5.1"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  locate: '<circle cx="12" cy="12" r="3.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="8"/>',
  pin: '<path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  chevron: '<path d="M9 18l6-6-6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  layers: '<path d="M12 3 2 8l10 5 10-5-10-5z"/><path d="M2 13l10 5 10-5"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  ski: '<circle cx="15.5" cy="4" r="1.8"/><path d="M5 9l5 1.5 3 4.5-3.5 3.5"/><path d="M10 10.5l3.5-2.5 2.5 3 3 .5"/><path d="M3 15l17 6"/>',
  lift: '<path d="M2 4l20-2"/><path d="M12 3v4"/><rect x="5" y="7" width="14" height="11" rx="3"/><path d="M5 12h14M9.5 7v5M14.5 7v5"/>',
  pause: '<path d="M5 9h12v5a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5V9z"/><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17"/><path d="M9 3c0 1.5 1.5 1.5 1.5 3M13 3c0 1.5 1.5 1.5 1.5 3"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z"/>',
  descent: '<path d="M3 5l7 7 4-4 7 7"/><path d="M21 10v5h-5"/>',
  repeat: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/>',
  mountain: '<path d="M2 20 9 7l4 7 3-4 6 10H2z"/><path d="M7.2 10.4 9 12l2-1.5"/>',
  flag: '<path d="M5 22V3"/><path d="M5 4h11l-2 4 2 4H5"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2z"/>',
  sunrise: '<path d="M4 18h16M7 22h10"/><path d="M6 18a6 6 0 0 1 12 0"/><path d="M12 2v4M4.2 8.2l1.4 1.4M19.8 8.2l-1.4 1.4"/>',
  sunset: '<path d="M4 18h16M7 22h10"/><path d="M6 18a6 6 0 0 1 12 0"/><path d="M12 9V5M10 7l2 2 2-2"/>',
  medal: '<circle cx="12" cy="15" r="6"/><path d="M8.5 10 6 2h4l2 5 2-5h4l-2.5 8"/><path d="m12 12.5.9 1.8 2 .3-1.4 1.4.3 2-1.8-.9-1.8.9.3-2-1.4-1.4 2-.3z"/>',
  trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"/><path d="M12 14v4M8 21h8M9 18h6"/>',
  trash: '<path d="M4 7h16"/><path d="M10 3h4"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v5M14 11v5"/>',
  crown: '<path d="M3 7l4.5 4L12 4l4.5 7L21 7l-2 11H5L3 7z"/><path d="M5 21h14"/>',
  chair: '<path d="M14 2v6"/><path d="M6 8h12"/><path d="M8 8v6h10v-6"/><path d="M8 14l-1 6M18 14v6"/>',
  megaphone: '<path d="M3 10v4a1 1 0 0 0 1 1h3l8 5V4L7 9H4a1 1 0 0 0-1 1z"/><path d="M19 9a4 4 0 0 1 0 6"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  phone: '<path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2"/>',
  alert: '<path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17h.01"/>',
  check: '<path d="M4 12l5 5L20 6"/>',
  share: '<path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/>',
  noSignal: '<path d="M2 8.8a15 15 0 0 1 4.2-2.7M22 8.8A15 15 0 0 0 10.6 5M5 12.6a10 10 0 0 1 3.4-2M19 12.6a10 10 0 0 0-2.4-1.6M8.5 16.4a5 5 0 0 1 7 0"/><path d="M12 20h.01M3 3l18 18"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  ruler: '<path d="M3 17 17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>',
  heart: '<path d="M12 20s-8-4.5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6.5-8 11-8 11z"/>',
  snow: '<path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17"/><path d="M9 4l3 2 3-2M9 20l3-2 3 2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  partly: '<path d="M8 3v1.5M3.5 8H2M4.8 4.8l1 1"/><path d="M5.5 11a3.5 3.5 0 1 1 6-3.5"/><path d="M8 20h9a4 4 0 0 0 0-8 5 5 0 0 0-9.6 1.7A3.2 3.2 0 0 0 8 20z"/>',
  cloud: '<path d="M7 19h10a5 5 0 0 0 0-10 6 6 0 0 0-11.5 2A4 4 0 0 0 7 19z"/>',
  cloudSnow: '<path d="M7 15h10a4.5 4.5 0 0 0 0-9 5.5 5.5 0 0 0-10.6 1.8A3.6 3.6 0 0 0 7 15z"/><path d="M8 19h.01M12 18h.01M16 19h.01M10 22h.01M14 22h.01"/>',
  cloudRain: '<path d="M7 15h10a4.5 4.5 0 0 0 0-9 5.5 5.5 0 0 0-10.6 1.8A3.6 3.6 0 0 0 7 15z"/><path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3"/>',
  fog: '<path d="M4 10h16M3 14h18M5 18h14M7 6h10"/>',
  storm: '<path d="M7 15h10a4.5 4.5 0 0 0 0-9 5.5 5.5 0 0 0-10.6 1.8A3.6 3.6 0 0 0 7 15z"/><path d="m12 15-2 4h4l-2 4"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  sparkle: '<path d="M12 3c.6 4.6 2.4 6.4 7 7-4.6.6-6.4 2.4-7 7-.6-4.6-2.4-6.4-7-7 4.6-.6 6.4-2.4 7-7z"/>',
  food: '<path d="M4 3v7a3 3 0 0 0 6 0V3M7 3v18"/><path d="M17 3c-2 0-3 2.5-3 6s1.5 4 3 4v8"/>',
  home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  park: '<path d="M3 17c4 0 5-8 9-8s5 8 9 8"/><path d="M3 21h18"/>',
  kids: '<circle cx="12" cy="6" r="3"/><path d="M8 21v-6l-2-3 3-2h6l3 2-2 3v6"/>',
  peak: '<path d="M3 20 12 5l9 15H3z"/><path d="m9.5 9.5 2.5 2 2.5-2"/>',
  ghost: '<path d="M5 21V10a7 7 0 0 1 14 0v11l-2.5-2-2.3 2-2.2-2-2.2 2-2.3-2L5 21z"/><path d="M9.5 10h.01M14.5 10h.01"/>',
  bars: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
  play: '<path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor"/>',
  reset: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 3v5h5"/>'
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, style, className, ...rest }: { name: IconName; size?: number; style?: CSSProperties; className?: string } & Omit<SVGProps<SVGSVGElement>, 'name'>) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
      style={{ flex: 'none', ...style }}
      dangerouslySetInnerHTML={{ __html: PATHS[name] }}
      {...rest}
    />
  );
}

/** Same icons as an HTML string, for Leaflet markers. */
/** One icon per kind of place, shared by the 2D and the 3D map. */
export const POI_ICON: Record<string, IconName> = { hut: 'food', lift: 'lift', park: 'park', kids: 'kids', summit: 'peak', meet: 'pin', home: 'home' };

export function iconHtml(name: IconName, size = 16, color = 'currentColor') {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${PATHS[name]}</svg>`;
}

// Named shortcuts kept for existing call sites.
const mk = (name: IconName) => (p: SVGProps<SVGSVGElement>) => <Icon name={name} size={Number(p.width) || 24} {...(p as object)} />;
export const IconGauge = mk('gauge');
export const IconMap = mk('map');
export const IconUsers = mk('users');
export const IconTrophy = mk('trophy');
export const IconChart = mk('chart');
export const IconUser = mk('user');
export const IconLocate = mk('locate');
export const IconPin = mk('pin');
export const IconBack = mk('back');
export const IconChevron = mk('chevron');
export const IconPlus = mk('plus');
export const IconLayers = mk('layers');
export const IconClose = mk('close');
export const IconBell = mk('bell');
export const IconPlay = mk('play');
export const IconStop = mk('stop');
