import { useEffect, useState } from 'react';
import { LogoMark, Wordmark } from './brand/Logo';
import { IconChart, IconGauge, IconMap, IconUser, IconUsers } from './components/icons';
import { Toasts } from './components/ui';
import { useStore } from './lib/store';
import { ls } from './lib/safeStorage';
import { DayDetail } from './screens/DayDetail';
import { Group } from './screens/Group';
import { Login } from './screens/Login';
import { MapScreen } from './screens/MapScreen';
import { Me } from './screens/Me';
import { Stats } from './screens/Stats';
import { Track } from './screens/Track';

type Tab = 'track' | 'map' | 'group' | 'stats' | 'me';
const TABS: { id: Tab; label: string; Icon: typeof IconGauge }[] = [
  { id: 'track', label: 'Track', Icon: IconGauge },
  { id: 'map', label: 'Live map', Icon: IconMap },
  { id: 'group', label: 'Group', Icon: IconUsers },
  { id: 'stats', label: 'Stats', Icon: IconChart },
  { id: 'me', label: 'Me', Icon: IconUser }
];

const initialTab = (): Tab => {
  const h = location.hash.slice(1) as Tab;
  return TABS.some((t) => t.id === h) ? h : 'track';
};

export function App() {
  const authChecked = useStore((s) => s.authChecked);
  const me = useStore((s) => s.me);
  const tracking = useStore((s) => s.tracking);
  const meetups = useStore((s) => s.meetups);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [day, setDay] = useState<string | null>(null);
  const [seen, setSeen] = useState(() => Number(ls.get('mami.seenMeetups') || 0));

  useEffect(() => {
    history.replaceState(null, '', `#${tab}`);
    if (tab === 'group') {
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
    <div className="app">
      <div className="bg-glow" />
      {tab === 'track' && <Track openDay={setDay} />}
      {tab === 'map' && <MapScreen />}
      {tab === 'group' && <Group onShowMap={() => setTab('map')} />}
      {tab === 'stats' && <Stats openDay={setDay} />}
      {tab === 'me' && <Me openDay={setDay} />}

      <nav className="nav">
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            <span className="nav-ico">
              <Icon />
              {id === 'track' && tracking && <i className="dot rec" />}
              {id === 'group' && unread && <i className="dot" />}
            </span>
            {label}
          </button>
        ))}
      </nav>
      {day && <DayDetail date={day} onBack={() => setDay(null)} />}
      <Toasts />
    </div>
  );
}
