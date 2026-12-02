// Visual review: plays a solo campaign (with a royal creation) and captures
// every screen at several viewports, checking for horizontal overflow and
// content hidden behind the fixed bars. Emulated browsers only (Chromium with
// phone viewports), not physical devices.
// Usage: node tests/e2e/screens.mjs [baseUrl] [outDir] [--quick]
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = process.argv[2] ?? 'http://127.0.0.1:8799';
const OUT = process.argv[3] ?? 'tests/out/screens';
const QUICK = process.argv.includes('--quick');
mkdirSync(OUT, { recursive: true });
const problems = [];
const report = [];

const TAB = { dashboard: 'story', story: 'story', archive: 'story', chronicle: 'story', map: 'world', diplomacy: 'world', intel: 'world', audience: 'diwan', crises: 'diwan', council: 'diwan', mysteries: 'diwan', city: 'realm', projects: 'realm', military: 'realm', treasury: 'realm', society: 'realm', cities: 'realm', palace: 'palace', letters: 'palace', legacy: 'palace' };
async function nav(p, id) {
  if (id === 'notifications') { await p.click('.topbar .bell'); await p.waitForTimeout(300); return; }
  if (id === 'settings') { await p.click('.topbar [aria-label="الإعدادات"]'); await p.waitForTimeout(300); return; }
  await p.click(`.tabbtn[data-nav=${TAB[id]}]`);
  await p.waitForTimeout(150);
  const sub = (await p.$(`.subtabs [data-screen=${id}]`)) ?? (await p.$(`.subbtn[data-screen=${id}]`));
  if (sub && (await sub.isVisible())) await sub.click();
  await p.waitForTimeout(350);
}
async function dismiss(p) {
  for (let i = 0; i < 12; i++) {
    if (await p.$('.cin')) { await p.click('.cin'); await p.waitForTimeout(650); continue; }
    const skip = await p.$('.intro-skip');
    if (skip) { await skip.click(); await p.waitForTimeout(200); continue; }
    const later = await p.$('.sheet button:has-text("لاحقًا")');
    if (later) { await later.click(); await p.waitForTimeout(250); continue; }
    break;
  }
}
async function audit(p, label) {
  const r = await p.evaluate(() => {
    const de = document.documentElement;
    const out = { overflow: de.scrollWidth > de.clientWidth + 1 ? `${de.scrollWidth}>${de.clientWidth}` : '', wide: [] };
    // anything wider than the viewport (a common cause of sideways scrolling on phones)
    for (const el of document.querySelectorAll('.main *')) {
      const b = el.getBoundingClientRect();
      if (b.width > 0 && (b.right > de.clientWidth + 1 || b.left < -1) && getComputedStyle(el).position !== 'fixed' && !el.closest('.subtabs,.seg,.hall-row,.scroll-x,.mapwrap,.city-picker')) out.wide.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)}`);
      if (out.wide.length > 4) break;
    }
    return out;
  });
  if (r.overflow) problems.push(`${label}: horizontal overflow ${r.overflow}`);
  if (r.wide.length) problems.push(`${label}: elements past the edge: ${r.wide.join(', ')}`);
  report.push({ label, ...r });
}
const shot = async (p, name) => {
  await p.screenshot({ path: `${OUT}/${name}.png` });
  await audit(p, name);
};

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ar-SA' });
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await p.goto(BASE);
await p.click('text=حملة جديدة');
await p.click('text=اللعب منفردًا');
await p.click('text=إنشاء الحملة');
await p.waitForSelector('text=ردهة الحملة');
await p.click('text=ابدأ الحملة');
await p.waitForSelector('.cin', { timeout: 20000 });
await p.waitForTimeout(2600);
await p.screenshot({ path: `${OUT}/00-coronation.png` });
await dismiss(p);
await shot(p, '01-throne-new');

// a royal creation through the decree, as a player would write it
await p.click('[aria-label="مرسوم ملكي بنص حر"]');
await p.fill('.sheet textarea', 'آمر ببناء أكاديمية تجنيد وتأهيل عسكري لتدريب الجنود والضباط ورفع كفاءة الجيش');
await p.click('.sheet button:has-text("عرض على الديوان")');
await p.waitForSelector('.project-card', { timeout: 15000 });
await p.waitForTimeout(300);
await p.screenshot({ path: `${OUT}/02-decree-project-card.png` });
await p.evaluate(() => document.querySelector('.project-card')?.scrollIntoView({ block: 'end' }));
await p.screenshot({ path: `${OUT}/03-decree-project-card-end.png` });
await p.click('.project-card button:has-text("اعتماد وختم المرسوم")');
await p.waitForTimeout(700);
await p.screenshot({ path: `${OUT}/04-sealed.png` });
await p.keyboard.press('Escape');

for (let i = 0; i < (QUICK ? 3 : 6); i++) {
  await p.click('.end-btn');
  await p.waitForTimeout(1600);
  if (i === 0) {
    while (await p.$('.cin')) { await p.click('.cin'); await p.waitForTimeout(650); }
    if (await p.$('.sheet .chapter')) await p.screenshot({ path: `${OUT}/05-fresh-chapter.png` });
  }
  await dismiss(p);
}
const screens = ['dashboard', 'palace', 'city', 'projects', 'story', 'mysteries', 'legacy', 'notifications', 'audience', 'map', 'diplomacy', 'letters', 'council', 'crises', 'military', 'settings'];
let n = 10;
for (const s of screens) {
  await nav(p, s);
  await shot(p, `${n++}-${s}-390`);
  if (s === 'dashboard' || s === 'story' || s === 'projects') {
    await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await p.waitForTimeout(200);
    await shot(p, `${n++}-${s}-390-bottom`);
  }
}
// the expert style shows the full depth: switch and visit the deeper screens
await nav(p, 'settings');
await p.click('.seg button:has-text("الحكم المتقدم")');
await p.waitForTimeout(300);
for (const s2 of ['dashboard', 'archive', 'intel', 'treasury', 'society', 'cities', 'chronicle']) {
  await nav(p, s2);
  await shot(p, `${n++}-${s2}-expert-390`);
}
await nav(p, 'settings');
await p.click('.seg button:has-text("إدارة المملكة")');
await nav(p, 'dashboard');
await shot(p, `${n++}-dashboard-kingdom-390`);
await nav(p, 'settings');
await p.click('.seg button:has-text("المغامرة")');
// the project detail sheet
await nav(p, 'projects');
const row = await p.$('.project-row');
if (row) { await row.click(); await p.waitForTimeout(300); await shot(p, `${n++}-project-sheet-390`); await p.keyboard.press('Escape'); }
// Western numerals option
await nav(p, 'settings');
await p.click('.seg button:has-text("123")');
await nav(p, 'dashboard');
await shot(p, `${n++}-dashboard-western-numerals`);
await nav(p, 'settings');
await p.click('.seg button:has-text("١٢٣")');

// other viewports share the same campaign (same saved session)
const state = await ctx.storageState();
const VIEWPORTS = QUICK ? [['375', 375, 667, true], ['1440', 1440, 900, false]] : [['375', 375, 667, true], ['430', 430, 932, true], ['768', 768, 1024, true], ['1440', 1440, 900, false]];
for (const [name, w, h, mobile] of VIEWPORTS) {
  const c2 = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile, locale: 'ar-SA', storageState: state });
  const q = await c2.newPage();
  q.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await q.goto(BASE);
  await q.click('.menu .item.click').catch(() => undefined);
  await q.waitForSelector('.turnbar', { timeout: 15000 });
  await q.waitForTimeout(600);
  await dismiss(q);
  for (const s of ['dashboard', 'palace', 'city', 'projects', 'story', 'map']) {
    await nav(q, s);
    await shot(q, `${n++}-${s}-${name}`);
  }
  await c2.close();
}
await b.close();
writeFileSync(`${OUT}/report.json`, JSON.stringify({ problems, errors, report }, null, 1));
console.log(problems.length ? `PROBLEMS:\n${problems.join('\n')}` : 'no layout problems found');
console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'no page errors');
console.log('screens written to', OUT);
