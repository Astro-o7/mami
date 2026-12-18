// Pocket mode (web app) end to end, in a phone-sized browser with a moving GPS:
//   node scripts/pocket-test.mjs <url> [chromium|webkit]
// 1. turning it on: black screen, the screen asked to stay on, the ski day recording
// 2. the GPS keeps being recorded while the screen is black (distance after unlocking)
// 3. a short tap does nothing, holding a finger on it unlocks
// 4. coming back after the page was hidden asks again to keep the screen on
// 5. without the Screen Wake Lock (older iPhones) the silent video takes over
import { readFileSync } from 'node:fs';

const url = process.argv[2] ?? 'http://localhost:4173/';
const engine = process.argv[3] ?? 'chromium';
const pw = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const corners = readFileSync(new URL('../ios/selftest/route.txt', import.meta.url), 'utf8').trim().split(' ').map((p) => p.split(',').map(Number));
// a position every second at 12 m/s (43 km/h) along the piste: realistic, so nothing is dropped as a GPS spike
const route = [];
for (let k = 1; k < corners.length; k++) {
  const [a, b] = [corners[k - 1], corners[k]];
  const metres = Math.hypot((b[0] - a[0]) * 111_320, (b[1] - a[1]) * 111_320 * Math.cos((a[0] * Math.PI) / 180));
  for (let i = 0; i < metres / 12; i++) route.push([a[0] + ((b[0] - a[0]) * i * 12) / metres, a[1] + ((b[1] - a[1]) * i * 12) / metres]);
}

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✓' : '✗'} ${name}${detail != null ? `  ${JSON.stringify(detail)}` : ''}`);
};

async function run(withWakeLock) {
  const browser = await pw[engine].launch();
  const ctx = await browser.newContext({
    ...(pw.devices['iPhone 13'] ?? {}),
    ...(engine === 'chromium' ? { isMobile: false, hasTouch: true } : {}),
    locale: 'nl-NL',
    geolocation: { latitude: route[0][0], longitude: route[0][1], accuracy: 5 },
    permissions: ['geolocation']
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(({ withLock, route }) => {
    // the GPS: a skier at 12 m/s down the piste, a fix a second, the same in every browser (the
    // browsers' own emulated GPS doesn't move in all of them)
    let i = 0;
    const fix = () => ({ timestamp: Date.now(), coords: { latitude: route[i][0], longitude: route[i][1], accuracy: 5, altitude: null, altitudeAccuracy: null, heading: null, speed: null } });
    const watchers = new Map();
    let next = 1;
    setInterval(() => {
      i = (i + 1) % route.length;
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
    if (withLock) {
      // a Screen Wake Lock that counts the asks (headless browsers have none of their own)
      Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => (window.__locks++, { release: async () => {} }) } });
    } else {
      Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: undefined });
    }
  }, { withLock: withWakeLock, route });
  await page.goto(url);
  await page.fill('input[autocomplete=name]', 'Zak Test');
  await page.fill('input[type=email]', `zak${Date.now()}@test.mami`);
  await page.fill('input[type=password]', 'secret123');
  await page.fill('input[autocomplete=bday-year]', '2008');
  await page.click('button.btn.primary');
  // the welcome tour and the "ready for your pocket" sheet come one after the other, at their own pace
  for (let k = 0; k < 20; k++) {
    const b = page.locator('.tour button:has-text("Overslaan"), .modal-bg button:has-text("Later")').first();
    if (await b.isVisible().catch(() => false)) await b.click().catch(() => {});
    else if (k > 6) break;
    await page.waitForTimeout(500);
  }

  await page.click('button:has-text("Zakmodus")');
  await page.waitForTimeout(1000);
  const pocket = page.locator('[data-testid=pocket]');
  check(`${withWakeLock ? '' : '(no wake lock) '}black screen on`, await pocket.isVisible());
  if (withWakeLock) check('asked to keep the screen on', (await page.evaluate(() => window.__locks)) >= 1, { asks: await page.evaluate(() => window.__locks) });
  else {
    const video = await page.evaluate(() => {
      const v = document.querySelector('video[data-keepawake]');
      return v ? { playing: !v.paused, muted: v.muted, inline: v.playsInline, file: v.currentSrc.split('/').pop() } : null;
    });
    check('without a wake lock: the silent video keeps the screen on', !!video && video.playing && video.muted && video.inline, video);
  }
  const bg = await pocket.evaluate((el) => getComputedStyle(el).backgroundColor);
  check('the screen is black', bg === 'rgb(0, 0, 0)', bg);

  // a minute and a half in the pocket
  await page.waitForTimeout(90_000);
  const info = await page.locator('.pocket-info').innerText();
  check('says it is sharing, with a recent position', /deelt je locatie/i.test(info) && /geleden/.test(info), info.replace(/\n/g, ' | '));

  // a bump in the pocket: a short tap does nothing
  await pocket.click({ position: { x: 100, y: 300 } });
  await page.waitForTimeout(500);
  check('a short tap does nothing', await pocket.isVisible());

  if (withWakeLock) {
    // the phone briefly showed something else: back, the lock is asked again
    const before = await page.evaluate(() => window.__locks);
    await page.evaluate(() => {
      for (const state of ['hidden', 'visible']) {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
        document.dispatchEvent(new Event('visibilitychange'));
      }
    });
    await page.waitForTimeout(500);
    const after = await page.evaluate(() => window.__locks);
    check('coming back asks again to keep the screen on', after > before, { before, after });
  }

  // hold a finger on it to unlock
  const box = await pocket.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1900);
  await page.mouse.up();
  await page.waitForTimeout(4000); // the next fix brings the day's analysis up to date
  check('holding a finger on it unlocks', !(await pocket.isVisible().catch(() => false)));

  // (the distance is a rolling counter: its text holds every digit, so read the plain numbers;
  // a slow runner can take a few more fixes to bring the day's analysis up to date)
  let screen = '', top = 0, vert = 0;
  for (let k = 0; k < 15; k++) {
    screen = await page.locator('.screen').first().innerText();
    top = Number(screen.match(/top vandaag (\d+) km\/u/)?.[1] ?? 0);
    vert = Number(screen.match(/Hoogtemeters\s*([\d.]+)\s*m/)?.[1]?.replace('.', '') ?? 0);
    if (top > 0 && vert > 0) break;
    await page.waitForTimeout(1000);
  }
  check('recorded the run while the screen was black', /Opnemen/.test(screen) && top >= 35 && top <= 60 && vert > 50, { recording: /Opnemen/.test(screen), topKmh: top, verticalM: vert });
  check('no errors on the page', errors.length === 0, errors.slice(0, 3));

  await browser.close();
}

// how this browser keeps a screen on by itself (information, not a check: headless has no screen)
{
  const b = await pw[engine].launch();
  const pg = await b.newPage();
  await pg.goto(url);
  console.log(`(${engine} ${b.version()}: Screen Wake Lock ${await pg.evaluate(() => ('wakeLock' in navigator ? 'present' : 'missing'))})`);
  await b.close();
}

await run(true);
await run(false);
const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `POCKET TEST FAILED (${failed.length})` : 'POCKET TEST PASSED');
process.exit(failed.length ? 1 : 0);
