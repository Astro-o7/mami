import { useMemo, useState } from 'react';
import { LogoMark, MOTTO, Wordmark } from '../brand/Logo';
import { Avatar, Modal, Section, Switch } from '../components/ui';
import { Icon } from '../components/icons';
import { MyTrip } from './MyTrip';
import { resort } from '../data/resort';
import { ACHIEVEMENTS, type Achievement } from '../lib/achievements';
import { AVATAR_COLORS } from '../lib/backend/types';
import { achievementProgress, clearSimulated, publishStats, simulateDay, stopTracking } from '../lib/services';
import { store, toast, useStore } from '../lib/store';

export function Me({ openDay }: { openDay: (d: string) => void }) {
  const me = useStore((s) => s.me)!;
  const backend = useStore((s) => s.backend)!;
  const settings = useStore((s) => s.settings);
  const unlocked = useStore((s) => s.unlocked);
  const days = useStore((s) => s.days);
  const flags = useStore((s) => s.flags);
  const progress = useMemo(() => achievementProgress(), [days, flags, unlocked]);
  const [edit, setEdit] = useState(false);
  const [detail, setDetail] = useState<Achievement | null>(null);
  const [busy, setBusy] = useState(false);
  const count = ACHIEVEMENTS.filter((a) => unlocked[a.id]).length;
  const hasSim = Object.values(days).some((d) => d.simulated);
  const set = (p: Partial<typeof settings>) => store.set({ settings: { ...settings, ...p } });

  return (
    <div className="screen">
      <div className="topbar" style={{ marginBottom: 8 }}>
        <div className="brand">
          <Avatar name={me.name} color={me.color} size="lg" />
          <div style={{ minWidth: 0 }}>
            <h1>{me.name}</h1>
            <div className="muted small">
              {count} of {ACHIEVEMENTS.length} achievements
            </div>
          </div>
        </div>
        <button className="btn sm" onClick={() => setEdit(true)}>
          Edit
        </button>
      </div>

      {Object.values(days).some((d) => d.runs.length) && (
        <button className="wrapped-card" onClick={() => store.set({ overlay: { kind: 'wrapped' } })}>
          <Icon name="sparkle" size={22} />
          <span style={{ flex: 1, textAlign: 'left' }}>
            <b>Your holiday Wrapped</b>
            <span>Your trip as a story, so far</span>
          </span>
          <Icon name="chevron" size={18} />
        </button>
      )}

      <MyTrip openDay={openDay} />

      <Section title="Achievements" action={<span className="muted small num">{count} / {ACHIEVEMENTS.length}</span>}>
        <div className="ach-grid">
          {ACHIEVEMENTS.slice()
            .sort((x, y) => Number(!!unlocked[y.id]) - Number(!!unlocked[x.id]) || (progress[y.id] ?? 0) - (progress[x.id] ?? 0))
            .map((a) => (
              <Medal key={a.id} a={a} p={unlocked[a.id] ? 1 : progress[a.id] ?? 0} onClick={() => setDetail(a)} />
            ))}
        </div>
      </Section>

      <Section title="Settings">
        <div className="card tight" style={{ padding: '4px 14px' }}>
          <div className="row">
            <div className="grow">
              <div className="title">Share my location</div>
              <div className="sub">Friends see you on the live map. Turn off to hide.</div>
            </div>
            <Switch
              checked={settings.shareLocation}
              onChange={(v) => {
                set({ shareLocation: v });
                if (!v) void backend.publishLocation(null);
              }}
            />
          </div>
          <div className="row">
            <div className="grow">
              <div className="title">Start on my first lift</div>
              <div className="sub">During ski hours Mami waits in the background and starts recording when you ride your first lift</div>
            </div>
            <Switch checked={settings.autoTrack} onChange={(v) => set({ autoTrack: v })} />
          </div>
          <div className="row">
            <div className="grow">
              <div className="title">Stop tracking at</div>
              <div className="sub">Our hotel is on the mountain, so the day ends here</div>
            </div>
            <input className="input" type="time" value={settings.autoStop} onChange={(e) => set({ autoStop: e.target.value })} style={{ width: 118, height: 40 }} />
          </div>
          <div className="row">
            <div className="grow">
              <div className="title">Meetup notifications</div>
              <div className="sub">Get a ping when someone calls a meetup or SOS</div>
            </div>
            <Switch
              checked={settings.notifications}
              onChange={async (v) => {
                if (v && !(await backend.enablePush())) return toast('bell', 'Notifications blocked', 'Allow them in your browser or phone settings.');
                set({ notifications: v });
              }}
            />
          </div>
          <div className="row">
            <div className="grow">
              <div className="title">Keep screen awake</div>
              <div className="sub">Best GPS in a browser; costs battery. Not needed in the installed app</div>
            </div>
            <Switch checked={settings.keepAwake} onChange={(v) => set({ keepAwake: v })} />
          </div>
        </div>
      </Section>

      <Section title="Try it out">
        <div className="card">
          <div className="muted small" style={{ marginBottom: 10 }}>
            Not on the mountain yet? Generate a realistic ski day at Zettersfeld to explore the speed graph, map replay, stats and achievements.
          </div>
          <button
            className="btn block"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const d = await simulateDay();
              setBusy(false);
              openDay(d);
            }}
          >
            {busy ? 'Generating…' : 'Simulate a ski day'}
          </button>
          {hasSim && (
            <button className="btn sm ghost block mt" onClick={() => clearSimulated()}>
              Remove simulated days
            </button>
          )}
        </div>
      </Section>

      <Section title="Emergency">
        <div className="card tight" style={{ padding: '4px 14px' }}>
          <a className="row" href="tel:140" style={{ textDecoration: 'none', color: 'inherit' }}>
            <div className="grow">
              <div className="title">Bergrettung (mountain rescue)</div>
              <div className="sub">Austria</div>
            </div>
            <b className="num" style={{ color: 'var(--bad)' }}>140</b>
          </a>
          <a className="row" href="tel:112" style={{ textDecoration: 'none', color: 'inherit' }}>
            <div className="grow">
              <div className="title">European emergency number</div>
              <div className="sub">Works without a SIM</div>
            </div>
            <b className="num" style={{ color: 'var(--bad)' }}>112</b>
          </a>
        </div>
      </Section>

      <div className="center mt2" style={{ opacity: 0.85 }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
          <LogoMark size={30} />
          <Wordmark size={26} />
        </div>
        <div className="muted small" style={{ marginTop: 6 }}>
          {MOTTO} · {resort.name}
          <br />
          {backend.mode === 'demo' ? 'Demo mode (data on this device)' : 'Connected to the group'} · Piste map: {resort.source === 'approximate' ? 'approximate' : 'OpenStreetMap'}
        </div>
        <button
          className="btn sm ghost mt"
          onClick={async () => {
            await stopTracking();
            await backend.signOut();
          }}
        >
          Sign out
        </button>
      </div>

      {edit && <EditProfile onClose={() => setEdit(false)} />}
      {detail && (
        <Modal onClose={() => setDetail(null)}>
          <div className="center">
            <div className={`ach ${unlocked[detail.id] ? 'unlocked' : 'locked'}`} style={{ border: 0, background: 'none', padding: '4px 0 0' }}>
              <div className="medal" style={{ width: 80, height: 80 }}>
                <Icon name={detail.icon} size={36} />
              </div>
            </div>
            <h3 style={{ marginBottom: 4 }}>{detail.title}</h3>
            <div className="muted">{detail.desc}</div>
            <div className="bar mt2" style={{ height: 10 }}>
              <i style={{ width: `${(unlocked[detail.id] ? 1 : progress[detail.id] ?? 0) * 100}%` }} />
            </div>
            <div className="small mt">{unlocked[detail.id] ? `Unlocked ${new Date(unlocked[detail.id]).toLocaleDateString([], { weekday: 'long', hour: '2-digit', minute: '2-digit' })}` : `${Math.floor((progress[detail.id] ?? 0) * 100)}% there`}</div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Medal({ a, p, onClick }: { a: Achievement; p: number; onClick: () => void }) {
  const done = p >= 1;
  const r = 25;
  const c = 2 * Math.PI * r;
  return (
    <button className={`ach ${done ? 'unlocked' : 'locked'}`} onClick={onClick}>
      <div className="medal">
        <svg className="ring" viewBox="0 0 56 56">
          <circle cx="28" cy="28" r={r} stroke="var(--line)" strokeWidth="2.5" fill="none" />
          {p > 0 && <circle cx="28" cy="28" r={r} stroke={done ? 'var(--gold)' : 'var(--accent)'} strokeWidth="2.5" fill="none" strokeLinecap="round" strokeDasharray={`${p * c} ${c}`} transform="rotate(-90 28 28)" />}
        </svg>
        <Icon name={a.icon} size={24} />
      </div>
      <div className="t">{a.title}</div>
      <div className="d">{done ? a.desc : `${Math.floor(p * 100)}%`}</div>
    </button>
  );
}

function EditProfile({ onClose }: { onClose: () => void }) {
  const me = useStore((s) => s.me)!;
  const backend = useStore((s) => s.backend)!;
  const [name, setName] = useState(me.name);
  const [color, setColor] = useState(me.color);
  return (
    <Modal onClose={onClose}>
      <h3>Your profile</h3>
      <div className="center" style={{ marginBottom: 14 }}>
        <div style={{ display: 'inline-block' }}>
          <Avatar name={name || '?'} color={color} size="lg" />
        </div>
      </div>
      <label className="field">
        <span>Name</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="field">
        <span>Map colour</span>
        <div className="flex" style={{ flexWrap: 'wrap' }}>
          {AVATAR_COLORS.map((c) => (
            <button key={c} onClick={() => setColor(c)} style={{ width: 38, height: 38, borderRadius: '50%', background: c, border: color === c ? '3px solid #fff' : '3px solid transparent' }} aria-label={c} />
          ))}
        </div>
      </div>
      <button
        className="btn primary block"
        onClick={async () => {
          await backend.updateProfile({ name: name.trim() || me.name, color });
          store.set({ me: { ...me, name: name.trim() || me.name, color } });
          await publishStats();
          onClose();
        }}
      >
        Save
      </button>
    </Modal>
  );
}
