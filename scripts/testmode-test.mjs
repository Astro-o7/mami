// Test mode end to end, in a phone-sized browser with a moving GPS far from the mountain:
//   node scripts/testmode-test.mjs <url> [chromium|webkit]
// 1. the location test starts, follows a ride through Amersfoort and sends to the crew (demo
//    group) at the ski-day rhythm; the map shows you and the speed test shows the speed
// 2. pocket mode for the test: black screen, still sending, unlock with a long press
// 3. the battery test: start at 90 %, end at 80 % → a result card
// 4. the crew-check lists the (simulated) crew and this phone's device
// 5. a ski day started meanwhile stops the test; and nothing is recorded as a ski day by the test
const url = process.argv[2] ?? 'http://localhost:4173/';
const engine = process.argv[3] ?? 'chromium';
const pw = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');

// cycling north out of Amersfoort at 6 m/s (21.6 km/h)
const route = [];
for (let i = 0; i < 600; i++) route.push([52.1535 + i * 6 * 9e-6, 5.3725 + i * 6 * 2e-6]);

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✓' : '✗'} ${name}${detail != null ? `  ${JSON.stringify(detail)}` : ''}`);
};

const browser = await pw[engine].launch();
const ctx = await browser.newContext({
  ...(pw.devices['iPhone 13'] ?? {}),
  ...(engine === 'chromium' ? { isMobile: false, hasTouch: true } : {}),
  locale: 'nl-NL',
  permissions: ['geolocation']
});
// no street tiles in CI or here: an empty image keeps the map quiet
await ctx.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64') }));
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript(({ route }) => {
  let i = 0;
  const fix = () => ({ timestamp: Date.now(), coords: { latitude: route[i][0], longitude: route[i][1], accuracy: 6, altitude: null, altitudeAccuracy: null, heading: null, speed: 6 } });
  const watchers = new Map();
  let next = 1;
  setInterval(() => {
    i = Math.min(i + 1, route.length - 1);
    for (const cb of watchers.values()) cb(fix());
  }, 1000);
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition: (ok) => setTimeout(() => ok(fix()), 50),
      watchPosition: (ok) => {
        const id = next++;
        watchers.set(id, ok);
        setTimeout(() => ok(fix()), 50);
        return id;
      },
      clearWatch: (id) => watchers.delete(id)
    }
  });
  window.__locks = 0;
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => (window.__locks++, { release: async () => {} }) } });
}, { route });

await page.goto(url);
await page.fill('input[autocomplete=name]', 'Test Thuis');
await page.fill('input[type=email]', `thuis${Date.now()}@test.mami`);
await page.fill('input[type=password]', 'secret123');
await page.fill('input[autocomplete=bday-year]', '2008');
await page.click('button.btn.primary');
const dismiss = async () => {
  for (let k = 0; k < 20; k++) {
    const b = page.locator('.tour button:has-text("Overslaan"), .modal-bg button:has-text("Later")').first();
    if (await b.isVisible().catch(() => false)) await b.click().catch(() => {});
    else if (k > 6) break;
    await page.waitForTimeout(500);
  }
};
await dismiss();

// to test mode: Me › Settings › Test mode
await page.click('nav button:has-text("Ik")');
await page.click('button[aria-label=Instellingen]');
await page.click('[data-testid=open-test]');
await page.waitForTimeout(600);
check('test mode opens', await page.locator('h2:has-text("Testmodus")').isVisible());

// 1. location test
await page.click('[data-testid=loctest-start]');
await page.waitForTimeout(30_000);
// numbers roll digit by digit: their aria-label holds the value
const valueOf = async (v) => ((await v.locator('.roll').count()) ? await v.locator('.roll').first().getAttribute('aria-label') : (await v.innerText()).trim());
const stat = async (label) => valueOf(page.locator(`.stat:has(.label:text-is("${label}")) .value`).first());
const sentN = Number((await stat('Naar de crew gestuurd')).replace('×', ''));
check('sends at the ski-day rhythm (first fix, then every 20 s while moving)', sentN === 2, { sent: sentN });
check('the map shows the test track', (await page.locator('[data-testid=test-map] path.leaflet-interactive').count()) >= 2);
const last = await stat('Laatste GPS-positie');
check('fresh GPS', /^[0-3] s$/.test(last), { last });
const acc = await stat('Nauwkeurigheid');
check('accuracy shown', acc.includes('±6'), { acc });
await page.screenshot({ path: `testmode-${engine}-location.png` });

await page.click('button:has-text("Snelheidstest")');
await page.waitForTimeout(1500);
const speed = Number(await page.locator('.speed-big').innerText());
check('speed test: 22 km/h on a bike at 6 m/s', speed === 22, { speed });
const top = await stat('Topsnelheid (zoals Mami telt)');
check('top speed', top === '22', { top });
await page.screenshot({ path: `testmode-${engine}-speed.png` });
await page.click('button:has-text("Toon de kaart")');

// 2. pocket mode keeps sending
await page.click('[data-testid=loctest-pocket]');
await page.waitForTimeout(500);
const pocket = page.locator('[data-testid=pocket]');
check('pocket mode: black screen', await pocket.isVisible());
check('pocket mode: screen kept on', (await page.evaluate(() => window.__locks)) >= 1);
await page.waitForTimeout(22_000);
const box = await pocket.boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.down();
await page.waitForTimeout(1800);
await page.mouse.up();
await page.waitForTimeout(400);
check('long press unlocks', !(await pocket.isVisible()));
const sentAfter = Number((await stat('Naar de crew gestuurd')).replace('×', ''));
check('kept sending in the pocket', sentAfter > sentN, { before: sentN, after: sentAfter });

// 3. battery test
await page.click('.seg button:has-text("Batterij")');
await page.fill('[data-testid=battery-pct]', '90');
await page.click('[data-testid=battery-start]');
// an hour later (the clock is moved on in the saved test itself)
await page.evaluate(() => {
  const k = 'mami.batteryTests';
  const l = JSON.parse(localStorage.getItem(k));
  l[l.length - 1].start -= 3_600_000;
  localStorage.setItem(k, JSON.stringify(l));
});
await page.click('.seg button:has-text("Crew")');
await page.click('.seg button:has-text("Batterij")');
await page.fill('[data-testid=battery-pct]', '80');
await page.click('[data-testid=battery-end]');
const card = page.locator('[data-testid=battery-result]').first();
const perHour = await valueOf(card.locator('.stat:has(.label:text-is("Per uur")) .value'));
const day = await valueOf(card.locator('.stat:has-text("Skidag") .value'));
check('battery: 10 % in an hour → 70 % for a ski day', perHour === '10' && day === '70', { perHour, day });
await page.screenshot({ path: `testmode-${engine}-battery.png` });

// 4. crew-check
await page.click('.seg button:has-text("Crew")');
await page.waitForTimeout(1500);
const rows = await page.locator('[data-testid=crew-row]').count();
const mine = await page.locator('[data-testid=crew-row]:has-text("(jij)")').innerText();
check('crew-check lists the crew', rows >= 2, { rows });
check('this phone shows its device', /iPhone, in Safari|Website/.test(mine), { mine: mine.split('\n').slice(0, 2).join(' | ') });
await page.screenshot({ path: `testmode-${engine}-crew.png` });

// 5. back on the location tab: stopping takes the dot off; no ski day was recorded
await page.click('.seg button:has-text("Locatie")');
await page.click('[data-testid=loctest-stop]');
await page.waitForTimeout(500);
check('stop: the test is off', await page.locator('[data-testid=loctest-start]').isVisible());
// idb-keyval's default store holds the days
const recorded = await page.evaluate(
  () =>
    new Promise((res) => {
      const rq = indexedDB.open('keyval-store');
      rq.onsuccess = () => {
        const db = rq.result;
        if (!db.objectStoreNames.contains('keyval')) return res(0);
        const g = db.transaction('keyval').objectStore('keyval').get('days');
        g.onsuccess = () => res(Object.keys(g.result ?? {}).length);
        g.onerror = () => res(-1);
      };
      rq.onerror = () => res(-1);
    })
);
check('no ski day recorded by the test', recorded === 0, { recorded });
// auto mode goes back to waiting for the first lift (not recording): the Ski tab says so
await page.click('.page-head button[aria-label=Terug]');
await page.waitForTimeout(600);
await page.click('nav button:has-text("Ski")');
await page.waitForTimeout(500);
// (during ski hours auto mode waits for the first lift again; either way nothing records)
check('afterwards no ski day is being recorded', !(await page.locator('button:has-text("Skidag afsluiten")').isVisible()));
await page.click('nav button:has-text("Ik")');
await page.click('button[aria-label=Instellingen]');
await page.click('[data-testid=open-test]');
await page.waitForTimeout(600);

// the notification card is there (permissions can't be granted headless in every engine)
await page.click('.seg button:has-text("Meer")');
check('fake ski day and notification test present', (await page.locator('text=Nep-skidag').isVisible()) && (await page.locator('text=Meldingstest').isVisible()));
await page.screenshot({ path: `testmode-${engine}-more.png` });
// the demo ride starts even while auto mode waits for a lift, and lands on the mountain map
await page.click('button:has-text("Start een demorit")');
await page.waitForTimeout(4000);
check('demo ride: on the map tab, recording', (await page.locator('nav button.active:has-text("Kaart")').count()) === 1 && (await page.locator('nav .dot.rec').count()) === 1);

check('no page errors', errors.length === 0, errors.slice(0, 3));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed (${engine})`);
process.exit(failed.length ? 1 : 0);
