// Sleep/wake test for free hosting: the web server sleeps after ~15 idle
// minutes and the serverless database suspends after ~5. Two phones set up a
// campaign, close the app, and come back later — as Saud and Lina would the
// next day — to check that the campaign is still there and playable.
//
// Usage:
//   node tests/e2e/cold-start.mjs setup  <baseUrl> <stateDir>
//   (leave the server untouched for 16+ minutes)
//   node tests/e2e/cold-start.mjs verify <baseUrl> <stateDir>
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const [phase, BASE, DIR] = process.argv.slice(2);
if (!['setup', 'verify'].includes(phase) || !BASE || !DIR) {
  console.error('usage: cold-start.mjs setup|verify <baseUrl> <stateDir>');
  process.exit(2);
}
mkdirSync(DIR, { recursive: true });
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)/.test(BASE);
const proxy = !LOCAL && process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined;
const browser = await chromium.launch(proxy ? { proxy } : {});
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
};
const dismissCines = async (p) => {
  while (await p.$('.cine')) {
    await p.click('.cine');
    await p.waitForTimeout(600);
  }
};
const date = (p) => p.textContent('.topbar .date');
const MARK = 'رسالة قبل السكون';

if (phase === 'setup') {
  const ctxS = await browser.newContext({ ...devices['iPhone 13'], locale: 'ar-SA' });
  const ctxL = await browser.newContext({ ...devices['iPhone 14 Pro Max'], locale: 'ar-SA' });
  const S = await ctxS.newPage();
  const L = await ctxL.newPage();
  await S.goto(BASE);
  await S.click('text=حملة جديدة');
  await S.click('text=إنشاء الحملة');
  await S.waitForSelector('text=ردهة الحملة', { timeout: 90_000 });
  const link = await S.inputValue('input[readonly]');
  await L.goto(link);
  await L.click('button:has-text("الانضمام")');
  await L.waitForSelector('text=ردهة الحملة', { timeout: 60_000 });
  await L.click('text=جاهز للتتويج');
  await S.click('text=جاهز للتتويج');
  await S.waitForSelector('.topbar', { timeout: 60_000 });
  await L.waitForSelector('.topbar', { timeout: 60_000 });
  await dismissCines(S);
  await dismissCines(L);
  await S.click('.bottomnav button:has-text("المراسلات")');
  await S.fill('textarea', `${MARK}: نلتقي غدًا يا لينا.`);
  await S.click('button:has-text("إرسال")');
  await L.click('.bottomnav button:has-text("المراسلات")');
  check('letter delivered before sleep', !!(await L.waitForSelector(`text=${MARK}`, { timeout: 30_000 }).catch(() => null)));
  const d0 = await date(S);
  await S.click('.endturn .btn:first-child');
  await L.click('.endturn .btn:first-child');
  await S.waitForFunction((d) => document.querySelector('.topbar .date')?.textContent !== d, d0, { timeout: 60_000 });
  await dismissCines(S);
  await dismissCines(L);
  const d1 = await date(S);
  check('turn resolved before sleep', d1 !== d0, `${d0} → ${d1}`);
  const code = link.match(/\/join\/([A-Z0-9]{6})\//)[1];
  // "close the app": keep only what the phone keeps (cookies + localStorage)
  await ctxS.storageState({ path: `${DIR}/saud.json` });
  await ctxL.storageState({ path: `${DIR}/lina.json` });
  writeFileSync(`${DIR}/campaign.json`, JSON.stringify({ code, date: d1, at: new Date().toISOString() }));
  console.log(`campaign ${code} saved at ${d1}; now leave the server idle`);
} else {
  const saved = JSON.parse(readFileSync(`${DIR}/campaign.json`, 'utf8'));
  const idleMin = ((Date.now() - Date.parse(saved.at)) / 60_000).toFixed(1);
  const ctxS = await browser.newContext({ ...devices['iPhone 13'], locale: 'ar-SA', storageState: `${DIR}/saud.json` });
  const ctxL = await browser.newContext({ ...devices['iPhone 14 Pro Max'], locale: 'ar-SA', storageState: `${DIR}/lina.json` });
  const S = await ctxS.newPage();
  const L = await ctxL.newPage();
  // first request after the idle period wakes the sleeping server
  const t0 = Date.now();
  await S.goto(BASE, { timeout: 180_000 });
  await S.waitForSelector('.game-title', { timeout: 180_000 });
  const wakeS = ((Date.now() - t0) / 1000).toFixed(1);
  check('app opens after idle period', true, `idle ${idleMin} min, first page load ${wakeS}s`);
  await S.click('.item.click');
  await S.waitForSelector('.topbar', { timeout: 120_000 });
  await L.goto(BASE, { timeout: 120_000 });
  await L.click('.item.click');
  await L.waitForSelector('.topbar', { timeout: 120_000 });
  await dismissCines(S);
  await dismissCines(L);
  check('Saud resumed the saved campaign', (await date(S)) === saved.date, `${await date(S)} (saved ${saved.date})`);
  check('Lina resumed the saved campaign', (await date(L)) === saved.date, `${await date(L)}`);
  await L.click('.bottomnav button:has-text("المراسلات")');
  check('letter from before the sleep is still stored', !!(await L.waitForSelector(`text=${MARK}`, { timeout: 30_000 }).catch(() => null)));
  const d0 = await date(S);
  await S.click('.endturn .btn:first-child');
  await L.click('.endturn .btn:first-child');
  const ok = await S.waitForFunction((d) => document.querySelector('.topbar .date')?.textContent !== d, d0, { timeout: 60_000 }).then(() => true).catch(() => false);
  check('turn resolves after wake-up', ok, `${d0} → ${await date(S)}`);
  writeFileSync(`${DIR}/verify-results.json`, JSON.stringify({ base: BASE, idleMinutes: Number(idleMin), firstLoadSeconds: Number(wakeS), results }, null, 2));
}
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
