import { thisDevice } from '../lib/testmode';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Seg } from '../components/motion';
import { t } from '../lib/i18n';
import { Avatar, Page, Switch } from '../components/ui';
import { Icon, type IconName } from '../components/icons';
import { EditProfile } from '../components/EditProfile';
import { LogoMark, MOTTO, Wordmark } from '../brand/Logo';
import { resort } from '../data/resort';
import { RouteLevel } from '../components/RouteLevel';
import { DEFAULT_LAST_RIDE, DEFAULT_LAST_RIDE_WARN, DEFAULT_LIFT_ALERTS } from '../lib/liftAlerts';
import { downloadStyle, offlineSince, tileList, TILE_STYLES } from '../lib/offline';
import { MAP_STYLES } from '../components/MapView';
import { resetTour } from '../components/Tour';
import { PocketCheck } from '../components/PocketCheck';
import { hasNativePower, speak } from '../lib/power';
import { clearSimulated, publishStats, resetAchievements, simulateDay, stopTracking, deleteMyData, refreshJumps, KICKER_TODO } from '../lib/services';
import { dateKey, extraOn, isAdmin, SPEED_AGE, speedOn, store, type Extra, toast, useStore, type MapStyle, type Settings as SettingsT } from '../lib/store';

type GroupId = 'look' | 'profile' | 'day' | 'offline' | 'speed' | 'privacy' | 'alerts' | 'extra' | 'try' | 'admin' | 'about';
const GROUPS: { id: GroupId; icon: IconName; label: [string, string] }[] = [
  { id: 'look', icon: 'sun', label: ['Display', 'Weergave'] },
  { id: 'profile', icon: 'user', label: ['Profile', 'Profiel'] },
  { id: 'day', icon: 'ski', label: ['Ski day', 'Skidag'] },
  { id: 'offline', icon: 'map', label: ['Offline', 'Offline'] },
  { id: 'speed', icon: 'gauge', label: ['Speed', 'Snelheid'] },
  { id: 'privacy', icon: 'locate', label: ['Privacy', 'Privacy'] },
  { id: 'alerts', icon: 'bell', label: ['Alerts', 'Meldingen'] },
  { id: 'extra', icon: 'plus', label: ['Extra', 'Extra'] },
  { id: 'try', icon: 'play', label: ['Try out', 'Uitproberen'] },
  { id: 'admin', icon: 'settings', label: ['Admin', 'Beheer'] },
  { id: 'about', icon: 'heart', label: ['About', 'Over'] }
];

/**
 * All settings on one page, grouped, with a contents rail on the left: tap a group to jump
 * there, and the rail follows along as you scroll.
 */
export function Settings({ onBack, openDay }: { onBack: () => void; openDay: (d: string) => void }) {
  const me = useStore((s) => s.me)!;
  const backend = useStore((s) => s.backend)!;
  const settings = useStore((s) => s.settings);
  const days = useStore((s) => s.days);
  const fast = useStore(speedOn);
  const admin = useStore(isAdmin);
  const previewParent = useStore((s) => s.previewParent);
  const set = (p: Partial<SettingsT>) => store.set({ settings: { ...settings, ...p } });
  // one feature at a time; the others keep what the old one-for-all switch gave them
  const setExtra = (k: Extra, v: boolean) => {
    const st = store.get();
    const all = Object.fromEntries((['photos', 'snow', 'vote', 'watch', 'buddies'] as const).map((x) => [x, extraOn(st, x)]));
    set({ extra: { ...all, [k]: v } });
  };
  const [active, setActive] = useState<GroupId>('look');
  const [edit, setEdit] = useState(false);
  const [pocket, setPocket] = useState(false);
  const [busy, setBusy] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const jumping = useRef(false);

  // the rail follows the group at the top of the screen
  useEffect(() => {
    const root = body.current?.closest('.page') ?? null;
    const io = new IntersectionObserver(
      (entries) => {
        if (jumping.current) return;
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive(top.target.id.replace('set-', '') as GroupId);
      },
      { root, rootMargin: '-90px 0px -55% 0px' }
    );
    body.current?.querySelectorAll('section').forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, []);

  const jump = (id: GroupId) => {
    setActive(id);
    jumping.current = true;
    document.getElementById(`set-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => (jumping.current = false), 700);
  };

  return (
    <Page title={t('Settings', 'Instellingen')} onBack={onBack}>
      <div className="settings">
        <nav className="settings-nav" aria-label={t('Settings groups', 'Groepen instellingen')}>
          {GROUPS.filter((g) => g.id !== 'admin' || admin).map((g) => (
            <button key={g.id} className={active === g.id ? 'on' : ''} onClick={() => jump(g.id)} aria-current={active === g.id ? 'true' : undefined}>
              <Icon name={g.icon} size={20} />
              <span>{t(...g.label)}</span>
            </button>
          ))}
        </nav>

        <div className="settings-body" ref={body}>
          <Group id="look" title={t('Display', 'Weergave')}>
            <div className="sub" style={{ marginBottom: 10 }}>
              {t('Light reads best in sun and snow glare. Auto is light 08:00–17:00 and dark in the evening.', 'Licht leest het best in zon en sneeuw. Auto is licht van 08:00 tot 17:00 en donker ’s avonds.')}
            </div>
            <div className="theme-pick">
              {(
                [
                  ['auto', 'Auto'],
                  ['light', t('Light', 'Licht')],
                  ['dark', t('Dark', 'Donker')]
                ] as const
              ).map(([id, label]) => (
                <button key={id} className={settings.theme === id ? 'on' : ''} onClick={() => set({ theme: id })} aria-pressed={settings.theme === id}>
                  <span className={`theme-swatch ${id}`} aria-hidden="true">
                    <i />
                    <i />
                  </span>
                  {label}
                </button>
              ))}
            </div>
            <div className="sub" style={{ margin: '16px 0 8px' }}>
              {t('3D map graphics', 'Graphics 3D-kaart')}
            </div>
            <Seg>
              {(
                [
                  ['eco', t('Saver', 'Zuinig')],
                  ['balanced', t('Balanced', 'Gebalanceerd')],
                  ['high', t('Beautiful', 'Mooi')]
                ] as const
              ).map(([id, label]) => (
                <button key={id} className={(settings.graphics ?? 'balanced') === id ? 'on' : ''} onClick={() => set({ graphics: id })}>
                  {label}
                </button>
              ))}
            </Seg>
            <div className="sub" style={{ marginTop: 8 }}>
              {
                {
                  eco: t('Fewer, simpler trees and one cable per lift without chairs, at normal sharpness. The map only draws when something moves: easiest on the battery.', 'Minder en simpelere bomen en één kabel per lift zonder stoeltjes, gewone scherpte. De kaart tekent alleen als er iets beweegt: het zuinigst voor je batterij.'),
                  balanced: t('Spruces with tiers, lifts with both cables and riding chairs and cabins (the map redraws 20 times a second while it’s open).', 'Sparren met lagen, liften met twee kabels en rijdende stoeltjes en cabines (de kaart tekent 20 keer per seconde zolang hij open is).'),
                  high: t('Full sharpness, more trees with snow on them, and the chairs ride smoother (30 times a second). Costs the most battery.', 'Volle scherpte, meer bomen met sneeuw erop, en de stoeltjes rijden vloeiender (30 keer per seconde). Kost de meeste batterij.')
                }[settings.graphics ?? 'balanced']
              }
            </div>
            <div className="sub" style={{ margin: '16px 0 8px' }}>
              {t('Language', 'Taal')}
            </div>
            <Seg>
              <button className={settings.lang === 'nl' ? 'on' : ''} onClick={() => set({ lang: 'nl' })}>
                Nederlands
              </button>
              <button className={settings.lang === 'en' ? 'on' : ''} onClick={() => set({ lang: 'en' })}>
                English
              </button>
            </Seg>
          </Group>

          <Group id="profile" title={t('Profile', 'Profiel')}>
            <button className="row" style={{ width: '100%', textAlign: 'left' }} onClick={() => setEdit(true)}>
              <Avatar uid={me.uid} name={me.name} color={me.color} />
              <div className="grow">
                <div className="title">{me.name}</div>
                <div className="sub">{me.birthYear ? `${t('Born', 'Geboren')} ${me.birthYear}` : t('Add your birth year', 'Voeg je geboortejaar toe')}</div>
              </div>
              <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />
            </button>
          </Group>

          <Group id="day" title={t('Ski day', 'Skidag')}>
            <button className="list-item" style={{ width: '100%', textAlign: 'left' }} onClick={() => setPocket(true)}>
              <div className="ico-tile">
                <Icon name="target" size={18} />
              </div>
              <div style={{ flex: 1 }}>
                <b>{t('Ready for your pocket', 'Klaar voor in je zak')}</b>
                <div className="muted small">{t('Check location and battery settings', 'Controleer locatie en batterij-instellingen')}</div>
              </div>
              <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />
            </button>
            <Row title={t('Start on my first lift', 'Start bij mijn eerste lift')} sub={t('Recording starts by itself when you ride your first lift', 'Opnemen start vanzelf zodra je in je eerste lift stapt')}>
              <Switch checked={settings.autoTrack} onChange={(v) => set({ autoTrack: v })} />
            </Row>
            <Row title={t('Stop at', 'Stoppen om')} sub={t('Our hotel is on the mountain', 'Ons hotel ligt op de berg')}>
              <input className="input" type="time" value={settings.autoStop} onChange={(e) => set({ autoStop: e.target.value })} style={{ width: 118, height: 40, padding: '0 8px' }} aria-label={t('Stop at', 'Stoppen om')} />
            </Row>
            <div className="sub" style={{ margin: '14px 0 2px', fontWeight: 700, color: 'var(--text)' }}>{t('The way there', 'Route erheen')}</div>
            <div className="sub" style={{ marginBottom: 8 }}>
              {t('Which pistes Mami may send you over. The ungroomed ski route counts as harder than red.', 'Over welke pistes Mami je mag sturen. De ongeprepareerde skiroute telt als zwaarder dan rood.')}
            </div>
            <RouteLevel />
            {hasNativePower() && (
              <Row title={t('Battery saver reminders', 'Herinnering batterijbesparing')} sub={t('Off when your ski day starts (it makes the GPS unreliable), back on when it ends', 'Uit als je skidag begint (die maakt de GPS onbetrouwbaar), weer aan als hij stopt')}>
                <Switch checked={settings.saverReminder !== false} onChange={(v) => set({ saverReminder: v })} />
              </Row>
            )}
            <Row title={t('Keep screen awake', 'Scherm aan houden')} sub={t('Only for the browser version; costs battery', 'Alleen voor de browserversie; kost batterij')}>
              <Switch checked={settings.keepAwake} onChange={(v) => set({ keepAwake: v })} />
            </Row>
          </Group>

          <Group id="offline" title={t('Map without reception', 'Kaart zonder bereik')}>
            <OfflineMaps />
          </Group>

          <Group id="speed" title={t('Speed', 'Snelheid')}>
            <Row title={t('Show speed', 'Snelheid tonen')} sub={t(`km/h, top speeds, race times, rankings and the Speeltuin jumps. Off by default over ${SPEED_AGE}`, `km/u, topsnelheden, racetijden, ranglijsten en de sprongen in de Speeltuin. Standaard uit boven de ${SPEED_AGE}`)}>
              <Switch
                checked={fast}
                onChange={(v) => {
                  set({ showSpeed: v });
                  void publishStats();
                }}
              />
            </Row>
            {fast && (
              <Row title={t('Measure jumps on the Speeltuin', 'Sprongen meten in de Speeltuin')} sub={t('Android and iPhone app: the motion sensor switches on by itself on the Speeltuin, also with the screen off, and is off the rest of the day.', 'Android- en iPhone-app: de bewegingssensor gaat vanzelf aan in de Speeltuin, ook met het scherm uit, en staat de rest van de dag uit.')}>
                <Switch
                  checked={settings.jumps !== false}
                  onChange={(v) => {
                    set({ jumps: v });
                    void refreshJumps();
                  }}
                />
              </Row>
            )}
            <Row title={t('Turn analysis', 'Bochtenanalyse')} sub={t('Android and iPhone app: while you ski, the motion sensors measure your turns: how far you lean left and right, your rhythm and a carve score per day and per run.', 'Android- en iPhone-app: tijdens het skiën meten de bewegingssensoren je bochten: hoe ver je links en rechts kantelt, je ritme en een carvescore per dag en per afdaling.')}>
              <Switch
                checked={settings.turns !== false}
                onChange={(v) => {
                  set({ turns: v });
                  void refreshJumps();
                }}
              />
            </Row>
            <Row title={t('Fall detection', 'Valdetectie')} sub={t('Android and iPhone app: a hard knock while skiing and then not moving for 40 s, and Mami asks if you’re OK. No answer in 60 s: your crew gets an SOS with your location.', 'Android- en iPhone-app: een harde klap tijdens het skiën en daarna 40 s niet bewegen, dan vraagt Mami of je oké bent. Geen antwoord binnen 60 s: je crew krijgt een SOS met je locatie.')}>
              <Switch checked={settings.fallDetection !== false} onChange={(v) => set({ fallDetection: v })} />
            </Row>
            {fast && (
              <>
            <Row title={t('Remind me to measure the kicker', 'Herinner me de schans op te meten')} sub={t('A message the first time each day you’re at the Speeltuin, with what to measure: then the 3D jump arcs follow the real kicker.', 'Een melding de eerste keer per dag dat je in de Speeltuin bent, met wat je moet opmeten: dan volgen de 3D-sprongbogen de echte schans.')}>
              <Switch checked={!!settings.kickerReminder} onChange={(v) => set({ kickerReminder: v })} />
            </Row>
            {settings.kickerReminder && <div className="muted small" style={{ padding: '4px 2px 6px' }}>{KICKER_TODO()}</div>}
              </>
            )}
            <div className="muted small" style={{ padding: '10px 2px 2px' }}>
              {t(
                'How Mami measures: GPS Doppler speed, corrected for the slope under you (GPS only sees speed over the map, so on a steep red most apps read up to 10% low). A reading that jumps faster than gravity allows is thrown out, and a top speed only counts if it held for two fixes in a row with a good signal.',
                'Zo meet Mami: GPS-dopplersnelheid, gecorrigeerd voor de helling onder je (GPS ziet alleen de snelheid over de kaart, dus op een steile rode meten de meeste apps tot 10% te laag). Een meting die sneller stijgt dan de zwaartekracht toelaat valt af, en een topsnelheid telt alleen als hij twee metingen achter elkaar standhield met goed signaal.'
              )}
            </div>
          </Group>

          <Group id="privacy" title={t('Privacy', 'Privacy')}>
            <Row title={t('Share my location', 'Deel mijn locatie')} sub={t('The crew sees you on the live map', 'De crew ziet je op de live kaart')}>
              <Switch
                checked={settings.shareLocation}
                onChange={(v) => {
                  set({ shareLocation: v });
                  if (!v) void backend.publishLocation(null);
                }}
              />
            </Row>
            <div className="muted small" style={{ padding: '10px 2px 4px' }}>
              {t(
                'Only people who joined with the group code see anything. Your position is taken off the map when you stop, sign out or switch this off, and the crew hides anyone not seen for 30 minutes. Your birth year stays private.',
                'Alleen wie met de groepscode lid is ziet iets. Je positie gaat van de kaart als je stopt, uitlogt of dit uitzet, en de crew verbergt iedereen die 30 minuten niet gezien is. Je geboortejaar blijft privé.'
              )}
            </div>
            <DeleteMine />
          </Group>

          <Group id="alerts" title={t('Alerts', 'Meldingen')}>
            <Row title={t('Meetups and SOS', 'Afspraken en SOS')} sub={t('A ping when someone calls a meetup', 'Een melding bij een nieuwe afspraak')}>
              <Switch
                checked={settings.notifications}
                onChange={async (v) => {
                  // iPhone: a website in Safari can't get push, only one added to the home screen
                  if (v && backend.mode !== 'demo' && thisDevice() === 'iphone-safari')
                    return toast('bell', t('Add Mami to your home screen first', 'Zet Mami eerst op je beginscherm'), t('Share button → “Add to Home Screen”, open Mami from that icon and switch this on there.', 'Deelknop → “Zet op beginscherm”, open Mami via dat icoon en zet dit daar aan.'), 9000);
                  if (v && !(await backend.enablePush())) return toast('bell', t('Notifications blocked', 'Meldingen geblokkeerd'), t('Allow them in your browser or phone settings.', 'Sta ze toe in je browser- of telefooninstellingen.'));
                  set({ notifications: v });
                }}
              />
            </Row>
            <div className="sub" style={{ margin: '18px 0 2px', fontWeight: 700, color: 'var(--text)' }}>{t('Lifts', 'Liften')}</div>
            <div className="sub" style={{ marginBottom: 6 }}>
              {t(
                'A ping when a lift closes or stops, or the queue gets long (or short again). The time per lift: its last ride. There is no live feed from the lift company: the crew reports it, and phones notice a stopped chair or a long wait by themselves.',
                'Een melding als een lift dicht gaat of stilstaat, of de rij lang wordt (of weer kort). Met de tijd per lift: de laatste rit. Er is geen live feed van de liftmaatschappij: de crew meldt het, en telefoons zien zelf een stilstaande stoel of lange wachttijd.'
              )}
            </div>
            {resort.lifts.map((l) => {
              const on = (settings.liftAlerts ?? DEFAULT_LIFT_ALERTS).includes(l.id);
              return (
                <div key={l.id} className="row lift-row">
                  <div className="grow">
                    <div className="title">{l.name}</div>
                    <div className="sub">{l.official}</div>
                    <label className="lift-last">
                      {t('Last ride', 'Laatste rit')}
                      <select
                        className="input last-ride"
                        value={settings.lastRides?.[l.id] ?? DEFAULT_LAST_RIDE}
                        onChange={(e) => set({ lastRides: { ...settings.lastRides, [l.id]: e.target.value } })}
                        aria-label={`${t('Last ride', 'Laatste rit')} ${l.name}`}
                      >
                        {LAST_RIDE_CHOICES.map((x) => (
                          <option key={x} value={x}>
                            {x}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <Switch
                    checked={on}
                    onChange={(v) => {
                      const cur = settings.liftAlerts ?? DEFAULT_LIFT_ALERTS;
                      set({ liftAlerts: v ? [...cur, l.id] : cur.filter((x) => x !== l.id) });
                    }}
                  />
                </div>
              );
            })}
            <div className="sub" style={{ margin: '18px 0 2px', fontWeight: 700, color: 'var(--text)' }}>{t('Last ride', 'Laatste rit')}</div>
            <div className="sub" style={{ marginBottom: 10 }}>
              {t(
                `The area runs until 16:00; set a lift's own time above once you've seen it on the board at the station. You get a ping for the lifts you've switched on.`,
                `Het gebied draait tot 16:00; zet hierboven de eigen tijd van een lift als je die op het bord bij het station ziet. Je krijgt een melding voor de liften die aan staan.`
              )}
            </div>
            <div className="sub" style={{ marginBottom: 8 }}>{t('Warn me before the last ride', 'Waarschuw me voor de laatste rit')}</div>
            <Seg>
              {[0, 10, 15, 30].map((m) => (
                <button key={m} className={(settings.lastRideWarn ?? DEFAULT_LAST_RIDE_WARN) === m ? 'on' : ''} onClick={() => set({ lastRideWarn: m })}>
                  {m ? `${m} min` : t('Off', 'Uit')}
                </button>
              ))}
            </Seg>
          </Group>



          <Group id="extra" title={t('Extra', 'Extra')}>
            <div className="muted small" style={{ margin: '0 0 6px' }}>
              {t('Less used, so off by default to keep Mami simple. Switch on what you want.', 'Minder gebruikt, dus standaard uit om Mami simpel te houden. Zet aan wat je wilt.')}
            </div>
            <Row title={t('Photos', 'Foto’s')} sub={t('Camera button on the ski screen, the photo wall, photos on the map and in the recap.', 'Cameraknop op het skischerm, de fotomuur, foto’s op de kaart en in het dagoverzicht.')}>
              <Switch checked={extraOn(store.get(), 'photos')} onChange={(v) => setExtra('photos', v)} />
            </Row>
            <Row title={t('Piste reports', 'Piste-meldingen')} sub={t('On the lift after a run: “How was it?” (icy, slushy, moguls…). The crew sees it in the feed.', 'In de lift na een afdaling: “Hoe was het?” (ijzig, papsneeuw, bulten…). De crew ziet het in de feed.')}>
              <Switch checked={extraOn(store.get(), 'snow')} onChange={(v) => setExtra('snow', v)} />
            </Row>
            <Row title={t('Evening vote', 'Stemming van de avond')} sub={t('Vote for the crash, the style and the MVP of the day.', 'Stem op de crash, de stijl en de MVP van de dag.')}>
              <Switch checked={extraOn(store.get(), 'vote')} onChange={(v) => setExtra('vote', v)} />
            </Row>
            <Row title={t('Warn me if far away', 'Waarschuw als ver weg')} sub={t('On a friend’s card on the map: a warning when they’re more than 800 m away or their phone goes quiet.', 'Op de kaart van een vriend: een melding als die meer dan 800 m weg is of de telefoon stil valt.')}>
              <Switch checked={extraOn(store.get(), 'watch')} onChange={(v) => setExtra('watch', v)} />
            </Row>
            <Row title={t('Lift buddies', 'Liftmaatjes')} sub={t('In Rankings: who you shared the most chairs with, and the crew’s closest duo.', 'In Ranglijst: met wie je het vaakst in een stoeltje zat, en het hechtste duo van de crew.')}>
              <Switch checked={extraOn(store.get(), 'buddies')} onChange={(v) => setExtra('buddies', v)} />
            </Row>
            <Row title={t('Voice coach', 'Spraakcoach')} sub={t('After each run, once you’re on the lift: your carve score, the weaker side, top speed and sprint time, spoken in your earbuds or from your pocket.', 'Na elke afdaling, zodra je in de lift zit: je carvescore, de zwakkere kant, topsnelheid en sprinttijd, gesproken in je oortjes of uit je zak.')}>
              <Switch
                checked={!!settings.voiceCoach}
                onChange={(v) => {
                  set({ voiceCoach: v });
                  if (v) void speak(t('Voice coach on. After each run I’ll tell you how it went.', 'Spraakcoach aan. Na elke afdaling vertel ik hoe het ging.'), settings.lang ?? 'nl');
                }}
              />
            </Row>
          </Group>

          <Group id="try" title={t('Try out', 'Uitproberen')}>
            <button className="btn primary block" style={{ marginBottom: 12 }} onClick={() => store.set({ overlay: { kind: 'test' } })} data-testid="open-test">
              🧪 {t('Test mode', 'Testmodus')}
            </button>
            <div className="sub" style={{ marginBottom: 14 }}>
              {t('Location, battery, crew and notification tests for at home.', 'Locatie-, batterij-, crew- en meldingstests voor thuis.')}
            </div>
            <div className="sub" style={{ marginBottom: 10 }}>
              {t('Not on the mountain yet? Make a realistic ski day to explore the app.', 'Nog niet op de berg? Maak een realistische skidag om de app te verkennen.')}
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
            <button className="btn sm ghost block mt" onClick={() => store.set({ overlay: { kind: 'evening', date: dateKey() } })}>
              {t('Preview the evening summary', 'Bekijk het avondoverzicht alvast')}
            </button>
            {Object.values(days).some((d) => d.simulated) && (
              <button className="btn sm ghost block mt" onClick={() => clearSimulated()}>
                {t('Remove simulated days', 'Gesimuleerde dagen verwijderen')}
              </button>
            )}
            <ResetAchievements />
          </Group>

          {admin && (
            <Group id="admin" title={t('Admin', 'Beheer')}>
              <Row
                title={t('See it as a parent', 'Bekijk als ouder')}
                sub={t('Speed, race times and jumps disappear, the way crew over 25 see Mami by default. Only for you, only now: your own stats stay as they are.', 'Snelheid, racetijden en sprongen verdwijnen, zoals de crew boven de 25 Mami standaard ziet. Alleen voor jou en alleen nu: je eigen statistieken blijven zoals ze zijn.')}
              >
                <Switch checked={!!previewParent} onChange={(v) => store.set({ previewParent: v })} />
              </Row>
            </Group>
          )}

          <Group id="about" title={t('About', 'Over')}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 14 }}>
              <LogoMark size={30} />
              <Wordmark size={24} />
            </div>
            <div className="sub" style={{ marginTop: 8 }}>
              {MOTTO} · {resort.name}
              <br />
              {t('Made by', 'Gemaakt door')} <b style={{ color: 'var(--text)' }}>Marijn Lagerweij</b>
              <br />
              {backend.mode === 'demo' ? t('Demo mode: data stays on this device', 'Demomodus: data blijft op dit toestel') : t('Connected to the group', 'Verbonden met de groep')}
              <br />
              {__MAMI_BUILD__ ? `Build ${__MAMI_BUILD__}` : t('Web version', 'Webversie')}
            </div>
            {pocket && <PocketCheck onClose={() => setPocket(false)} />}
            <button className="btn sm ghost block" style={{ marginTop: 10 }} onClick={() => (resetTour(), location.reload())}>
              {t('Show the welcome tour again', 'Rondleiding opnieuw bekijken')}
            </button>
            <button
              className="btn quiet block"
              style={{ marginTop: 14, color: 'var(--bad)' }}
              onClick={async () => {
                await stopTracking();
                await backend.signOut();
              }}
            >
              {t('Sign out', 'Uitloggen')}
            </button>
          </Group>
        </div>
      </div>
      {edit && <EditProfile onClose={() => setEdit(false)} />}
    </Page>
  );
}

/** Download the photo-style maps once, on wifi, so they work where reception drops. */
const LAST_RIDE_CHOICES = ['15:00', '15:15', '15:30', '15:45', '16:00', '16:15', '16:30', '16:45', '17:00'];

function OfflineMaps() {
  const [busy, setBusy] = useState<MapStyle | null>(null);
  const [progress, setProgress] = useState(0);
  const [, refresh] = useState(0);
  return (
    <>
      <div className="sub" style={{ marginBottom: 6 }}>
        {t(
          'The Mami map, the 3D map, pistes, huts and your tracking always work without reception. The other map styles need a one-time download, best on wifi.',
          'De Mami-kaart, de 3D-kaart, pistes, hutten en je metingen werken altijd zonder bereik. De andere kaartstijlen moet je één keer downloaden, het liefst op wifi.'
        )}
      </div>
      {TILE_STYLES.map((id) => {
        const m = MAP_STYLES.find((x) => x.id === id)!;
        const since = offlineSince(id);
        return (
          <Row key={id} title={t(...m.label)} sub={busy === id ? `${t('Downloading', 'Downloaden')}… ${progress}%` : since ? t('Ready offline', 'Offline klaar') : `${tileList(id).length} ${t('tiles', 'tegels')}`}>
            {since && busy !== id ? (
              <Icon name="check" size={20} style={{ color: 'var(--good)' }} />
            ) : (
              <button
                className="btn sm"
                disabled={!!busy}
                onClick={async () => {
                  setBusy(id);
                  setProgress(0);
                  const ok = await downloadStyle(id, (d, n) => setProgress(Math.round((d / n) * 100)));
                  setBusy(null);
                  refresh((x) => x + 1);
                  if (!offlineSince(id)) toast('alert', t('Download incomplete', 'Download niet compleet'), `${ok}/${tileList(id).length} ${t('tiles. Try again on wifi.', 'tegels. Probeer opnieuw op wifi.')}`);
                }}
                aria-label={`${t('Download', 'Download')} ${t(...m.label)}`}
              >
                <Icon name="download" size={16} />
              </button>
            )}
          </Row>
        );
      })}
    </>
  );
}

function Group({ id, title, children }: { id: GroupId; title: string; children: ReactNode }) {
  return (
    <section id={`set-${id}`}>
      <h2>{title}</h2>
      <div className="card">{children}</div>
    </section>
  );
}

function Row({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <div className="row">
      <div className="grow">
        <div className="title">{title}</div>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {children}
    </div>
  );
}

/** Everything you put into the group, gone: two taps, the second one red. */
function DeleteMine() {
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div style={{ marginTop: 8 }}>
      <button
        className={`btn sm block ${sure ? 'danger' : 'ghost'}`}
        disabled={busy}
        onClick={async () => {
          if (!sure) return setSure(true);
          setBusy(true);
          try {
            await deleteMyData();
          } catch {
            setBusy(false);
            setSure(false);
            toast('alert', t('Couldn’t delete everything', 'Niet alles kon verwijderd worden'), t('Check your connection and try again.', 'Controleer je verbinding en probeer het opnieuw.'), 6000, 'bad');
          }
        }}
        style={sure ? undefined : { color: 'var(--bad)' }}
      >
        {busy ? t('Deleting…', 'Bezig met verwijderen…') : sure ? t('Yes, delete my data and sign me out', 'Ja, verwijder mijn gegevens en log me uit') : t('Delete my data from the group', 'Verwijder mijn gegevens uit de groep')}
      </button>
      {sure && !busy && (
        <div className="muted small" style={{ marginTop: 6 }}>
          {t('Removes your position, stats, tracks, jumps, photos, votes and meetups, and your days on this phone. This can’t be undone.', 'Verwijdert je positie, statistieken, routes, sprongen, foto’s, stemmen en afspraken, en je dagen op deze telefoon. Dit kan niet ongedaan worden.')}
        </div>
      )}
    </div>
  );
}

/** Start achievements over: two taps, and it says what stays. */
function ResetAchievements() {
  const unlocked = useStore((s) => Object.keys(s.unlocked).length);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="mt">
      <button
        className={`btn sm block ${sure ? 'danger' : 'ghost'}`}
        disabled={busy}
        onClick={async () => {
          if (!sure) return setSure(true);
          setBusy(true);
          await resetAchievements();
          setBusy(false);
          setSure(false);
          toast('trophy', t('Achievements start over', 'Prestaties beginnen opnieuw'), t('Everything from now on counts.', 'Alles vanaf nu telt mee.'), 4000);
        }}
      >
        {busy ? t('Resetting…', 'Bezig…') : sure ? (unlocked ? t(`Yes, reset ${unlocked} achievements`, `Ja, zet ${unlocked} prestaties terug`) : t('Yes, start over', 'Ja, begin opnieuw')) : t('Reset achievements', 'Prestaties resetten')}
      </button>
      {sure && !busy && (
        <div className="muted small" style={{ marginTop: 6 }}>
          {t(
            'All badges go back to zero and count again from now: earlier runs, jumps, meetups and photos no longer count towards them. Your days, stats and records stay. Tap again to confirm.',
            'Alle badges gaan terug naar nul en tellen opnieuw vanaf nu: eerdere afdalingen, sprongen, afspraken en foto’s tellen er niet meer voor mee. Je dagen, statistieken en records blijven. Tik nog een keer om te bevestigen.'
          )}
        </div>
      )}
    </div>
  );
}
