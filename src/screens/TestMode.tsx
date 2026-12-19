import { useEffect, useState } from 'react';
import { locale, t } from '../lib/i18n';
import { Avatar, Page, Stat } from '../components/ui';
import { Seg } from '../components/motion';
import { TestMap } from '../components/TestMap';
import { RouteTest } from '../components/RouteTest';
import { PocketScreen } from '../components/PocketMode';
import { clearSimulated, keepScreenOn, publishStats, screenChanged, simulateDay, startTracking, stopTracking } from '../lib/services';
import { showNotification } from '../lib/power';
import { store, toast, useStore } from '../lib/store';
import {
  batteryTests,
  cancelBatteryTest,
  drainPerHour,
  endBatteryTest,
  longestSendGap,
  phoneBattery,
  removeBatteryTest,
  startBatteryTest,
  startLocTest,
  stopLocTest,
  thisDevice,
  type BatteryTest,
  type Device
} from '../lib/testmode';

type Tab = 'loc' | 'battery' | 'crew' | 'route' | 'more';

const ago = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toLocaleString(locale(), { maximumFractionDigits: 1 })} ${t('h', 'u')}`;
};
const clock = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Test mode: try everything at home, far from the mountain. Nothing here counts for your stats. */
export function TestMode({ onBack }: { onBack: () => void }) {
  const [tab, setTab] = useState<Tab>('loc');
  return (
    <Page title={t('Test mode', 'Testmodus')} onBack={onBack}>
      <div className="muted small" style={{ marginBottom: 12 }}>
        {t(
          'For trying Mami at home. Nothing you do here counts for your ski days, records or the crew’s rankings.',
          'Om Mami thuis te testen. Niets wat je hier doet telt mee voor je skidagen, records of de ranglijsten van de crew.'
        )}
      </div>
      <Seg className="seg" style={{ marginBottom: 14 }}>
        {(
          [
            ['loc', t('Location', 'Locatie')],
            ['battery', t('Battery', 'Batterij')],
            ['crew', t('Crew', 'Crew')],
            ['route', t('Route', 'Route')],
            ['more', t('More', 'Meer')]
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </Seg>
      {tab === 'loc' && <LocationTest />}
      {tab === 'battery' && <BatteryTestCard />}
      {tab === 'crew' && <CrewCheck />}
      {tab === 'route' && <RouteTest />}
      {tab === 'more' && <More onBack={onBack} />}
    </Page>
  );
}

// ---------- location & speed ----------

function LocationTest() {
  const lt = useStore((s) => s.locTest);
  const tracking = useStore((s) => s.tracking && !s.standby); // auto mode's wait for a lift steps aside
  const pocket = useStore((s) => s.pocketTest);
  const share = useStore((s) => s.settings.shareLocation);
  const crew = useStore((s) => s.locations);
  const me = useStore((s) => s.me);
  const [big, setBig] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const now = Date.now();
  const last = lt?.fixes[lt.fixes.length - 1];
  const lastSent = lt?.sent[lt.sent.length - 1];
  const fresh = crew.filter((c) => now - c.t < 60 * 60_000);

  const pocketOn = async (on: boolean) => {
    store.set({ pocketTest: on });
    screenChanged();
    const how = await keepScreenOn(on);
    if (on && !how)
      setNote(t('This phone may still lock the screen: set Auto-Lock to Never for the test.', 'Deze telefoon vergrendelt het scherm misschien toch: zet Automatisch vergrendelen op Nooit voor de test.'));
  };

  return (
    <>
      {pocket && lt && <PocketScreen last={last?.t} error={lt.error} onUnlock={() => void pocketOn(false)} label={t('Location test: sharing your location', 'Locatietest: je locatie wordt gedeeld')} />}
      <div className="card">
        <div className="title" style={{ fontWeight: 700 }}>{t('Location test', 'Locatietest')}</div>
        <div className="muted small" style={{ marginTop: 4 }}>
          {t(
            'Shares your position with the crew exactly like on the mountain (every 20 s when you move, every 2 min standing still), on a street map of wherever you are. Others who test show up too.',
            'Deelt je positie met de crew precies zoals op de berg (elke 20 s als je beweegt, elke 2 min als je stilstaat), op een gewone kaart van waar je bent. Anderen die testen zie je ook.'
          )}
        </div>
        {!share && <div className="small" style={{ marginTop: 8, color: 'var(--warn, #f5a524)' }}>{t('Sharing your location is off in Settings › Privacy: the crew won’t see you.', 'Locatie delen staat uit in Instellingen › Privacy: de crew ziet je niet.')}</div>}
        {tracking && !lt && <div className="small" style={{ marginTop: 8 }}>{t('A ski day is being recorded: end it first (they share one GPS).', 'Er loopt een skidag-opname: stop die eerst (ze delen één GPS).')}</div>}
        <div className="grid2" style={{ marginTop: 12 }}>
          {!lt ? (
            <button className="btn primary block" disabled={tracking} onClick={() => void startLocTest()} style={{ gridColumn: 'span 2' }} data-testid="loctest-start">
              📍 {t('Start location test', 'Start locatietest')}
            </button>
          ) : (
            <>
              <button className="btn block" onClick={() => void pocketOn(true)} data-testid="loctest-pocket">
                🌙 {t('Pocket mode', 'Zakmodus')}
              </button>
              <button className="btn quiet block" onClick={() => void stopLocTest()} data-testid="loctest-stop">
                {t('Stop', 'Stop')}
              </button>
            </>
          )}
        </div>
        {note && <div className="small" style={{ marginTop: 8, color: 'var(--warn, #f5a524)' }}>{note}</div>}
      </div>

      {lt && (
        <>
          {lt.error && (!last || now - last.t > 30_000) && (
            <div className="card small" style={{ color: 'var(--bad)' }}>
              {lt.error === 'denied'
                ? t('Location isn’t allowed. iPhone: Settings › Privacy › Location Services › Safari Websites (or Mami) › While Using + Precise.', 'Locatie is niet toegestaan. iPhone: Instellingen › Privacy › Locatievoorzieningen › Safari-websites (of Mami) › Bij gebruik + Exacte locatie.')
                : t('No GPS signal yet. Go outside or near a window.', 'Nog geen GPS-signaal. Ga naar buiten of bij een raam.')}
            </div>
          )}
          <button className="btn sm quiet block" style={{ margin: '10px 0' }} onClick={() => setBig((b) => !b)}>
            {big ? t('Show the map', 'Toon de kaart') : `🏎️ ${t('Speed test (big numbers)', 'Snelheidstest (grote cijfers)')}`}
          </button>
          {big ? (
            <div className="card center" data-testid="speed-test">
              <div className="speed-big">{last && now - last.t < 10_000 ? Math.round(last.v * 3.6) : '–'}</div>
              <div className="muted">km/h</div>
              <div className="grid2" style={{ marginTop: 14, textAlign: 'left' }}>
                <Stat label={t('Top speed (as Mami counts it)', 'Topsnelheid (zoals Mami telt)')} value={Math.round(lt.topSpeed * 3.6)} unit="km/h" />
                <Stat label={t('Accuracy', 'Nauwkeurigheid')} value={last ? `±${last.acc}` : '–'} unit="m" />
                <Stat label={t('Raw GPS peak (not counted)', 'Ruwe GPS-piek (telt niet)')} value={Math.round((lt.rawTop ?? 0) * 3.6)} unit="km/h" />
              </div>
              <div className="muted small" style={{ marginTop: 10, textAlign: 'left' }}>
                {t(
                  'In a car or on a bike: compare with the speedometer (a passenger holds the phone). The speed goes through the same filter as on the mountain: GPS spikes and jumps are thrown out, and a top speed only counts when it held over two accurate positions that agree with it. The raw peak shows what the filter kept out.',
                  'In de auto of op de fiets: vergelijk met de teller (laat een passagier de telefoon vasthouden). De snelheid gaat door hetzelfde filter als op de berg: GPS-pieken en sprongen vallen weg, en een topsnelheid telt pas als hij twee nauwkeurige posities lang aanhield en die het met elkaar eens zijn. De ruwe piek laat zien wat het filter tegenhield.'
                )}
              </div>
            </div>
          ) : (
            <TestMap fixes={lt.fixes} crew={fresh} meUid={me?.uid} />
          )}
          <div className="grid2" style={{ marginTop: 10 }}>
            <Stat label={t('Last GPS fix', 'Laatste GPS-positie')} value={last ? ago(now - last.t) : '–'} />
            <Stat label={t('Sent to the crew', 'Naar de crew gestuurd')} value={`${lt.sent.length}×`} />
            <Stat label={t('Last sent', 'Laatst gestuurd')} value={lastSent ? ago(now - lastSent) : '–'} />
            <Stat label={t('Longest without sending', 'Langst niets gestuurd')} value={ago(longestSendGap(lt, now))} />
            <Stat label={t('Longest without GPS', 'Langst zonder GPS')} value={ago(lt.maxGap)} />
            <Stat label={t('Accuracy', 'Nauwkeurigheid')} value={last ? `±${last.acc}` : '–'} unit="m" />
          </div>
          <div className="muted small" style={{ marginTop: 10 }}>
            {t(
              `Test running for ${ago(now - lt.since)}. Good: “longest without sending” stays around 2 min. Much longer after pocket mode means the phone paused Mami.`,
              `Test loopt ${ago(now - lt.since)}. Goed: “langst niets gestuurd” blijft rond de 2 min. Veel langer na de zakmodus betekent dat de telefoon Mami heeft gepauzeerd.`
            )}
          </div>
        </>
      )}

      {!lt && fresh.length > 0 && (
        <div className="card">
          <div className="muted small" style={{ marginBottom: 8 }}>{t('Crew on the map in the last hour', 'Crew op de kaart in het afgelopen uur')}</div>
          <TestMap fixes={[]} crew={fresh} meUid={me?.uid} />
        </div>
      )}
    </>
  );
}

// ---------- battery ----------

const WHAT: [string, [string, string]][] = [
  ['pocket-web', ['Pocket mode (website)', 'Zakmodus (website)']],
  ['app-pocket', ['App in my pocket, screen off', 'App in mijn zak, scherm uit']],
  ['loctest', ['Location test on screen', 'Locatietest op het scherm']],
  ['normal', ['Normal use, no Mami', 'Normaal gebruik, zonder Mami']]
];

function BatteryTestCard() {
  const [list, setList] = useState<BatteryTest[]>(batteryTests);
  const [pct, setPct] = useState('');
  const [auto, setAuto] = useState<number | null>(null);
  const [what, setWhat] = useState(WHAT[0][0]);
  const open = list.length && list[list.length - 1].end == null ? list[list.length - 1] : null;
  const done = list.filter((b) => b.end != null).reverse();
  const refresh = () => setList(batteryTests());

  useEffect(() => {
    void phoneBattery().then((b) => {
      setAuto(b);
      // the phone's own level as a suggestion, never over what was typed in the meantime
      if (b != null) setPct((p) => (p === '' ? String(b) : p));
    });
  }, [open?.start]);

  const n = Number(pct);
  const valid = pct.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 100;
  const label = (id: string) => t(...(WHAT.find((w) => w[0] === id)?.[1] ?? [id, id]));

  return (
    <>
      <div className="card">
        <div className="title" style={{ fontWeight: 700 }}>{t('Battery test', 'Batterijtest')}</div>
        <div className="muted small" style={{ marginTop: 4 }}>
          {t(
            'Write down the battery % at the start and at the end; Mami keeps the times and works out what a ski day from 9 to 4 costs. Test for at least an hour, and don’t charge meanwhile.',
            'Schrijf het batterij-% op bij de start en aan het eind; Mami houdt de tijden bij en rekent uit wat een skidag van 9 tot 16 uur kost. Test minstens een uur, en laad niet op tussendoor.'
          )}
        </div>
        {auto == null && <div className="muted small" style={{ marginTop: 6 }}>{t('iPhone: the % is at the top right (turn on Battery Percentage in Settings › Battery).', 'iPhone: het % staat rechtsboven (zet Batterijpercentage aan in Instellingen › Batterij).')}</div>}
        {open ? (
          <>
            <div className="small" style={{ marginTop: 12 }}>
              {t(`Started ${clock(open.start)} at ${open.startPct}% (${ago(Date.now() - open.start)} ago) · ${label(open.what)}`, `Gestart ${clock(open.start)} op ${open.startPct}% (${ago(Date.now() - open.start)} geleden) · ${label(open.what)}`)}
            </div>
            <label className="field" style={{ display: 'block', marginTop: 10 }}>
              <span className="small">{t('Battery now (%)', 'Batterij nu (%)')}</span>
              <input className="input" inputMode="numeric" value={pct} onChange={(e) => setPct(e.target.value.replace(/[^0-9]/g, ''))} placeholder="%" data-testid="battery-pct" />
            </label>
            <div className="grid2" style={{ marginTop: 10 }}>
              <button
                className="btn primary block"
                disabled={!valid || n > open.startPct}
                onClick={() => {
                  endBatteryTest(n);
                  setPct('');
                  refresh();
                }}
                data-testid="battery-end"
              >
                {t('End test', 'Test afronden')}
              </button>
              <button
                className="btn quiet block"
                onClick={() => {
                  cancelBatteryTest();
                  refresh();
                }}
              >
                {t('Cancel', 'Annuleren')}
              </button>
            </div>
            {valid && n > open.startPct && <div className="small" style={{ marginTop: 6, color: 'var(--warn, #f5a524)' }}>{t('Higher than at the start: was the phone charging?', 'Hoger dan bij de start: lag de telefoon aan de lader?')}</div>}
          </>
        ) : (
          <>
            <div className="small" style={{ marginTop: 12, fontWeight: 600 }}>{t('What are you testing?', 'Wat test je?')}</div>
            <select className="input" style={{ marginTop: 6 }} value={what} onChange={(e) => setWhat(e.target.value)} data-testid="battery-what">
              {WHAT.map(([id]) => (
                <option key={id} value={id}>
                  {label(id)}
                </option>
              ))}
            </select>
            <label className="field" style={{ display: 'block', marginTop: 10 }}>
              <span className="small">{t('Battery now (%)', 'Batterij nu (%)')}</span>
              <input className="input" inputMode="numeric" value={pct} onChange={(e) => setPct(e.target.value.replace(/[^0-9]/g, ''))} placeholder="%" data-testid="battery-pct" />
            </label>
            <button
              className="btn primary block mt"
              disabled={!valid}
              onClick={() => {
                startBatteryTest(n, what, auto != null && n === auto);
                setPct('');
                refresh();
              }}
              data-testid="battery-start"
            >
              🔋 {t('Start battery test', 'Start batterijtest')}
            </button>
          </>
        )}
      </div>

      {done.map((b) => {
        const rate = drainPerHour(b);
        return (
          <div className="card" key={b.start} data-testid="battery-result">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <div className="title" style={{ fontWeight: 700 }}>{label(b.what)}</div>
              <button className="btn sm ghost" onClick={() => (removeBatteryTest(b.start), refresh())} aria-label={t('Remove', 'Verwijder')}>
                ✕
              </button>
            </div>
            <div className="small muted">
              {new Date(b.start).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })} · {clock(b.start)}–{clock(b.end!)} · {b.startPct}% → {b.endPct}%
            </div>
            {rate == null ? (
              <div className="small" style={{ marginTop: 6 }}>{t('Too short to say (test at least 15 min, better an hour).', 'Te kort om iets te zeggen (test minstens 15 min, liever een uur).')}</div>
            ) : (
              <div className="grid2" style={{ marginTop: 8 }}>
                <Stat label={t('Per hour', 'Per uur')} value={rate.toLocaleString(locale(), { maximumFractionDigits: 1 })} unit="%" />
                <Stat label={t('Ski day 9–16 (7 h)', 'Skidag 9–16 (7 u)')} value={Math.round(rate * 7)} unit="%" />
              </div>
            )}
            {rate != null && rate * 7 > 80 && (
              <div className="small" style={{ marginTop: 6, color: 'var(--warn, #f5a524)' }}>{t('That won’t last a full day: take a power bank.', 'Dat houdt geen hele dag: neem een powerbank mee.')}</div>
            )}
          </div>
        );
      })}
    </>
  );
}

// ---------- crew-check ----------

const DEVICE: Record<Device, [string, string]> = {
  'android-app': ['Android app', 'Android-app'],
  'ios-app': ['iPhone app', 'iPhone-app'],
  'iphone-home': ['iPhone, home screen', 'iPhone, beginscherm'],
  'iphone-safari': ['iPhone, in Safari', 'iPhone, in Safari'],
  'android-web': ['Android, website', 'Android, website'],
  web: ['Website', 'Website']
};

function CrewCheck() {
  const stats = useStore((s) => s.stats);
  const locs = useStore((s) => s.locations);
  const me = useStore((s) => s.me);
  useEffect(() => void publishStats(), []);
  const now = Date.now();
  const rows = stats
    .map((s) => ({ s, live: locs.find((l) => l.uid === s.uid) }))
    .sort((a, b) => Math.max(b.s.updatedAt, b.live?.t ?? 0) - Math.max(a.s.updatedAt, a.live?.t ?? 0));

  return (
    <>
      <div className="muted small" style={{ marginBottom: 10 }}>
        {t(
          `${rows.length} in the group. Everyone shows up once they’ve opened Mami. Device and version appear after they open the newest version.`,
          `${rows.length} in de groep. Iedereen verschijnt zodra die Mami heeft geopend. Apparaat en versie verschijnen als ze de nieuwste versie openen.`
        )}
      </div>
      {rows.map(({ s, live }) => {
        const seen = Math.max(s.updatedAt, live?.t ?? 0);
        const issues: string[] = [];
        if (s.dev === 'iphone-safari') issues.push(t('not on the home screen yet', 'nog niet op het beginscherm'));
        if (s.dev === 'android-web') issues.push(t('could install the Android app', 'kan de Android-app nog installeren'));
        if (!live) issues.push(t('location not seen yet', 'locatie nog niet gezien'));
        return (
          <div className="card tight crew-check" key={s.uid} data-testid="crew-row">
            <div className="row">
              <Avatar name={s.name} color={s.color} uid={s.uid} photo={s.photo} />
              <div className="grow">
                <div className="title">
                  {s.name}
                  {s.uid === me?.uid ? t(' (you)', ' (jij)') : ''}
                </div>
                <div className="sub">
                  {s.dev ? t(...DEVICE[s.dev as Device] ?? [s.dev, s.dev]) : t('device unknown', 'apparaat onbekend')}
                  {s.ver ? ` · build ${s.ver}` : ''} · {t('seen', 'gezien')} {ago(now - seen)} {t('ago', 'geleden')}
                </div>
                <div className="sub">
                  {live ? `📍 ${t('location', 'locatie')} ${ago(now - live.t)} ${t('ago', 'geleden')}` : ''}
                  {issues.length ? `${live ? ' · ' : ''}⚠️ ${issues.join(', ')}` : ''}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
}

// ---------- more: fake ski day, notifications ----------

function More({ onBack }: { onBack: () => void }) {
  const days = useStore((s) => s.days);
  const tracking = useStore((s) => s.tracking && !s.standby); // waiting for a lift steps aside
  const standby = useStore((s) => s.standby);
  const notifOn = useStore((s) => s.settings.notifications);
  const backend = useStore((s) => s.backend)!;
  const [busy, setBusy] = useState(false);
  const [perm, setPerm] = useState(() => ('Notification' in window ? Notification.permission : 'unsupported'));
  const [result, setResult] = useState<string | null>(null);
  const dev = thisDevice();
  const sim = Object.values(days).some((d) => d.simulated);

  const allow = async () => {
    const ok = await backend.enablePush();
    if (ok) store.set((s) => ({ settings: { ...s.settings, notifications: true } }));
    setPerm('Notification' in window ? Notification.permission : ok ? 'granted' : 'denied');
    if (!ok) toast('bell', t('Notifications blocked', 'Meldingen geblokkeerd'), t('Allow them in your phone’s settings.', 'Sta ze toe in de instellingen van je telefoon.'));
  };
  const send = async (delay: number) => {
    setResult(delay ? t(`Sending in ${delay / 1000} s: go to your home screen now…`, `Wordt over ${delay / 1000} s gestuurd: ga nu naar je beginscherm…`) : null);
    await new Promise((r) => setTimeout(r, delay));
    const how = await showNotification({ id: `test-${Date.now()}`, title: t('Mami test', 'Mami-test'), body: t('Notifications work 🎉', 'Meldingen werken 🎉') });
    setResult(
      how === 'blocked'
        ? t('Blocked: allow notifications first.', 'Geblokkeerd: sta meldingen eerst toe.')
        : how === 'none'
          ? t('This browser can’t show notifications.', 'Deze browser kan geen meldingen tonen.')
          : t('Sent. Did you see it? If not: check Focus / Do Not Disturb and the notification settings for Mami.', 'Verstuurd. Zag je hem? Zo niet: kijk naar Focus / Niet storen en de meldingsinstellingen van Mami.')
    );
  };

  return (
    <>
      <div className="card">
        <div className="title" style={{ fontWeight: 700 }}>⛷️ {t('Fake ski day', 'Nep-skidag')}</div>
        <div className="muted small" style={{ marginTop: 4 }}>
          {t(
            'A skier on Zettersfeld in real time: watch the speed, lifts and stats, and the crew sees your dot on the mountain map. It stays on this phone: it doesn’t count for the rankings.',
            'Een skiër op de Zettersfeld in het echt: zie snelheid, liften en statistieken, en de crew ziet je stip op de bergkaart. Het blijft op deze telefoon: het telt niet mee voor de ranglijsten.'
          )}
        </div>
        <button
          className="btn primary block mt"
          disabled={tracking}
          onClick={async () => {
            if (standby) await stopTracking(); // at home there's no lift to wait for
            await startTracking({ demo: true });
            store.set({ goTab: 'map' });
            onBack();
          }}
        >
          {tracking ? t('A recording is running', 'Er loopt al een opname') : t('Start a demo ride', 'Start een demorit')}
        </button>
        <button
          className="btn quiet block mt"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await simulateDay();
            setBusy(false);
            toast('check', t('A simulated day is in My trip', 'Er staat een gesimuleerde dag bij Mijn trip'));
          }}
        >
          {busy ? t('Generating…', 'Bezig…') : t('Simulate a whole day (for the day screens)', 'Simuleer een hele dag (voor de dagschermen)')}
        </button>
        {sim && (
          <button className="btn sm ghost block mt" onClick={() => void clearSimulated()}>
            {t('Remove simulated days', 'Gesimuleerde dagen verwijderen')}
          </button>
        )}
      </div>

      <div className="card">
        <div className="title" style={{ fontWeight: 700 }}>🔔 {t('Notification test', 'Meldingstest')}</div>
        <div className="muted small" style={{ marginTop: 4 }}>
          {dev === 'iphone-safari'
            ? t('On an iPhone notifications only work once Mami is on your home screen: add it first, then open it from there.', 'Op een iPhone werken meldingen pas als Mami op je beginscherm staat: zet hem daar eerst op en open hem vandaar.')
            : t('Meetups, SOS and lift news arrive as notifications. Check here that they get through.', 'Afspraken, SOS en liftnieuws komen als melding. Check hier dat ze aankomen.')}
        </div>
        <div className="small" style={{ marginTop: 8 }}>
          {t('Status', 'Status')}: <b>{perm === 'granted' || (perm === 'unsupported' && notifOn) ? t('allowed', 'toegestaan') : perm === 'denied' ? t('blocked', 'geblokkeerd') : perm === 'unsupported' ? t('not asked yet', 'nog niet gevraagd') : t('not asked yet', 'nog niet gevraagd')}</b>
        </div>
        {perm !== 'granted' && !(perm === 'unsupported' && notifOn) ? (
          <button className="btn primary block mt" onClick={() => void allow()}>
            {t('Allow notifications', 'Sta meldingen toe')}
          </button>
        ) : (
          <div className="grid2" style={{ marginTop: 10 }}>
            <button className="btn block" onClick={() => void send(0)}>
              {t('Send now', 'Stuur nu')}
            </button>
            <button className="btn quiet block" onClick={() => void send(10_000)}>
              {t('In 10 s', 'Over 10 s')}
            </button>
          </div>
        )}
        {result && <div className="small" style={{ marginTop: 8 }}>{result}</div>}
        <div className="muted small" style={{ marginTop: 8 }}>
          {t(
            'The website can only notify while Mami is open or just in the background; with Mami fully closed only the apps can.',
            'De website kan alleen melden als Mami open is of net op de achtergrond; met Mami helemaal dicht kunnen alleen de apps dat.'
          )}
        </div>
      </div>
    </>
  );
}
