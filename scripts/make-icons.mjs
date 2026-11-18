// Renders public/logo.svg into the PNG icons PWAs and iOS need. Requires Playwright.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const svg = readFileSync(new URL('../public/logo.svg', import.meta.url), 'utf8');
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const page = await browser.newPage();
for (const [name, size, radius] of [['icon-192.png', 192, true], ['icon-512.png', 512, true], ['apple-touch-icon.png', 180, false]]) {
  // iOS rounds corners itself, so the apple icon is square
  const body = radius ? svg : svg.replace(/rx="116"/, 'rx="0"');
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:#0A1631">${body.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await page.screenshot({ path: new URL(`../public/${name}`, import.meta.url).pathname, omitBackground: false });
}
// the iOS app: a square 1024 px icon (iOS rounds it) and the launch screen, logo on the night blue
const ios = new URL('../ios/App/App/Assets.xcassets/', import.meta.url).pathname;
await page.setViewportSize({ width: 1024, height: 1024 });
await page.setContent(`<html><body style="margin:0;background:#0A1631">${svg.replace(/rx="116"/, 'rx="0"').replace('<svg ', '<svg width="1024" height="1024" ')}</body></html>`);
await page.screenshot({ path: `${ios}AppIcon.appiconset/AppIcon-512@2x.png` });
await page.setViewportSize({ width: 2732, height: 2732 });
await page.setContent(`<html><body style="margin:0;background:#0A1631;display:grid;place-items:center;height:2732px">${svg.replace('<svg ', '<svg width="560" height="560" ')}</body></html>`);
for (const f of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) await page.screenshot({ path: `${ios}Splash.imageset/${f}` });
await browser.close();
console.log('icons written');
