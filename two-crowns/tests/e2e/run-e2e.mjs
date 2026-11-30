// Browser end-to-end test: two phones (Saud & Lina) play one campaign together.
// Usage: node tests/e2e/run-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const BASE = process.argv[2] ?? 'http://127.0.0.1:8799';
const OUT = process.argv[3] ?? 'tests/out/e2e';
mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
};

const browser = await chromium.launch();
const phone = devices['iPhone 13'];
const ctxS = await browser.newContext({ ...phone, locale: 'ar-SA' });
const ctxL = await browser.newContext({ ...devices['Pixel 7'], locale: 'ar-SA' });
const S = await ctxS.newPage();
const L = await ctxL.newPage();
const errors = [];
for (const [who, p] of [['saud', S], ['lina', L]]) {
  p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errors.push(`${who} console: ${m.text()}`));
}

async function noOverflow(page, label) {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  check(`no horizontal scroll: ${label}`, o.sw <= o.cw + 1, `${o.sw} vs ${o.cw}`);
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` });

// --- main menu
await S.goto(BASE);
await S.waitForSelector('.game-title');
check('menu renders Arabic title', (await S.textContent('.game-title')).includes('تاجان'));
check('document is RTL', (await S.evaluate(() => document.documentElement.dir)) === 'rtl');
await shot(S, '01-menu');
await noOverflow(S, 'menu');

// --- Saud creates the campaign
await S.click('text=حملة جديدة');
await S.click('text=السيادة');
await shot(S, '02-create');
await S.click('text=إنشاء الحملة');
await S.waitForSelector('text=ردهة الحملة');
const link = await S.inputValue('input[readonly]');
check('invite link produced', /\/join\/[A-Z0-9]{6}\/[A-Z0-9]{6,}/.test(link), link);
await shot(S, '03-lobby');
await noOverflow(S, 'lobby');

// --- Lina joins through the link
await L.goto(link.replace(/^https?:\/\/[^/]+/, BASE));
await L.waitForSelector('text=الانضمام إلى حملة');
await L.click('button:has-text("الانضمام")');
await L.waitForSelector('text=ردهة الحملة');
check('Lina reached the lobby', true);

// customise and ready
await S.fill('input[value="مملكة السُّهى"]', 'مملكة النجم الثاقب');
await L.click('text=دولة التجارة');
await L.click('text=جاهز للتتويج');
await S.click('text=جاهز للتتويج');
await S.waitForSelector('.topbar', { timeout: 20000 });
await L.waitForSelector('.topbar', { timeout: 20000 });
check('campaign started for both', true);
// coronation cinematic
const cine = await S.$('.cine');
check('coronation cinematic shown', !!cine);
if (cine) {
  await shot(S, '04-coronation');
  await S.click('.cine');
  await S.waitForTimeout(700);
}
if (await L.$('.cine')) {
  await L.click('.cine');
  await L.waitForTimeout(700);
}
check('kingdom name applied', (await S.textContent('.topbar .name')).includes('النجم الثاقب'));
await shot(S, '05-dashboard');
await noOverflow(S, 'dashboard');

// --- visit every screen on the phone
const screens = [['الخريطة', 'map'], ['الأزمات', 'crises'], ['المراسلات', 'letters']];
for (const [label, id] of screens) {
  await S.click(`.bottomnav button:has-text("${label}")`);
  await S.waitForTimeout(400);
  await shot(S, `06-${id}`);
  await noOverflow(S, id);
}
const more = [['المجلس', 'council'], ['الخزينة', 'treasury'], ['الجيش', 'military'], ['الدبلوماسية', 'diplomacy'], ['الاستخبارات', 'intel'], ['المجتمع', 'society'], ['المدن والعمران', 'cities'], ['الحوليات', 'chronicle'], ['الإعدادات', 'settings']];
for (const [label, id] of more) {
  await S.click('.bottomnav button:has-text("المزيد")');
  await S.click(`.sheet button:has-text("${label}")`);
  await S.waitForTimeout(400);
  await shot(S, `07-${id}`);
  await noOverflow(S, id);
}

// --- map interaction: tap a province
await S.click('.bottomnav button:has-text("الخريطة")');
await S.waitForSelector('.mapwrap svg');
const box = await S.$eval('.mapwrap', (el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await S.mouse.click(box.x, box.y);
await S.waitForTimeout(400);
const sheetOpen = !!(await S.$('.sheet'));
check('tapping the map opens a province', sheetOpen);
if (sheetOpen) {
  await shot(S, '08-province');
  await S.click('.sheet button[aria-label="إغلاق"]');
}

// --- a letter from Saud to Lina, delivered instantly
await S.click('.bottomnav button:has-text("المراسلات")');
await S.fill('textarea', 'إلى الملكة لينا: لنبدأ عهدنا بالسلام والتجارة بين المملكتين.');
await S.click('button:has-text("إرسال")');
await L.click('.bottomnav button:has-text("المراسلات")');
await L.waitForSelector('text=لنبدأ عهدنا بالسلام', { timeout: 8000 });
check('letter delivered to Lina in real time', true);
await shot(L, '09-letter-lina');

// --- orders: Saud raises a tax via the royal decree box, Lina proposes trade
await S.click('.fab');
await S.fill('.sheet textarea', 'ارفع الخراج إلى ١٢٪ واعقد اتفاقًا تجاريًا مع الملكة لينا');
await S.click('.sheet button:has-text("عرض على الديوان")');
await S.waitForSelector('.sheet button:has-text("اعتماد المرسوم")', { timeout: 8000 });
await shot(S, '10-decree');
await S.click('.sheet button:has-text("اعتماد المرسوم")');
await S.waitForTimeout(800);
const orderCount = await S.textContent('.endturn .btn.small');
check('decree became queued orders', /[١٢٣٤٥٦٧٨٩1-9]/.test(orderCount ?? ''), orderCount ?? '');

// --- both end the month
const dateBefore = await S.textContent('.topbar .date');
await S.click('.endturn .btn:first-child');
await S.waitForTimeout(300);
const waiting = await S.textContent('.endturn .btn:first-child');
check('Saud waits for Lina', waiting.includes('بانتظار'), waiting);
await L.click('.endturn .btn:first-child');
await S.waitForFunction((d) => document.querySelector('.topbar .date')?.textContent !== d, dateBefore, { timeout: 20000 });
const dateAfter = await S.textContent('.topbar .date');
check('turn resolved for both players', dateAfter !== dateBefore, `${dateBefore} → ${dateAfter}`);
while (await S.$('.cine')) { await S.click('.cine'); await S.waitForTimeout(600); }
while (await L.$('.cine')) { await L.click('.cine'); await L.waitForTimeout(600); }
await S.click('.bottomnav button:has-text("العرش")');
await shot(S, '11-after-turn');

// trade proposal reached Lina's inbox?
await L.click('.bottomnav button:has-text("المزيد")');
await L.click('.sheet button:has-text("الدبلوماسية")');
await L.waitForTimeout(500);
const hasProposal = !!(await L.$('text=اتفاق تجاري'));
check("Saud's trade proposal reached Lina", hasProposal);
await shot(L, '12-lina-inbox');

// --- reconnection: reload Saud's page and resume from the saved campaign
await S.reload();
await S.waitForSelector('.game-title');
await S.click('.item.click');
await S.waitForSelector('.topbar', { timeout: 15000 });
check('resume after reload', (await S.textContent('.topbar .date')) === dateAfter);

// --- desktop layout
const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar-SA' });
const D = await desk.newPage();
await D.goto(BASE);
await D.waitForSelector('.game-title');
await D.screenshot({ path: `${OUT}/13-desktop-menu.png` });

check('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
writeFileSync(`${OUT}/results.json`, JSON.stringify({ results, errors }, null, 2));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
