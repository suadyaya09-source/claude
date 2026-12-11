// End-to-end tests through the real entry point (site/index.html served under
// /claude/tharra/, as on GitHub Pages). Run: node --test tests/
// Set THARRA_URL to test a deployed copy instead of the local server.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { start } from './server.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = process.env.THARRA_SHOTS || path.join(HERE, '..', 'test-results');

let server;
let BASE;
let browser;
const foreign = [];
const failures = [];

before(async () => {
  if (process.env.THARRA_URL) BASE = process.env.THARRA_URL;
  else ({ server, url: BASE } = await start());
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  fs.mkdirSync(SHOTS, { recursive: true });
});
after(async () => {
  await browser?.close();
  server?.close();
});

async function open(opts = {}, hash = '') {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...opts });
  const page = await ctx.newPage();
  const origin = new URL(BASE).origin;
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith('data:')) foreign.push(r.url()); });
  page.on('response', (r) => { if (r.status() >= 400) failures.push(`${r.status()} ${r.url()}`); });
  await page.goto(BASE + hash);
  await page.waitForSelector('html.is-ready');
  return { ctx, page, errors };
}

test('loads from the entry point with all 118 unique tiles, no errors, no third-party requests', async () => {
  const { ctx, page, errors } = await open();
  const zs = await page.$$eval('.ptable .tile', (ts) => ts.map((t) => Number(t.dataset.z)));
  assert.equal(zs.length, 118);
  assert.equal(new Set(zs).size, 118);
  assert.deepEqual([...zs].sort((a, b) => a - b), Array.from({ length: 118 }, (_, i) => i + 1));
  const labels = await page.$$eval('.ptable .tile', (ts) => ts.map((t) => t.getAttribute('aria-label')));
  assert.ok(labels.every((l) => l && l.includes('العدد الذري')));
  // conventional layout, left-to-right: H left of He on the same row; La row below Cs; Fe right of Mn
  const box = async (z) => page.locator(`.tile[data-z="${z}"]`).boundingBox();
  const [H, He, Li, Cs, La, Lr, Mn, Fe] = await Promise.all([1, 2, 3, 55, 57, 103, 25, 26].map(box));
  assert.ok(H.x < He.x && Math.abs(H.y - He.y) < 2, 'H and He on period 1, LTR');
  assert.ok(Math.abs(H.x - Li.x) < 2 && Li.y > H.y, 'Li under H');
  assert.ok(La.y > Cs.y + Cs.height * 2, 'lanthanide row below the main table');
  assert.ok(Lr.y > La.y, 'actinide row below lanthanides');
  assert.ok(Fe.x > Mn.x, 'grid runs left to right');
  assert.equal(await page.getAttribute('html', 'dir'), 'rtl');
  assert.equal(await page.getAttribute('#ptable', 'dir'), 'ltr');
  // every asset referenced relatively
  const html = fs.readFileSync(path.join(HERE, '..', 'site', 'index.html'), 'utf8');
  assert.ok(!/(src|href)="\/(?!\/)/.test(html), 'no root-absolute asset paths');
  await page.screenshot({ path: path.join(SHOTS, 'desktop-table.png'), fullPage: true });
  assert.deepEqual(errors, []);
  assert.deepEqual(foreign, [], 'no third-party requests');
  await ctx.close();
});

test('search by Arabic, English, symbol and number; family filter; empty state', async () => {
  const { ctx, page } = await open();
  const visible = async () => page.$$eval('.ptable .tile:not(.is-dim)', (ts) => ts.map((t) => Number(t.dataset.z)));
  for (const [q, z] of [['حديد', 26], ['Iron', 26], ['Fe', 26], ['26', 26], ['اكسجين', 8], ['٨', 8]]) {
    await page.fill('#search', q);
    await page.waitForFunction((z) => document.querySelectorAll('.ptable .tile.is-dim').length > 100 &&
      !document.querySelector(`.ptable .tile[data-z="${z}"]`).classList.contains('is-dim'), z);
    assert.ok((await visible()).includes(z), `${q} -> ${z}`);
  }
  await page.fill('#search', 'zzzz');
  await page.waitForSelector('#no-results:not([hidden])');
  await page.fill('#search', '');
  await page.waitForFunction(() => document.querySelectorAll('.ptable .tile.is-dim').length === 0);
  await page.click('.legend .chip[data-family="halogen"]');
  assert.deepEqual((await visible()).sort((a, b) => a - b), [9, 17, 35, 53, 85]);
  assert.equal(await page.getAttribute('.legend .chip[data-family="halogen"]', 'aria-pressed'), 'true');
  await page.click('#family-reset');
  assert.equal((await visible()).length, 118);
  // Enter opens the first match
  await page.fill('#search', 'Oxygen');
  await page.press('#search', 'Enter');
  await page.waitForSelector('dialog[open]');
  assert.match(await page.textContent('#dlg-title'), /أكسجين/);
  await ctx.close();
});

test('keyboard: arrows move across tiles, Enter opens dialog, Tab is trapped, Escape closes and restores focus', async () => {
  const { ctx, page } = await open();
  await page.focus('.tile[data-z="1"]');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.z), '2');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.z), '3');
  await page.keyboard.press('Enter');
  await page.waitForSelector('dialog[open]');
  assert.match(await page.textContent('#dlg-title'), /ليثيوم/);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'dlg-close');
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(() => document.getElementById('element-dialog').contains(document.activeElement) || document.activeElement === document.body);
    assert.ok(inside, 'focus stays in the modal dialog');
  }
  await page.keyboard.press('Escape');
  await page.waitForSelector('dialog[open]', { state: 'detached' }).catch(() => {});
  assert.equal(await page.evaluate(() => document.getElementById('element-dialog').open), false);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.z), '3', 'focus returns to the tile');
  await ctx.close();
});

test('element details: H, O, Fe, U, Og values and mass distinctions', async () => {
  const { ctx, page } = await open();
  const dd = (kind) => page.textContent(`.mass-item[data-kind="${kind}"] dd`);
  const openZ = async (z) => {
    await page.goto(`${BASE}#element/${z}`);
    await page.waitForSelector('dialog[open]');
  };
  await openZ(1);
  assert.match(await dd('saw'), /\[1\.00784, 1\.00811\]/);
  assert.match(await dd('saw'), /1\.0080 ± 0\.0002/);
  assert.deepEqual(await page.$$eval('.isotopes input', (i) => i.map((x) => x.value)), ['1', '2', '3']);
  await openZ(8);
  assert.match(await dd('saw'), /\[15\.99903, 15\.99977\]/);
  assert.deepEqual(await page.$$eval('.isotopes input', (i) => i.map((x) => x.value)), ['16', '17', '18']);
  await openZ(26);
  assert.match(await dd('saw'), /55\.845 ± 0\.002/);
  assert.match(await dd('molar'), /≈ 55\.845 g\/mol/);
  assert.match(await dd('A'), /56/);
  assert.match(await page.textContent('[data-testid="counts"]'), /N = A − Z = 56 − 26 = 30/);
  await page.screenshot({ path: path.join(SHOTS, 'desktop-fe-dialog.png') });
  await openZ(92);
  assert.match(await dd('saw'), /238\.02891 ± 0\.00003/);
  assert.match(await page.textContent('[data-testid="rad-lock"]'), /مشع/);
  assert.equal(await page.locator('[data-testid="add-to-lab"]').count(), 0);
  assert.deepEqual(await page.$$eval('.isotopes input', (i) => i.map((x) => x.value)), ['233', '234', '235', '236', '238']);
  await openZ(118);
  assert.match(await dd('saw'), /غير مُعرَّف/);
  assert.match(await dd('molar'), /غير متاحة/);
  assert.match(await page.textContent('.dlg-body'), /غير مؤكد/);
  assert.ok((await page.$$eval('.isotopes input', (i) => i.map((x) => x.value))).includes('294'));
  await openZ(17);
  assert.deepEqual(await page.$$eval('.isotopes input', (i) => i.map((x) => x.value)), ['35', '36', '37']);
  await ctx.close();
});

test('isotope switching C-12 / C-13 updates A, neutrons and diagram', async () => {
  const { ctx, page } = await open({}, '#element/6');
  await page.waitForSelector('dialog[open]');
  const counts = () => page.textContent('[data-testid="counts"]');
  assert.match(await counts(), /12 − 6 = 6/);
  assert.match(await page.textContent('.nucleus'), /n⁰ 6/);
  assert.match(await page.textContent('.mass-item[data-kind="isomass"] dd'), /^12/);
  await page.click('label[for="iso-6-13"]');
  assert.match(await counts(), /13 − 6 = 7/);
  assert.match(await page.textContent('.mass-item[data-kind="A"] dd'), /13/);
  assert.match(await page.textContent('.mass-item[data-kind="isomass"] dd'), /13\.00335483/);
  assert.match(await page.textContent('.nucleus'), /n⁰ 7/);
  // keyboard: arrow keys move within the radio group
  await page.focus('#iso-6-13');
  await page.keyboard.press('ArrowLeft');
  const sel = await page.$eval('.isotopes input:checked', (i) => i.value);
  assert.ok(['12', '14'].includes(sel));
  await page.click('label[for="iso-6-12"]');
  assert.match(await counts(), /12 − 6 = 6/);
  // simplified-diagram label and per-shell focus
  assert.match(await page.textContent('.atom-fig figcaption'), /تمثيل تبسيطي/);
  await page.focus('.atom .shell[data-shell="2"]');
  assert.match(await page.textContent('#atom-caption'), /الغلاف 2 \(L\): 4 إلكترون/);
  await ctx.close();
});

test('lab: safe reaction mass balance, excess, replay and reset', async () => {
  const { ctx, page } = await open({}, '#lab');
  await page.click('[data-preset="0"]');
  await page.waitForSelector('[data-state="reaction"]');
  assert.equal(await page.textContent('[data-testid="total-before"]'), '104.000');
  assert.equal(await page.textContent('[data-testid="total-after"]'), '104.000');
  assert.match(await page.textContent('[data-testid="limiting"]'), /بيكربونات الصوديوم/);
  assert.equal(await page.textContent('[data-testid="left-citric"]'), '0.475');
  assert.match(await page.textContent('.equation'), /C₆H₈O₇ \+ 3 NaHCO₃ → Na₃C₆H₅O₇ \+ 3 H₂O \+ 3 CO₂/);
  assert.match(await page.textContent('[data-testid="conservation"]'), /يغادر غاز ثاني أكسيد الكربون \(1\.048 غ\)/);
  const running = () => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.target?.closest?.('#beaker')).length);
  assert.ok((await running()) > 0, 'beaker animates');
  await page.waitForTimeout(5200);
  await page.screenshot({ path: path.join(SHOTS, 'desktop-lab.png'), fullPage: true });
  assert.equal(await page.isEnabled('#replay-btn'), true);
  await page.click('#replay-btn');
  assert.ok((await running()) > 0, 'replay restarts the same animation');
  assert.equal(await page.textContent('[data-testid="total-after"]'), '104.000');
  // stoichiometric case typed by hand
  await page.click('#reset-btn');
  assert.equal(await page.locator('#bench-list li').count(), 0);
  assert.match(await page.textContent('#result-body'), /لم تُشغَّل تجربة بعد/);
  assert.equal(await page.isEnabled('#replay-btn'), false);
  await page.click('[data-add="citric"]');
  await page.click('[data-add="bicarb"]');
  await page.click('[data-add="water"]');
  await page.fill('#g-citric', '192.123');
  await page.fill('#g-bicarb', '252.017');
  await page.fill('#g-water', '100');
  await page.click('#run-btn');
  await page.waitForSelector('[data-state="reaction"]');
  assert.match(await page.textContent('[data-testid="limiting"]'), /مزيج متكافئ/);
  await ctx.close();
});

const beakerAnims = (page) => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.target?.closest?.('#beaker')).length);
const settle = (page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));

test('lab: «أضف» pours/drops into the beaker before «شغّل التجربة»; duplicates, full bench and blocked items do not animate', async () => {
  const { ctx, page, errors } = await open({}, '#lab');
  assert.equal(await page.locator('#beaker-content > *').count(), 0, 'empty beaker at start');
  // liquid: pour stream + rising level, immediately on click
  await page.click('[data-add="water"]');
  assert.ok((await beakerAnims(page)) > 0, 'adding water animates the beaker at once');
  assert.equal(await page.locator('#beaker .pour-stream').count(), 1, 'liquid gets a pour stream');
  assert.equal(await page.locator('#beaker-content .liquid').count(), 1);
  assert.match(await page.textContent('#beaker-caption'), /أُضيف ماء إلى الكأس.*لا خلط ولا محاكاة قبل «شغّل التجربة»/);
  assert.equal(await page.textContent('[data-add="water"]'), '✓ أُضيف');
  assert.match(await page.textContent('#result-body'), /لم تُشغَّل تجربة بعد/, 'no run happened');
  assert.equal(await page.isEnabled('#replay-btn'), false);
  assert.equal(await page.locator('[data-testid="add-cue"]').count(), 0, 'beaker in view: no inline cue needed');
  await page.waitForTimeout(300);
  await page.locator('.beaker-panel').screenshot({ path: path.join(SHOTS, 'desktop-add-water-pour.png') });
  await settle(page);
  // solid: grains drop in from above the rim
  await page.click('[data-add="salt"]');
  assert.ok((await beakerAnims(page)) >= 16, 'adding salt drops grains into the beaker');
  assert.equal(await page.locator('#beaker .particle').count(), 16);
  await page.waitForTimeout(350);
  await page.locator('.beaker-panel').screenshot({ path: path.join(SHOTS, 'desktop-add-salt-drop.png') });
  await settle(page);
  // duplicate: text only, nothing moves, bench unchanged
  await page.click('[data-add="salt"]');
  assert.equal(await beakerAnims(page), 0, 'duplicate does not animate');
  assert.equal(await page.locator('#bench-list li').count(), 2);
  assert.match(await page.textContent('[data-testid="add-cue"][data-kind="note"]'), /ملح في الكأس مسبقاً/);
  // radioactive item: blocked, no add animation, nothing reaches the bench
  await page.click('[data-testid="locked-U"]');
  assert.equal(await beakerAnims(page), 0, 'blocked item does not animate');
  assert.equal(await page.locator('#bench-list li').count(), 2);
  assert.match(await page.textContent('[data-testid="add-cue"][data-kind="blocked"]'), /مشعة/);
  // full bench (4): fifth item refused without animation
  await page.click('[data-add="sugar"]');
  await page.click('[data-add="sand"]');
  await settle(page);
  await page.click('[data-add="chalk"]');
  assert.equal(await beakerAnims(page), 0, 'full bench does not animate');
  assert.equal(await page.locator('#bench-list li').count(), 4);
  assert.match(await page.textContent('[data-testid="add-cue"][data-kind="warn"]'), /الحد الأقصى 4/);
  // removing redraws the staged beaker statically
  await page.click('#bench-list li[data-id="sugar"] .btn-icon');
  assert.equal(await beakerAnims(page), 0);
  assert.equal(await page.textContent('[data-add="sugar"]'), 'أضف');
  // the run itself is unchanged: salt + sand + water is the physical preset
  await page.fill('#g-salt', '5');
  await page.fill('#g-sand', '10');
  await page.fill('#g-water', '100');
  await page.click('#run-btn');
  await page.waitForSelector('[data-state="physical"]');
  assert.equal(await page.textContent('[data-testid="total-before"]'), '115.000');
  assert.ok((await beakerAnims(page)) > 0, 'run animates as before');
  await page.click('#reset-btn');
  assert.equal(await page.locator('#beaker-content > *').count(), 0);
  assert.equal(await page.textContent('[data-add="salt"]'), 'أضف');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('lab 390px: beaker offscreen → inline pour cue at the tapped item, no forced scroll; card route animates', async () => {
  const { ctx, page, errors } = await open({ ...devices['iPhone 13'], viewport: { width: 390, height: 844 } }, '#lab');
  const item = page.locator('[data-add="sugar"]');
  await item.evaluate((b) => b.closest('li').scrollIntoView({ block: 'center' }));
  const before = await item.boundingBox();
  await item.tap();
  const after = await item.boundingBox();
  assert.ok(Math.abs(after.y - before.y) < 2, `tapped control stays put (no forced scroll): ${before.y} → ${after.y}`);
  const beakerBox = await page.locator('#beaker').boundingBox();
  assert.ok(beakerBox.y + beakerBox.height <= 0, 'beaker is offscreen above');
  const cue = page.locator('.cat-item [data-testid="add-cue"][data-kind="added"]');
  assert.equal(await cue.isVisible(), true, 'inline cue shown next to the tapped item');
  assert.match(await cue.textContent(), /أُضيف سكر إلى الكأس \(1\/4\).*أعلى/);
  const cb = await cue.boundingBox();
  assert.ok(cb.y >= 0 && cb.y + cb.height <= 844, 'cue is inside the viewport');
  assert.ok((await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.target?.closest?.('.add-cue')).length)) > 0, 'cue pours');
  assert.ok((await beakerAnims(page)) > 0, 'beaker still animates');
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SHOTS, 'mobile-add-cue.png') });
  await settle(page);
  // duplicate tap on phone: static note, no animation
  await item.tap();
  assert.equal(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.target?.closest?.('#beaker, .add-cue')).length), 0, 'duplicate does not animate');
  assert.match(await page.textContent('[data-testid="add-cue"]'), /في الكأس مسبقاً/);
  // element card → lab: lands at the top, Fe pours in and the bench row shows the cue
  await page.goto(`${BASE}#element/26`);
  await page.waitForSelector('dialog[open]');
  await settle(page);
  await page.click('[data-testid="add-to-lab"]');
  await page.waitForSelector('#view-lab:not([hidden])');
  assert.equal(await page.locator('#bench-list li[data-id="Fe"]').count(), 1);
  assert.ok((await beakerAnims(page)) > 0, 'card route animates the beaker');
  assert.equal(await page.evaluate(() => scrollY), 0);
  const benchCue = page.locator('#bench-cue-slot [data-testid="add-cue"][data-kind="added"]');
  assert.equal(await benchCue.isVisible(), true, 'beaker below the fold → cue at the top of the bench');
  const bc = await benchCue.boundingBox();
  assert.ok(bc.y >= 0 && bc.y + bc.height <= 844, 'card-route cue is fully on screen');
  assert.match(await benchCue.textContent(), /أُضيف حديد.*أسفل/);
  await page.screenshot({ path: path.join(SHOTS, 'mobile-card-to-lab.png') });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `no horizontal overflow (${overflow}px)`);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('lab reduced motion: «أضف» shows the final state and text at once, with no animation', async () => {
  const { ctx, page } = await open({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 } }, '#lab');
  const addAnims = () => page.evaluate(() => document.getAnimations().filter((a) => a.effect?.target?.closest?.('#beaker, .add-cue')).length);
  await page.click('[data-add="water"]');
  assert.equal(await addAnims(), 0, 'no animations');
  assert.equal(await page.locator('#beaker-content .liquid').count(), 1, 'final state drawn');
  assert.equal(await page.locator('#beaker .pour-stream').count(), 0);
  assert.match(await page.textContent('#beaker-caption'), /أُضيف ماء إلى الكأس/);
  const salt = page.locator('[data-add="salt"]');
  await salt.evaluate((b) => b.closest('li').scrollIntoView({ block: 'center' }));
  await salt.click();
  assert.equal(await addAnims(), 0, 'still no animations');
  const cue = page.locator('[data-testid="add-cue"][data-kind="added"]');
  assert.equal(await cue.isVisible(), true, 'immediate visible text feedback');
  assert.match(await cue.textContent(), /أُضيف ملح إلى الكأس \(2\/4\)/);
  assert.equal(await page.locator('.add-cue .cue-drop').count(), 0);
  await ctx.close();
});

test('lab: input bounds and Arabic digits', async () => {
  const { ctx, page } = await open({}, '#lab');
  await page.click('[data-add="salt"]');
  await page.click('[data-add="water"]');
  for (const bad of ['0', '501', 'abc', '-3', '']) {
    await page.fill('#g-salt', bad);
    await page.fill('#g-water', '100');
    await page.click('#run-btn');
    await page.waitForSelector('[data-state="invalid"]');
    assert.equal(await page.getAttribute('#g-salt', 'aria-invalid'), 'true', `rejects "${bad}"`);
    assert.notEqual((await page.textContent('#e-salt')).trim(), '');
  }
  await page.fill('#g-salt', '٥٫٥');
  await page.click('#run-btn');
  await page.waitForSelector('[data-state="physical"]');
  assert.equal(await page.textContent('[data-testid="total-before"]'), '105.500');
  assert.equal(await page.getAttribute('#g-salt', 'aria-invalid'), 'false');
  await ctx.close();
});

test('lab: unavailable vs no reaction vs physical; unknown additive rejected', async () => {
  const { ctx, page } = await open({}, '#lab');
  await page.click('[data-preset="5"]'); // Fe + citric acid
  await page.waitForSelector('[data-state="unavailable"]');
  assert.match(await page.textContent('#result-body'), /التجربة غير متاحة/);
  assert.equal(await page.isEnabled('#replay-btn'), false);
  assert.equal(await page.locator('.equation').count(), 0);
  await page.click('[data-preset="4"]'); // Cu + water
  await page.waitForSelector('[data-state="none"]');
  assert.match(await page.textContent('#result-body'), /لا يحدث تفاعل/);
  await page.click('[data-preset="3"]');
  await page.waitForSelector('[data-state="physical"]');
  assert.match(await page.textContent('#result-body'), /ليس تفاعلاً كيميائياً/);
  const before = await page.locator('#bench-list li').count();
  await page.fill('#other-input', 'بنزين');
  await page.click('#other-form button[type="submit"]');
  assert.match(await page.textContent('#other-msg'), /مرفوض.*مجهولة/);
  await page.fill('#other-input', 'صوديوم');
  await page.click('#other-form button[type="submit"]');
  assert.match(await page.textContent('#other-msg'), /غير مدعوم.*لا يعني أنه آمن/);
  assert.equal(await page.locator('#bench-list li').count(), before, 'unknown additives never reach the bench');
  await ctx.close();
});

test('lab: radioactive items are read-only; generic hazard state is a demo only', async () => {
  const { ctx, page } = await open({}, '#lab');
  await page.click('[data-testid="locked-U"]');
  await page.waitForSelector('[data-state="blocked-radioactive"]');
  assert.match(await page.textContent('#result-body'), /للقراءة فقط/);
  await page.fill('#other-input', 'يورانيوم');
  await page.click('#other-form button[type="submit"]');
  assert.match(await page.textContent('#other-msg'), /مرفوض.*مشعة/);
  assert.equal(await page.locator('#bench-list li').count(), 0);
  await page.click('.demo summary');
  await page.click('#hazard-demo-btn');
  await page.waitForSelector('[data-state="hazard-demo"]');
  assert.match(await page.textContent('[data-state="hazard-demo"]'), /خطأ: خطر انفجار/);
  const body = await page.textContent('#result-body');
  assert.match(body, /عرض توضيحي/);
  assert.equal(await page.locator('#result-body table, #result-body .equation').count(), 0, 'no materials, amounts or equations');
  assert.equal(await page.isEnabled('#replay-btn'), false, 'nothing to replay');
  assert.equal(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.target?.closest?.('#beaker')).length), 0, 'no hazard animation in the beaker');
  await page.screenshot({ path: path.join(SHOTS, 'desktop-hazard-demo.png') });
  // element card flow: add Fe from its card
  await page.goto(`${BASE}#element/26`);
  await page.waitForSelector('dialog[open]');
  await page.click('[data-testid="add-to-lab"]');
  await page.waitForSelector('#view-lab:not([hidden])');
  assert.equal(await page.locator('#bench-list li[data-id="Fe"]').count(), 1);
  await ctx.close();
});

test('reduced motion: no dialog or beaker animation, atom spin disabled', async () => {
  const { ctx, page } = await open({ reducedMotion: 'reduce' }, '#element/6');
  await page.waitForSelector('dialog[open]');
  const anim = await page.$eval('#element-dialog', (d) => getComputedStyle(d).animationName);
  assert.equal(anim, 'none');
  assert.equal(await page.isDisabled('#atom-anim'), true);
  await page.goto(`${BASE}#lab`);
  await page.click('[data-preset="0"]');
  await page.waitForSelector('[data-state="reaction"]');
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
  assert.equal(await page.textContent('[data-testid="total-after"]'), '104.000');
  await ctx.close();
  // manual toggle, persisted locally
  const { ctx: c2, page: p2 } = await open();
  await p2.click('#motion-toggle');
  assert.equal(await p2.evaluate(() => document.documentElement.classList.contains('reduce-motion')), true);
  await p2.reload();
  await p2.waitForSelector('html.is-ready');
  assert.equal(await p2.getAttribute('#motion-toggle', 'aria-pressed'), 'true');
  await c2.close();
});

test('compare two elements', async () => {
  const { ctx, page } = await open({}, '#compare/1/8');
  await page.waitForSelector('[data-testid="compare-table"]');
  const t = await page.textContent('[data-testid="compare-table"]');
  assert.match(t, /هيدروجين/);
  assert.match(t, /أكسجين/);
  await page.selectOption('#cmp-b', '118');
  assert.match(await page.textContent('[data-testid="compare-table"]'), /أوغانيسون/);
  assert.match(await page.textContent('.cmp-summary'), /بلا وزن ذري قياسي/);
  await ctx.close();
});

test('mobile 390px: list view, no page overflow, full-screen dialog, usable lab', async () => {
  const { ctx, page, errors } = await open({ ...devices['iPhone 13'], viewport: { width: 390, height: 844 } });
  assert.equal(await page.isVisible('#elist'), true, 'list view by default');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `no horizontal page overflow (${overflow}px)`);
  assert.equal(await page.locator('.elist .erow').count(), 118);
  await page.screenshot({ path: path.join(SHOTS, 'mobile-list.png') });
  await page.fill('#search', 'Fe');
  await page.waitForFunction(() => [...document.querySelectorAll('.elist .erow')].filter((r) => !r.hidden).length < 10);
  await page.click('.erow[data-z="26"] .erow-btn');
  await page.waitForSelector('dialog[open]');
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const d = await page.locator('#element-dialog').boundingBox();
  assert.ok(d.width >= 389 && d.x <= 1, 'dialog fills the screen width');
  await page.screenshot({ path: path.join(SHOTS, 'mobile-fe-dialog.png') });
  const dOverflow = await page.$eval('#dlg-body', (b) => b.scrollWidth - b.clientWidth);
  assert.ok(dOverflow <= 1, `dialog content fits (${dOverflow}px)`);
  await page.keyboard.press('Escape');
  await page.click('.nav a[data-view="table"]');
  await page.click('.viewtoggle button[data-view="grid"]');
  assert.equal(await page.isVisible('#ptable'), true);
  await page.screenshot({ path: path.join(SHOTS, 'mobile-grid.png') });
  await page.click('.nav a[data-view="lab"]');
  await page.click('[data-preset="0"]');
  await page.waitForSelector('[data-state="reaction"]');
  const lOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(lOverflow <= 0, `lab fits at 390px (${lOverflow}px)`);
  await page.waitForTimeout(5000);
  await page.screenshot({ path: path.join(SHOTS, 'mobile-lab.png'), fullPage: true });
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('every request succeeded and stayed on the same origin', () => {
  assert.deepEqual(failures, []);
  assert.deepEqual(foreign, []);
});
