// Browser test of the AI court with two phones. Works against a local server
// (with tests/e2e/mock-openai.mjs) or production (real OpenAI, real cost: a few
// cents at most, within the server's monthly limit).
// Usage: node tests/e2e/ai-e2e.mjs <baseUrl> <outDir>
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const BASE = process.argv[2] ?? 'http://127.0.0.1:8799';
const OUT = process.argv[3] ?? 'tests/out/ai-e2e';
mkdirSync(OUT, { recursive: true });
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)/.test(BASE);
const proxy = !LOCAL && process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined;
const T = LOCAL ? 20_000 : 120_000; // real model replies can take a while
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
};
const browser = await chromium.launch(proxy ? { proxy } : {});
const ctxS = await browser.newContext({ ...devices['iPhone 13'], locale: 'ar-SA' });
const ctxL = await browser.newContext({ ...devices['iPhone 14 Pro Max'], locale: 'ar-SA' });
const S = await ctxS.newPage();
const L = await ctxL.newPage();
const errors = [];
for (const [who, p] of [['saud', S], ['lina', L]]) {
  p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errors.push(`${who} console: ${m.text()}`));
}
const shot = (p, n) => p.screenshot({ path: `${OUT}/${n}.png` });
const status = async (p) => p.evaluate(async () => (await fetch('/api/ai/status', { cache: 'no-store' })).json());
const dismiss = async (p) => {
  while (await p.$('.cine')) {
    await p.click('.cine');
    await p.waitForTimeout(500);
  }
};
const more = async (p, label) => {
  await p.click('.bottomnav button:has-text("المزيد")');
  await p.click(`.sheet button:has-text("${label}")`);
  await p.waitForTimeout(300);
};
/** wait until the number of finished AI bubbles inside `scope` grows past n */
const waitBot = async (p, scope, n) =>
  p.waitForFunction(([sc, k]) => {
    const root = document.querySelector(sc) ?? document;
    const done = [...root.querySelectorAll('.ai-bot')].filter((b) => !b.querySelector('.spinner'));
    return done.length > k;
  }, [scope, n], { timeout: T }).then(() => true).catch(() => false);
const botCount = (p, scope) => p.evaluate((sc) => [...(document.querySelector(sc) ?? document).querySelectorAll('.ai-bot')].filter((b) => !b.querySelector('.spinner')).length, scope);
const lastBotText = (p, scope) => p.evaluate((sc) => { const b = [...(document.querySelector(sc) ?? document).querySelectorAll('.ai-bot')].pop(); return b ? b.innerText : ''; }, scope);

// --- campaign for two phones
await S.goto(BASE, { timeout: 120_000 });
const s0 = await status(S);
check('AI status endpoint answers', !!s0.model, `model ${s0.model}, available ${s0.available}, limit $${s0.limitUsd}, spent $${s0.usage.costUsd}`);
await S.click('text=حملة جديدة');
await S.click('text=إنشاء الحملة');
await S.waitForSelector('text=ردهة الحملة', { timeout: 90_000 });
const link = await S.inputValue('input[readonly]');
await L.goto(link.replace(/^https?:\/\/[^/]+/, BASE));
await L.click('button:has-text("الانضمام")');
await L.waitForSelector('text=ردهة الحملة', { timeout: 60_000 });
await L.click('text=جاهز للتتويج');
await S.click('text=جاهز للتتويج');
await S.waitForSelector('.topbar', { timeout: 60_000 });
await L.waitForSelector('.topbar', { timeout: 60_000 });
await dismiss(S);
await dismiss(L);
const date0 = await S.textContent('.topbar .date');
const ordersBtn0 = await S.textContent('.endturn .btn.small').catch(() => '');

// --- 1. the royal decree question from the request
await S.click('.fab');
await S.fill('.sheet textarea', 'معرفة أوضاع العالم وإعطائي تقارير لأحداث المملكة');
await S.click('.sheet button:has-text("عرض على الديوان")');
const answered = await S.waitForSelector('.sheet .ai-text', { timeout: T }).then(() => true).catch(() => false);
const answer = answered ? await S.textContent('.sheet .ai-text') : '';
const via = answered ? await S.textContent('.sheet .h3 .tag').catch(() => '') : '';
check('decree «معرفة أوضاع العالم…» gets a detailed answer', answered && answer.length > 200, `${answer.length} chars, via: ${via}`);
check('the answer cites the realm’s real figures', /الخزينة|خزينة|دينار/.test(answer) && /عالم|ممالك|ممالك|مملكة/.test(answer));
writeFileSync(`${OUT}/decree-answer.txt`, answer);
await shot(S, 'ai-01-decree-report');
// follow-up in the same conversation
if (s0.available) {
  const n1 = await botCount(S, '.sheet');
  await S.fill('.sheet .ai-chat textarea', 'وش أخطر شي يهددنا الحين؟ باختصار');
  await S.click('.sheet .ai-chat button:has-text("إرسال")');
  check('follow-up question answered', await waitBot(S, '.sheet', n1), (await lastBotText(S, '.sheet')).slice(0, 120).replace(/\n/g, ' '));
  await shot(S, 'ai-02-followup');
} else {
  console.log('SKIP follow-up conversation — the AI is not available on this server (the follow-up box is hidden by design)');
}
await S.click('.sheet button[aria-label="إغلاق"]');
check('questions did not use the month or queue orders', (await S.textContent('.topbar .date')) === date0 && (await S.textContent('.endturn .btn.small').catch(() => '')) === ordersBtn0, `${date0}`);

// --- 2. a private conversation with a minister
await more(S, 'المجلس');
await S.click('button:has-text("حادِثه")');
await S.click('.sheet button:has-text("تحدّث")');
await S.click('.sheet button:has-text("ما رأيك في أحوال المملكة؟")');
check('a minister answers in character', await waitBot(S, '.sheet', 0), (await lastBotText(S, '.sheet')).slice(0, 120).replace(/\n/g, ' '));
await shot(S, 'ai-03-minister');
await S.click('.sheet button[aria-label="إغلاق"]');

// --- 3. emergency council
await S.fill('textarea[placeholder^="موضوع الاجتماع"]', 'هل نرفع الضرائب لتقوية الجيش؟');
await S.click('button:has-text("اعقد المجلس")');
const council = await S.waitForSelector('.panel:has-text("اجتماع طارئ للمجلس") .ai-bot .ai-text', { timeout: T }).then(() => true).catch(() => false);
check('emergency council holds a meeting', council, (await S.textContent('.panel:has-text("اجتماع طارئ للمجلس") .ai-bot').catch(() => '')).slice(0, 160).replace(/\n/g, ' '));
await shot(S, 'ai-04-council');

// --- 4. a foreign monarch
await more(S, 'الدبلوماسية');
const items = await S.$$('.item.click');
let talked = false;
for (const it of items.slice(0, 8)) {
  await it.click();
  await S.waitForTimeout(300);
  const btn = await S.$('.sheet button:has-text("مخاطبة")');
  if (btn) {
    await btn.click();
    await S.click('.sheet button:has-text("ما موقفكم من مملكتنا؟")');
    talked = await waitBot(S, '.sheet', 0);
    break;
  }
  await S.click('.sheet button[aria-label="إغلاق"]');
}
check('a foreign monarch replies through the envoy', talked, (await lastBotText(S, '.sheet')).slice(0, 120).replace(/\n/g, ' '));
await shot(S, 'ai-05-monarch');
if (await S.$('.sheet')) await S.click('.sheet button[aria-label="إغلاق"]');

// --- 5. shared meeting: Lina asks, both see the answer
await L.click('.bottomnav button:has-text("المراسلات")');
await L.click('button:has-text("المجلس المشترك")');
await S.click('.bottomnav button:has-text("المراسلات")');
await S.click('button:has-text("المجلس المشترك")');
await S.waitForTimeout(500);
const sb0 = await botCount(S, '.main .ai-chat');
await L.click('button:has-text("ما أخطر ما يهدد التاجين معًا؟")');
const lSaw = await waitBot(L, '.main .ai-chat', 0);
const sSaw = await waitBot(S, '.main .ai-chat', sb0);
check('shared meeting: Lina’s question is answered for both crowns', lSaw && sSaw);
await shot(S, 'ai-06-summit-saud');

// --- 6. historian
await more(S, 'الحوليات');
await S.click('button:has-text("اكتب فصل هذه الفترة")');
const hist = await S.waitForSelector('.panel:has-text("رواية المؤرخ") .ai-bot .ai-text', { timeout: T }).then(() => true).catch(() => false);
check('the historian writes a chapter', hist, (await S.textContent('.panel:has-text("رواية المؤرخ") .ai-bot').catch(() => '')).slice(0, 120).replace(/\n/g, ' '));

// --- 7. AI settings page
await more(S, 'الإعدادات');
await S.waitForSelector('text=OpenAI — Responses API', { timeout: 20_000 });
const panel = await S.textContent('.panel:has-text("OpenAI — Responses API")');
check('AI settings page shows model, status, usage and limit', panel.includes(s0.model) && panel.includes('الحد الشهري') && panel.includes('الرموز'), `${s0.model}${panel.includes('متصل') ? ', متصل' : ''}`);
await shot(S, 'ai-07-settings');

const s1 = await status(S);
const used = { requests: s1.usage.requests - s0.usage.requests, costUsd: +(s1.usage.costUsd - s0.usage.costUsd).toFixed(6), refused: s1.usage.refused - s0.usage.refused, errors: s1.usage.errors - s0.usage.errors };
check('spending stayed within the monthly limit', s1.usage.costUsd <= s1.limitUsd, `this run: ${used.requests} requests, $${used.costUsd}; month: $${s1.usage.costUsd} of $${s1.limitUsd}`);
check('no page errors', errors.length === 0, errors.slice(0, 4).join(' | '));
writeFileSync(`${OUT}/results.json`, JSON.stringify({ base: BASE, at: new Date().toISOString(), aiAvailable: s1.available, model: s1.model, used, monthCostUsd: s1.usage.costUsd, limitUsd: s1.limitUsd, results, errors }, null, 2));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
