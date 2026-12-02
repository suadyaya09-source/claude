// Automated playtest of the 3.0 core loop (Chromium with phone profiles —
// automated agents, NOT human players, NOT physical iPhones). Measures what can
// be measured objectively: time to the first meaningful decision, taps needed
// for common actions, how much there is to read, and whether the same
// situations repeat. Usage: node tests/e2e/playtest.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const BASE = process.argv[2] ?? 'http://127.0.0.1:8799';
const OUT = process.argv[3] ?? 'tests/out/playtest';
mkdirSync(OUT, { recursive: true });
const report = { base: BASE, at: new Date().toISOString(), note: 'Automated browser agents with emulated phones; not human players and not physical iPhones.', metrics: {}, flows: [], errors: [] };
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)/.test(BASE);
const proxy = !LOCAL && process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined;
const b = await chromium.launch(proxy ? { proxy } : {});
const ctx = await b.newContext({ ...devices['iPhone 13'], locale: 'ar-SA' });
const p = await ctx.newPage();
p.on('pageerror', (e) => report.errors.push(e.message));
let taps = 0;
const tap = async (sel) => { await p.click(sel); taps++; };
const words = (s) => (s ?? '').trim().split(/\s+/).filter(Boolean).length;
const TAB = { dashboard: 'story', story: 'story', palace: 'palace', city: 'realm', projects: 'realm', mysteries: 'diwan', audience: 'diwan' };
async function nav(id) {
  await tap(`.tabbtn[data-nav=${TAB[id]}]`);
  const sub = await p.$(`.subtabs [data-screen=${id}]`);
  if (sub && (await sub.isVisible())) await tap(`.subtabs [data-screen=${id}]`);
  await p.waitForTimeout(250);
}
async function settle() {
  for (let i = 0; i < 12; i++) {
    if (await p.$('.cin')) { await p.click('.cin'); await p.waitForTimeout(500); continue; }
    const later = await p.$('.sheet button:has-text("لاحقًا")');
    if (later) { await later.click(); await p.waitForTimeout(200); continue; }
    break;
  }
}

// ---- 1. a first-time player: new campaign, solo with the computer as the other crown
await p.goto(BASE);
await p.click('text=حملة جديدة');
await p.click('text=اللعب منفردًا');
await p.click('text=إنشاء الحملة');
await p.waitForSelector('text=ردهة الحملة');
await p.click('text=ابدأ الحملة');
await p.waitForSelector('.cin', { timeout: 30000 });
await p.waitForTimeout(1200);
const t0 = Date.now();
taps = 0;
// the coronation, then the short introduction (a first-time player reads every card)
await settle();
await p.waitForSelector('.intro-card', { timeout: 8000 }).catch(() => undefined);
while (await p.$('.intro-card')) {
  const next = await p.$('.intro-card .btn.primary');
  if (!next) break;
  await next.click();
  taps++;
  await p.waitForTimeout(150);
}
await settle();
await p.waitForSelector('.briefing .brief-summary', { timeout: 15000 });
const briefText = await p.textContent('.briefing');
const summary = await p.textContent('.brief-summary');
// first meaningful decision: answer a pending scene if there is one, else give an order in one's own words
let firstDecision = 'none';
if (await p.$('.home-scenes .choice:not(.other)')) {
  await tap('.home-scenes .choice:not(.other)');
  firstDecision = 'answered a decision scene';
} else {
  await p.fill('#home-order', 'ارفع الخراج إلى ١٢٪');
  taps++;
  await tap('.order-field button[type=submit]');
  await p.waitForSelector('.sheet button:has-text("اعتماد المرسوم")', { timeout: 15000 });
  await tap('.sheet button:has-text("اعتماد المرسوم")');
  firstDecision = 'gave a royal order in own words';
}
report.metrics.firstDecisionSeconds = Math.round((Date.now() - t0) / 100) / 10;
report.metrics.firstDecisionTaps = taps;
report.metrics.firstDecisionHow = firstDecision;
report.metrics.briefingSummaryWords = words(summary);
report.metrics.briefingTotalWords = words(briefText);
await p.screenshot({ path: `${OUT}/01-first-decision.png` });
await p.keyboard.press('Escape').catch(() => undefined);

// ---- 2. common actions, counted in taps
const flow = async (name, fn) => {
  taps = 0;
  const s = Date.now();
  let ok = true;
  let note = '';
  try { note = (await fn()) ?? ''; } catch (e) { ok = false; note = e.message.split('\n')[0]; }
  report.flows.push({ name, ok, taps, seconds: Math.round((Date.now() - s) / 100) / 10, note });
  await p.keyboard.press('Escape').catch(() => undefined);
  await settle();
};
await flow('end the month', async () => {
  const d0 = await p.textContent('.topbar .date');
  await tap('.end-btn');
  await p.waitForFunction((d) => document.querySelector('.topbar .date')?.textContent !== d, d0, { timeout: 30000 });
});
await flow('summon a minister by name of office', async () => {
  await nav('dashboard');
  await p.fill('#home-order', 'نادوا وزير الحرب، عندي خطة جديدة');
  taps++;
  await tap('.order-field button[type=submit]');
  await p.waitForSelector('.sheet button:has-text("ادخل إلى مجلس")', { timeout: 15000 });
  await tap('.sheet button:has-text("ادخل إلى مجلس")');
  await p.waitForSelector('.audience-hall .hall-seat.on', { timeout: 5000 });
  return await p.textContent('.audience-hall .hall-seat.on .seat-name');
});
await flow('design a royal creation in plain words and seal it', async () => {
  await nav('dashboard');
  await p.fill('#home-order', 'أبي أؤسس جامعة وأخلي التعليم مجاني للفقراء');
  taps++;
  await tap('.order-field button[type=submit]');
  await p.waitForSelector('.sheet .project-card', { timeout: 15000 });
  await tap('.sheet .project-card button:has-text("اعتماد وختم المرسوم")');
});
await flow('open the city and see real buildings', async () => {
  await nav('city');
  await p.waitForSelector('.city-svg', { timeout: 8000 });
});
await flow('open the shared palace', async () => {
  await nav('palace');
  await p.waitForSelector('.palace-hero', { timeout: 5000 });
});
await flow('set a standing policy (pay soldiers automatically)', async () => {
  await tap('.topbar [aria-label="الإعدادات"]');
  await p.waitForSelector('input[type=number]', { timeout: 10000 });
  const inputs = await p.$$('input[type=number]');
  await inputs[1].fill('300');
  taps++;
  await tap('button:has-text("اعتماد السياسات")');
});
await p.screenshot({ path: `${OUT}/02-after-flows.png` });

// ---- 3. a few months of play: what repeats, what the briefing asks of the player
const seen = [];
for (let m = 0; m < 8; m++) {
  await nav('dashboard');
  const items = await p.$$eval('.brief-item', (els) => els.map((e) => e.textContent?.trim() ?? ''));
  const scenes = await p.$$eval('.home-scenes .scene-title', (els) => els.map((e) => e.textContent?.trim() ?? ''));
  seen.push({ month: await p.textContent('.topbar .date'), items: items.length, scenes });
  if (await p.$('.home-scenes .choice:not(.other)')) await p.click('.home-scenes .choice:not(.other)');
  const d0 = await p.textContent('.topbar .date');
  await p.click('.end-btn');
  await p.waitForFunction((d) => document.querySelector('.topbar .date')?.textContent !== d, d0, { timeout: 30000 }).catch(() => undefined);
  await p.waitForTimeout(600);
  await settle();
}
const titles = seen.flatMap((s) => s.scenes);
report.metrics.monthsObserved = seen.length;
report.metrics.decisionScenesSeen = titles.length;
report.metrics.distinctDecisionScenes = new Set(titles).size;
report.metrics.monthsWithoutAScene = seen.filter((s) => !s.scenes.length).length;
report.metrics.avgBriefingItems = Math.round((seen.reduce((a, s) => a + s.items, 0) / seen.length) * 10) / 10;
report.months = seen;
await b.close();
writeFileSync(`${OUT}/playtest.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ metrics: report.metrics, flows: report.flows, errors: report.errors.slice(0, 5) }, null, 2));
