import { FallAlarm } from './components/FallAlarm';
import { TestMode } from './screens/TestMode';
import { useEffect, useState } from 'react';
import { m } from 'motion/react';
import { t } from './lib/i18n';
import { LogoMark, Wordmark } from './brand/Logo';
import { IconGauge, IconMap, IconTrophy, IconUser, IconUsers } from './components/icons';
import { Toasts } from './components/ui';
import { store, useStore } from './lib/store';
import { ls } from './lib/safeStorage';
import { DayDetail } from './screens/DayDetail';
import { Group } from './screens/Group';
import { Login } from './screens/Login';
import { MapScreen } from './screens/MapScreen';
import { Me } from './screens/Me';
import { Track } from './screens/Track';
import { Recap } from './screens/Recap';
import { Wrapped } from './screens/Wrapped';
import { Replay } from './screens/Replay';
import { Settings } from './screens/Settings';
import { Park } from './screens/Park';
import { Jumps } from './screens/Jumps';
import { Compare } from './screens/Compare';
import { SaverAsk } from './components/SaverAsk';
import { PocketMode } from './components/PocketMode';
import { Evening } from './screens/Evening';
import { Tour, tourSeen } from './components/Tour';
import { PocketCheck, pocketSeen } from './components/PocketCheck';
import { RecordingBar } from './components/RecordingBar';
import { Celebration } from './components/Celebration';
import { PhotoViewer } from './components/Games';

// By how often each is used: the live speed first, then where everyone is, how you rank, the crew, you.
type Tab = 'ski' | 'map' | 'ranks' | 'crew' | 'me';
const TABS: { id: Tab; label: [string, string]; Icon: typeof IconGauge }[] = [
  { id: 'ski', label: ['Ski', 'Ski'], Icon: IconGauge },
  { id: 'map', label: ['Map', 'Kaart'], Icon: IconMap },
  { id: 'ranks', label: ['Ranks', 'Ranglijst'], Icon: IconTrophy },
  { id: 'crew', label: ['Crew', 'Crew'], Icon: IconUsers },
  { id: 'me', label: ['Me', 'Ik'], Icon: IconUser }
];

const initialTab = (): Tab => {
  const h = location.hash.slice(1) as Tab;
  return TABS.some((t) => t.id === h) ? h : 'ski';
};

export function App() {
  const authChecked = useStore((s) => s.authChecked);
  const me = useStore((s) => s.me);
  const tracking = useStore((s) => s.tracking);
  const meetups = useStore((s) => s.meetups);
  const overlay = useStore((s) => s.overlay);
  const viewPhoto = useStore((s) => s.viewPhoto);
  const previewParent = useStore((s) => s.previewParent);
  const [tour, setTour] = useState(() => !tourSeen());
  const [pocket, setPocket] = useState(false);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [day, setDay] = useState<string | null>(null);
  const goTab = useStore((s) => s.goTab);
  useEffect(() => {
    if (!goTab) return;
    setTab(goTab);
    store.set({ goTab: undefined });
  }, [goTab]);
  const [seen, setSeen] = useState(() => Number(ls.get('mami.seenMeetups') || 0));

  useEffect(() => {
    history.replaceState(null, '', `#${tab}`);
    if (tab === 'crew') {
      const now = Date.now();
      setSeen(now);
      ls.set('mami.seenMeetups', String(now));
    }
  }, [tab]);

  if (!authChecked)
    return (
      <div style={{ height: '100%', display: 'grid', placeItems: 'center' }}>
        <div className="bg-glow" />
        <div className="center" style={{ animation: 'pulse 1.6s infinite' }}>
          <LogoMark size={80} />
          <div style={{ marginTop: 14 }}>
            <Wordmark size={34} />
          </div>
        </div>
      </div>
    );

  if (!me)
    return (
      <>
        <Login />
        <Toasts />
      </>
    );

  const unread = meetups.some((m) => m.createdAt > seen && m.by !== me.uid && m.at > Date.now() - 20 * 60_000);

  return (
    <div className={`app ${tracking ? 'rec' : ''}`}>
      <div className="bg-glow" />
      <RecordingBar />
      {tab === 'ski' && <Track openDay={setDay} openCrew={() => setTab('crew')} />}
      {tab === 'map' && <MapScreen />}
      {tab === 'ranks' && <Group key="ranks" view="ranks" onShowMap={() => setTab('map')} />}
      {tab === 'crew' && <Group key="crew" view="together" onShowMap={() => setTab('map')} />}
      {tab === 'me' && <Me openDay={setDay} />}

      <nav className="nav">
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            <span className="nav-ico">
              {tab === id && <m.span className="nav-pill" layoutId="nav-pill" transition={{ type: 'spring', bounce: 0, visualDuration: 0.3 }} />}
              <Icon />
              {id === 'ski' && tracking && <i className="dot rec" />}
              {id === 'crew' && unread && <i className="dot" />}
            </span>
            {t(...label)}
          </button>
        ))}
      </nav>
      {overlay?.kind === 'recap' && <Recap date={overlay.date} onBack={() => store.set({ overlay: undefined })} openDay={setDay} />}
      {overlay?.kind === 'wrapped' && <Wrapped onClose={() => store.set({ overlay: undefined })} />}
      {overlay?.kind === 'settings' && <Settings onBack={() => store.set({ overlay: undefined })} openDay={setDay} />}
      {overlay?.kind === 'evening' && <Evening date={overlay.date} onBack={() => store.set({ overlay: undefined })} />}
      {overlay?.kind === 'park' && <Park onBack={() => store.set({ overlay: undefined })} />}
      {overlay?.kind === 'jumps' && <Jumps onBack={() => store.set({ overlay: undefined })} />}
      {overlay?.kind === 'compare' && <Compare uid={overlay.uid} onBack={() => store.set({ overlay: undefined })} />}
      {overlay?.kind === 'test' && <TestMode onBack={() => store.set({ overlay: undefined })} />}
      {overlay?.kind === 'replay' && <Replay date={overlay.date} onClose={() => store.set({ overlay: undefined })} />}
      {/* a day opens over whatever page asked for it (settings, recap, my trip) */}
      {day && <DayDetail date={day} onBack={() => setDay(null)} />}
      {tour && <Tour onClose={() => (setTour(false), setPocket(!pocketSeen()))} />}
      {pocket && <PocketCheck onClose={() => setPocket(false)} />}
      {previewParent && (
        <button className="preview-banner" onClick={() => store.set({ previewParent: false })}>
          {t('Parent view', 'Ouderweergave')} · <u>{t('stop', 'stoppen')}</u>
        </button>
      )}
      {viewPhoto && <PhotoViewer id={viewPhoto} onClose={() => store.set({ viewPhoto: undefined })} />}
      <Celebration />
      <SaverAsk />
      <PocketMode />
      <Toasts />
      <FallAlarm />
    </div>
  );
}
