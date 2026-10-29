import { useMemo, useState } from 'react';
import { t } from '../lib/i18n';
import { LogoMark, MOTTO, Wordmark } from '../brand/Logo';
import { Avatar, Modal, Section, Switch } from '../components/ui';
import { Icon } from '../components/icons';
import { MyTrip } from './MyTrip';
import { resort } from '../data/resort';
import { achievementsFor, type Achievement } from '../lib/achievements';
import { AVATAR_COLORS } from '../lib/backend/types';
import { achievementProgress, clearSimulated, publishStats, simulateDay, stopTracking, syncAirtime } from '../lib/services';
import { requestMotion } from '../lib/airtime';
import { SPEED_AGE, speedOn, store, toast, useStore } from '../lib/store';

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
  const fast = useStore(speedOn);
  const achs = useMemo(() => achievementsFor(fast), [fast]);
  const count = achs.filter((a) => unlocked[a.id]).length;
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
              {t(`${count} of ${achs.length} achievements`, `${count} van ${achs.length} prestaties`)}
            </div>
          </div>
        </div>
        <button className="btn sm" onClick={() => setEdit(true)}>
          {t('Edit', 'Wijzig')}
        </button>
      </div>

      {Object.values(days).some((d) => d.runs.length) && (
        <button className="wrapped-card" onClick={() => store.set({ overlay: { kind: 'wrapped' } })}>
          <Icon name="sparkle" size={22} />
          <span style={{ flex: 1, textAlign: 'left' }}>
            <b>{t('Your holiday Wrapped', 'Jouw vakantie Wrapped')}</b>
            <span>{t('Your trip as a story, so far', 'Je reis als verhaal, tot nu toe')}</span>
          </span>
          <Icon name="chevron" size={18} />
        </button>
      )}

      <MyTrip openDay={openDay} />

      <Section title={t('Achievements', 'Prestaties')} action={<span className="muted small num">{count} / {achs.length}</span>}>
        <div className="ach-grid">
          {achs.slice()
            .sort((x, y) => Number(!!unlocked[y.id]) - Number(!!unlocked[x.id]) || (progress[y.id] ?? 0) - (progress[x.id] ?? 0))
            .map((a) => (
              <Medal key={a.id} a={a} p={unlocked[a.id] ? 1 : progress[a.id] ?? 0} onClick={() => setDetail(a)} />
            ))}
        </div>
      </Section>

      <Section title={t('Settings', 'Instellingen')}>
        <div className="card tight" style={{ padding: '4px 14px' }}>
          <div className="row">
            <div className="grow">
              <div className="title">{t('Language', 'Taal')}</div>
            </div>
            <div className="seg" style={{ padding: 2 }}>
              <button className={settings.lang === 'nl' ? 'on' : ''} onClick={() => set({ lang: 'nl' })} style={{ padding: '6px 12px', fontSize: 12.5 }}>
                Nederlands
              </button>
              <button className={settings.lang === 'en' ? 'on' : ''} onClick={() => set({ lang: 'en' })} style={{ padding: '6px 12px', fontSize: 12.5 }}>
                English
              </button>
            </div>
          </div>
          <div className="row">
            <div className="grow">
              <div className="title">{t('Share my location', 'Deel mijn locatie')}</div>
              <div className="sub">{t('Friends see you on the live map. Turn off to hide.', 'Vrienden zien je op de live kaart. Zet uit om onzichtbaar te zijn.')}</div>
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
              <div className="title">{t('Start on my first lift', 'Start bij mijn eerste lift')}</div>
              <div className="sub">{t('During ski hours Mami waits in the background and starts recording when you ride your first lift', 'Tijdens skitijd wacht Mami op de achtergrond en begint met opnemen zodra je in je eerste lift stapt')}</div>
            </div>
            <Switch checked={settings.autoTrack} onChange={(v) => set({ autoTrack: v })} />
          </div>
          <div className="row">
            <div className="grow">
              <div className="title">{t('Stop tracking at', 'Stop met meten om')}</div>
              <div className="sub">{t('Our hotel is on the mountain, so the day ends here', 'Ons hotel ligt op de berg, dus hier eindigt de dag')}</div>
            </div>
            <input className="input" type="time" value={settings.autoStop} onChange={(e) => set({ autoStop: e.target.value })} style={{ width: 132, height: 40, padding: '0 10px' }} />
          </div>
          <div className="row">
            <div className="grow">
              <div className="title">{t('Meetup notifications', 'Meldingen voor afspraken')}</div>
              <div className="sub">{t('Get a ping when someone calls a meetup or SOS', 'Krijg een melding bij een afspraak of SOS')}</div>
            </div>
            <Switch
              checked={settings.notifications}
              onChange={async (v) => {
                if (v && !(await backend.enablePush())) return toast('bell', t('Notifications blocked', 'Meldingen geblokkeerd'), t('Allow them in your browser or phone settings.', 'Sta ze toe in je browser- of telefooninstellingen.'));
                set({ notifications: v });
              }}
            />
          </div>
          <div className="row">
            <div className="grow">
              <div className="title">{t('Keep screen awake', 'Scherm aan houden')}</div>
              <div className="sub">{t('Best GPS in a browser; costs battery. Not needed in the installed app', 'Beste GPS in een browser; kost batterij. Niet nodig in de geïnstalleerde app')}</div>
            </div>
            <Switch checked={settings.keepAwake} onChange={(v) => set({ keepAwake: v })} />
          </div>
          <div className="row">
            <div className="grow">
              <div className="title">{t('Appearance', 'Weergave')}</div>
              <div className="sub">{t('Auto: light on the slopes (08:00–17:00) for sun and snow glare, dark in the evening', 'Auto: licht op de piste (08:00–17:00) tegen zon en sneeuw, donker ’s avonds')}</div>
            </div>
            <div className="seg" style={{ padding: 2, flex: 'none' }}>
              {(
                [
                  ['auto', 'Auto'],
                  ['light', t('Light', 'Licht')],
                  ['dark', t('Dark', 'Donker')]
                ] as const
              ).map(([id, label]) => (
                <button key={id} className={settings.theme === id ? 'on' : ''} onClick={() => set({ theme: id })} style={{ padding: '6px 10px', fontSize: 12 }}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="row">
            <div className="grow">
              <div className="title">{t('Show speed', 'Snelheid tonen')}</div>
              <div className="sub">{t(`km/h, top speeds, race times and speed rankings. Off by default if you’re over ${SPEED_AGE}`, `km/u, topsnelheden, racetijden en snelheidsranglijsten. Standaard uit als je ouder bent dan ${SPEED_AGE}`)}</div>
            </div>
            <Switch
              checked={speedOn()}
              onChange={(v) => {
                set({ showSpeed: v });
                void publishStats();
              }}
            />
          </div>
          <div className="row">
            <div className="grow">
              <div className="title">{t('Airtime (just for fun)', 'Airtime (voor de lol)')}</div>
              <div className="sub">{t('Measures jumps with the motion sensor while you ski. Rough: a phone in a pocket only roughly agrees', 'Meet sprongen met de bewegingssensor tijdens het skiën. Grof: een telefoon in je zak meet het maar ongeveer')}</div>
            </div>
            <Switch
              checked={settings.airtime}
              onChange={async (v) => {
                if (v && !(await requestMotion())) return toast('alert', t('Motion sensor blocked', 'Bewegingssensor geblokkeerd'), t('Allow motion access in your phone settings.', 'Sta bewegingstoegang toe in je telefooninstellingen.'));
                set({ airtime: v });
                syncAirtime();
              }}
            />
          </div>
        </div>
      </Section>

      <Section title={t('Try it out', 'Uitproberen')}>
        <div className="card">
          <div className="muted small" style={{ marginBottom: 10 }}>
            {t('Not on the mountain yet? Generate a realistic ski day at Zettersfeld to explore the speed graph, map replay, stats and achievements.', 'Nog niet op de berg? Maak een realistische skidag op Zettersfeld aan om de grafiek, kaart, statistieken en prestaties te bekijken.')}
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
            {busy ? t('Generating…', 'Bezig…') : t('Simulate a ski day', 'Simuleer een skidag')}
          </button>
          {hasSim && (
            <button className="btn sm ghost block mt" onClick={() => clearSimulated()}>
              {t('Remove simulated days', 'Gesimuleerde dagen verwijderen')}
            </button>
          )}
        </div>
      </Section>

      <Section title={t('Emergency', 'Noodgeval')}>
        <div className="card tight" style={{ padding: '4px 14px' }}>
          <a className="row" href="tel:140" style={{ textDecoration: 'none', color: 'inherit' }}>
            <div className="grow">
              <div className="title">{t('Bergrettung (mountain rescue)', 'Bergrettung (bergredding)')}</div>
              <div className="sub">{t('Austria', 'Oostenrijk')}</div>
            </div>
            <b className="num" style={{ color: 'var(--bad)' }}>140</b>
          </a>
          <a className="row" href="tel:112" style={{ textDecoration: 'none', color: 'inherit' }}>
            <div className="grow">
              <div className="title">{t('European emergency number', 'Europees alarmnummer')}</div>
              <div className="sub">{t('Works without a SIM', 'Werkt zonder simkaart')}</div>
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
          {backend.mode === 'demo' ? t('Demo mode (data on this device)', 'Demomodus (data op dit toestel)') : t('Connected to the group', 'Verbonden met de groep')} · {t('Piste map', 'Pistekaart')}: {resort.source === 'approximate' ? 'approximate' : 'OpenStreetMap'}
        </div>
        <button
          className="btn sm ghost mt"
          onClick={async () => {
            await stopTracking();
            await backend.signOut();
          }}
        >
          {t('Sign out', 'Uitloggen')}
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
  const [birthYear, setBirthYear] = useState(me.birthYear ? String(me.birthYear) : '');
  return (
    <Modal onClose={onClose}>
      <h3>{t('Your profile', 'Jouw profiel')}</h3>
      <div className="center" style={{ marginBottom: 14 }}>
        <div style={{ display: 'inline-block' }}>
          <Avatar name={name || '?'} color={color} size="lg" />
        </div>
      </div>
      <label className="field">
        <span>{t('Name', 'Naam')}</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        <span>{t('Birth year', 'Geboortejaar')}</span>
        <input className="input" type="number" inputMode="numeric" min={1920} max={new Date().getFullYear()} value={birthYear} onChange={(e) => setBirthYear(e.target.value)} placeholder={t('e.g. 1998', 'bijv. 1998')} />
      </label>
      <div className="field">
        <span>{t('Map colour', 'Kleur op de kaart')}</span>
        <div className="flex" style={{ flexWrap: 'wrap' }}>
          {AVATAR_COLORS.map((c) => (
            <button key={c} onClick={() => setColor(c)} style={{ width: 38, height: 38, borderRadius: '50%', background: c, border: color === c ? '3px solid #fff' : '3px solid transparent' }} aria-label={c} />
          ))}
        </div>
      </div>
      <button
        className="btn primary block"
        onClick={async () => {
          const by = Number(birthYear) || undefined;
          await backend.updateProfile({ name: name.trim() || me.name, color, ...(by ? { birthYear: by } : {}) });
          store.set({ me: { ...me, name: name.trim() || me.name, color, birthYear: by ?? me.birthYear } });
          await publishStats();
          onClose();
        }}
      >
        {t('Save', 'Opslaan')}
      </button>
    </Modal>
  );
}
