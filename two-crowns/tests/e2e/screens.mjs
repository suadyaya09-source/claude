// Captures presentation screenshots (2x) from a fresh solo campaign.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = process.argv[2] ?? 'http://127.0.0.1:8799';
const OUT = process.argv[3] ?? 'tests/out/screens';
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ar-SA' });
const p = await ctx.newPage();
await p.goto(BASE);
await p.click('text=حملة جديدة');
await p.click('text=اللعب منفردًا');
await p.click('text=إنشاء الحملة');
await p.waitForSelector('text=ردهة الحملة');
await p.click('text=ابدأ الحملة');
await p.waitForSelector('.cine', { timeout: 20000 });
await p.waitForTimeout(2600);
await p.screenshot({ path: `${OUT}/coronation.png` });
while (await p.$('.cine')) { await p.click('.cine'); await p.waitForTimeout(700); }
// play a few months so the world has history
for (let i = 0; i < 4; i++) {
  await p.click('.endturn .btn:first-child');
  await p.waitForTimeout(1800);
  while (await p.$('.cine')) { await p.click('.cine'); await p.waitForTimeout(700); }
}
await p.screenshot({ path: `${OUT}/throne.png` });
await p.click('.bottomnav button:has-text("الخريطة")');
await p.waitForTimeout(600);
await p.screenshot({ path: `${OUT}/map.png` });
await p.click('.bottomnav button:has-text("الأزمات")');
await p.waitForTimeout(400);
await p.screenshot({ path: `${OUT}/crises.png` });
for (const [label, name] of [['الحوليات', 'chronicle'], ['المجلس', 'council'], ['الخزينة', 'treasury'], ['المجتمع', 'society']]) {
  await p.click('.bottomnav button:has-text("المزيد")');
  await p.click(`.sheet button:has-text("${label}")`);
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${OUT}/${name}.png` });
}
const desk = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'ar-SA' });
const d = await desk.newPage();
await d.goto(BASE);
await d.waitForSelector('.game-title');
await d.waitForTimeout(800);
await d.screenshot({ path: `${OUT}/desktop-menu.png` });
await b.close();
console.log('screens written to', OUT);
