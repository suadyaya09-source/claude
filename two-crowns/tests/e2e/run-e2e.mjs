// Browser end-to-end test: two phones (Saud & Lina) play one campaign together.
// Usage: node tests/e2e/run-e2e.mjs [baseUrl] [outDir]
// Optional: E2E_RESTART_CMD="<shell command>" restarts the server in the middle
// of the campaign (with both phones still open) to prove that the campaign is
// recovered from the database and that both phones reconnect on their own.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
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

const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)/.test(BASE);
const SLOW = LOCAL ? 1 : 3; // remote free hosting: slower CPU, network latency
const proxy = !LOCAL && process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined;
const browser = await chromium.launch(proxy ? { proxy } : {});
let quietNetErrors = false; // during a deliberate server restart, failed sockets are expected
const expectedNoise = [];
const phone = devices['iPhone 13'];
const ctxS = await browser.newContext({ ...phone, locale: 'ar-SA' });
const ctxL = await browser.newContext({ ...devices['Pixel 7'], locale: 'ar-SA' });
const S = await ctxS.newPage();
const L = await ctxL.newPage();
const errors = [];
for (const [who, p] of [['saud', S], ['lina', L]]) {
  p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
  p.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = `${who} console: ${m.text()}`;
    if (quietNetErrors && /WebSocket|Failed to load resource|ERR_|net::|502|503|504/i.test(t)) expectedNoise.push(t);
    else errors.push(t);
  });
}

async function noOverflow(page, label) {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  check(`no horizontal scroll: ${label}`, o.sw <= o.cw + 1, `${o.sw} vs ${o.cw}`);
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` });
// 2.0 navigation: five sections, each with sub-sections
const TAB = { dashboard: 'story', story: 'story', archive: 'story', chronicle: 'story', map: 'world', diplomacy: 'world', intel: 'world', audience: 'diwan', crises: 'diwan', council: 'diwan', mysteries: 'diwan', city: 'realm', projects: 'realm', military: 'realm', treasury: 'realm', society: 'realm', cities: 'realm', palace: 'palace', letters: 'palace', legacy: 'palace' };
async function nav(p, id) {
  if (id === 'notifications') { await p.click('.topbar .bell'); await p.waitForTimeout(300); return; }
  if (id === 'settings') { await p.click('.topbar [aria-label="الإعدادات"]'); await p.waitForTimeout(300); return; }
  await p.click(`.tabbtn[data-nav=${TAB[id]}]`);
  await p.waitForTimeout(120);
  const sub = (await p.$(`.subtabs [data-screen=${id}]`)) ?? (await p.$(`.subbtn[data-screen=${id}]`));
  if (sub && (await sub.isVisible())) await sub.click();
  await p.waitForTimeout(250);
}
/** close cinematics and the new-chapter sheet */
async function dismiss(p) {
  for (let i = 0; i < 12; i++) {
    if (await p.$('.cin')) { await p.click('.cin'); await p.waitForTimeout(600); continue; }
    const skip = await p.$('.intro-skip');
    if (skip) { await skip.click(); await p.waitForTimeout(200); continue; }
    const later = await p.$('.sheet button:has-text("لاحقًا")');
    if (later) { await later.click(); await p.waitForTimeout(250); continue; }
    break;
  }
}
async function endMonth() {
  await dismiss(S);
  await dismiss(L);
  const d0 = await S.textContent('.topbar .date');
  await S.click('.end-btn');
  await S.waitForFunction(() => document.querySelector('.end-btn')?.textContent?.includes('بانتظار'), null, { timeout: 5000 * SLOW }).catch(() => undefined);
  await L.click('.end-btn');
  const ok = await S.waitForFunction((d) => document.querySelector('.topbar .date')?.textContent !== d, d0, { timeout: 25000 * SLOW }).then(() => true).catch(() => false);
  await L.waitForFunction((d) => document.querySelector('.topbar .date')?.textContent !== d, d0, { timeout: 15000 * SLOW }).catch(() => undefined);
  await S.waitForTimeout(600);
  await dismiss(S);
  await dismiss(L);
  return ok;
}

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
const cine = await S.$('.cin');
check('coronation cinematic shown', !!cine);
if (cine) {
  await shot(S, '04-coronation');
  await S.click('.cin');
  await S.waitForTimeout(700);
}
if (await L.$('.cin')) {
  await L.click('.cin');
  await L.waitForTimeout(700);
}
check('kingdom name applied', (await S.textContent('.topbar .name')).includes('النجم الثاقب'));
await shot(S, '05-dashboard');
await noOverflow(S, 'dashboard');

// --- visit every screen on the phone
await dismiss(S);
await dismiss(L);
for (const id of Object.keys(TAB)) {
  await nav(S, id);
  await shot(S, `06-${id}`);
  await noOverflow(S, id);
}

// --- map interaction: tap a province
await nav(S, 'map');
await S.waitForSelector('.mapwrap svg');
// tap a land province that is visible inside the map frame (the centre may be open sea)
const box = await S.evaluate(() => {
  const wrap = document.querySelector('.mapwrap').getBoundingClientRect();
  for (const el of Array.from(document.querySelectorAll('.mapwrap path[data-id]'))) {
    const r = el.getBoundingClientRect();
    const x = r.x + r.width / 2;
    const y = r.y + r.height / 2;
    if (r.width > 12 && x > wrap.x + 60 && x < wrap.right - 60 && y > wrap.y + 40 && y < wrap.bottom - 90) {
      const hit = document.elementFromPoint(x, y);
      if (hit && hit.getAttribute('data-id') === el.getAttribute('data-id')) return { x, y };
    }
  }
  return { x: wrap.x + wrap.width / 2, y: wrap.y + wrap.height / 2 };
});
await S.mouse.click(box.x, box.y);
await S.waitForTimeout(400);
const sheetOpen = !!(await S.$('.sheet'));
check('tapping the map opens a province', sheetOpen);
if (sheetOpen) {
  await shot(S, '08-province');
  await S.click('.sheet button[aria-label="إغلاق"]');
}

// --- a letter from Saud to Lina, delivered instantly
await nav(S, 'letters');
await S.fill('textarea', 'إلى الملكة لينا: لنبدأ عهدنا بالسلام والتجارة بين المملكتين.');
await S.click('button:has-text("إرسال")');
await nav(L, 'letters');
await L.waitForSelector('text=لنبدأ عهدنا بالسلام', { timeout: 8000 * SLOW });
check('letter delivered to Lina in real time', true);
await shot(L, '09-letter-lina');

// --- orders: Saud raises a tax via the royal decree box, Lina proposes trade
await S.click('[aria-label="مرسوم ملكي بنص حر"]');
await S.fill('.sheet textarea', 'ارفع الخراج إلى ١٢٪ واعقد اتفاقًا تجاريًا مع الملكة لينا');
await S.click('.sheet button:has-text("عرض على الديوان")');
await S.waitForSelector('.sheet button:has-text("اعتماد المرسوم")', { timeout: 8000 * SLOW });
await shot(S, '10-decree');
await S.click('.sheet button:has-text("اعتماد المرسوم")');
await S.waitForTimeout(800 * SLOW);
await S.keyboard.press('Escape').catch(() => undefined);
const orderCount = await S.textContent('.orders-btn');
check('decree became queued orders', /[١٢٣٤٥٦٧٨٩1-9]/.test(orderCount ?? ''), orderCount ?? '');

// --- both end the month
const dateBefore = await S.textContent('.topbar .date');
await S.click('.end-btn');
// the button changes once the server has registered Saud as ready (a network round trip)
await S.waitForFunction(() => document.querySelector('.end-btn')?.textContent?.includes('بانتظار'), null, { timeout: 5000 * SLOW }).catch(() => undefined);
const waiting = await S.textContent('.end-btn');
check('Saud waits for Lina', waiting.includes('بانتظار'), waiting);
// the other phone hears about it over the network a moment later
await L.waitForFunction(() => document.querySelector('.turnbar .crown-pill.saud')?.textContent?.includes('✓'), null, { timeout: 8000 * SLOW }).catch(() => undefined);
const pill = await L.textContent('.turnbar .crown-pill.saud').catch(() => '');
check("Lina's status bar shows Saud ready", (pill ?? '').includes('✓'), pill ?? '');
await L.click('.end-btn');
await S.waitForFunction((d) => document.querySelector('.topbar .date')?.textContent !== d, dateBefore, { timeout: 20000 * SLOW });
const dateAfter = await S.textContent('.topbar .date');
check('turn resolved for both players', dateAfter !== dateBefore, `${dateBefore} → ${dateAfter}`);
while (await S.$('.cin')) { await S.click('.cin'); await S.waitForTimeout(600); }
while (await L.$('.cin')) { await L.click('.cin'); await L.waitForTimeout(600); }
check('a new chapter of the story is offered after the month', !!(await S.waitForSelector('.sheet .chapter', { timeout: 8000 * SLOW }).catch(() => null)));
await shot(S, '11a-fresh-chapter');
await dismiss(S);
await dismiss(L);
await nav(S, 'dashboard');
await shot(S, '11-after-turn');

// trade proposal reached Lina's inbox?
await nav(L, 'diplomacy');
await L.waitForTimeout(500);
const hasProposal = !!(await L.$('text=اتفاق تجاري'));
check("Saud's trade proposal reached Lina", hasProposal);
await shot(L, '12-lina-inbox');

// --- 2.0: a joint royal creation, proposed by one crown and approved by the other
await S.click('[aria-label="مرسوم ملكي بنص حر"]');
await S.fill('.sheet textarea', 'أبي أنا ولينا ننشئ مؤسسة تجارية مشتركة');
await S.click('.sheet button:has-text("عرض على الديوان")');
const card = await S.waitForSelector('.sheet .project-card', { timeout: 10000 * SLOW }).catch(() => null);
const cardText = card ? await card.textContent() : '';
check('joint creation is offered as a costed proposal card', cardText.includes('مشترك') && cardText.includes('الكلفة الكلية') && cardText.includes('اعتماد'), cardText.slice(0, 90));
await shot(S, '12a-joint-card');
if (card) {
  await S.click('.sheet .project-card button:has-text("اعتماد وختم المرسوم")');
  check('the decree is sealed', !!(await S.waitForSelector('.sheet .pc-seal', { timeout: 5000 * SLOW }).catch(() => null)));
}
await S.keyboard.press('Escape');
check('month resolves with the joint creation', await endMonth());
await nav(L, 'projects');
const invite = await L.waitForSelector('.project-row.attention', { timeout: 8000 * SLOW }).catch(() => null);
check('the other crown receives the joint invitation', !!invite);
await shot(L, '12b-lina-invitation');
if (invite) {
  await invite.click();
  await L.click('.sheet button:has-text("الموافقة والمشاركة")');
  await L.waitForTimeout(500 * SLOW);
  await L.keyboard.press('Escape');
}
check('month resolves after the approval', await endMonth());
await nav(S, 'projects');
await nav(L, 'projects');
const rowS = (await S.textContent('.project-row').catch(() => '')) ?? '';
const rowL = (await L.textContent('.project-row').catch(() => '')) ?? '';
check('joint project under construction for Saud', rowS.includes('قيد الإنشاء') && rowS.includes('مشترك'), rowS.slice(0, 80));
check('joint project under construction for Lina', rowL.includes('قيد الإنشاء') && rowL.includes('مشترك'), rowL.slice(0, 80));
await shot(S, '12c-saud-projects');
// the story: each crown has its own chapters
await nav(S, 'story');
await nav(L, 'story');
check('Saud has chapters of the story', !!(await S.waitForSelector('.chapter .ch-title', { timeout: 8000 * SLOW }).catch(() => null)));
check('Lina has chapters of the story', !!(await L.waitForSelector('.chapter .ch-title', { timeout: 8000 * SLOW }).catch(() => null)));
await shot(S, '12d-story');
await noOverflow(S, 'story');
// --- 3.0: each crown opens on its own briefing
await nav(S, 'dashboard');
await nav(L, 'dashboard');
const briefS = (await S.textContent('.brief-summary').catch(() => '')) ?? '';
const briefL = (await L.textContent('.brief-summary').catch(() => '')) ?? '';
check("Saud's day opens with his briefing", briefS.startsWith('مولاي'), briefS.slice(0, 70));
check("Lina's day opens with her briefing", briefL.startsWith('مولاتي'), briefL.slice(0, 70));
await shot(L, '12e-lina-briefing');
// --- 3.0: a shared adventure in plain words — both approve, each plays its own part
await S.click('[aria-label="مرسوم ملكي بنص حر"]');
await S.fill('.sheet textarea', 'أرسلوا دعوة للملكة لينا عشان تزور العاصمة');
await S.click('.sheet button:has-text("عرض على الديوان")');
const sendInvite = await S.waitForSelector('.sheet button:has-text("اعتماد المرسوم")', { timeout: 10000 * SLOW }).catch(() => null);
check('the decree reads a shared adventure in plain words', !!sendInvite);
if (sendInvite) await sendInvite.click();
await S.keyboard.press('Escape').catch(() => undefined);
check('month resolves with the invitation sent', await endMonth());
await nav(L, 'palace');
const acceptBtn = await L.waitForSelector('.palace button:has-text("قبول")', { timeout: 8000 * SLOW }).catch(() => null);
check('Lina receives the invitation in the shared palace', !!acceptBtn);
await shot(L, '12f-lina-invitation');
if (acceptBtn) await acceptBtn.click();
await L.waitForTimeout(400 * SLOW);
check('month resolves after Lina accepts', await endMonth());
await nav(S, 'palace');
await nav(L, 'palace');
const sceneS = await S.waitForSelector('.act-scene .choice', { timeout: 8000 * SLOW }).catch(() => null);
const sceneL = await L.waitForSelector('.act-scene .choice', { timeout: 8000 * SLOW }).catch(() => null);
check('both crowns get their own part in the scene', !!sceneS && !!sceneL);
await shot(S, '12g-saud-scene');
if (sceneS) await sceneS.click();
if (sceneL) await sceneL.click();
await S.waitForTimeout(400 * SLOW);
check('month resolves with both parts chosen', await endMonth());
await nav(S, 'palace');
const album = (await S.textContent('.palace').catch(() => '')) ?? '';
check('the adventure ends with a real outcome in the album', album.includes('استقبل') || album.includes('استقبلت'), album.match(/استقبل[^.]{0,80}/)?.[0] ?? '');
await shot(S, '12h-saud-album');
// --- 3.0: peaceful fast-forward needs both crowns
await nav(S, 'palace');
const ffBtn = await S.$('.ff-card button:has-text("قدّم الزمن")');
if (ffBtn) {
  const d0 = await S.textContent('.topbar .date');
  await ffBtn.click();
  await nav(L, 'palace');
  const ask = await L.waitForSelector('.ff-card.ask button:has-text("موافق")', { timeout: 8000 * SLOW }).catch(() => null);
  check('the other crown is asked before time moves', !!ask);
  check('one crown alone does not move time', (await S.textContent('.topbar .date')) === d0);
  if (ask) await ask.click();
  const moved = await S.waitForFunction((d) => document.querySelector('.topbar .date')?.textContent !== d, d0, { timeout: 40000 * SLOW }).then(() => true).catch(() => false);
  check('quiet months pass once both agree', moved, `${d0} → ${await S.textContent('.topbar .date')}`);
  await dismiss(S);
  await dismiss(L);
} else {
  console.log('note: fast-forward not offered this month (something needed the crowns) — covered by the server test');
}
// sleep and wake: the phone loses its network, then comes back
await ctxL.setOffline(true);
await L.waitForTimeout(2500);
await ctxL.setOffline(false);
await L.evaluate(() => { window.dispatchEvent(new Event('online')); document.dispatchEvent(new Event('visibilitychange')); });
const woke = await L.waitForFunction(() => !document.querySelector('.turnbar .conn-warn'), null, { timeout: 30000 * SLOW }).then(() => true).catch(() => false);
check('Lina reconnects after the network drops and returns', woke);
await nav(L, 'letters');
await nav(S, 'letters');
await L.fill('textarea', 'إلى الملك سعود: عادت الشبكة بعد انقطاع.');
await L.click('button:has-text("إرسال")');
check('messages flow again after the network returns', !!(await S.waitForSelector('text=عادت الشبكة بعد انقطاع', { timeout: 15000 * SLOW }).catch(() => null)));

// --- reconnection: reload Saud's page and resume from the saved campaign
const dateBeforeReload = await S.textContent('.topbar .date');
await S.reload();
await S.waitForSelector('.game-title');
await S.click('.item.click');
await S.waitForSelector('.topbar', { timeout: 15000 * SLOW });
check('resume after reload', (await S.textContent('.topbar .date')) === dateBeforeReload, dateBeforeReload ?? '');

// --- server restart in the middle of the campaign (both phones stay open)
if (process.env.E2E_RESTART_CMD) {
  const health = async () => {
    for (let i = 0; i < 5; i++) {
      try {
        return await S.evaluate(async () => (await fetch('/api/health', { cache: 'no-store' })).json());
      } catch {
        await S.waitForTimeout(2000);
      }
    }
    return null;
  };
  const before = await health();
  const dateS = await S.textContent('.topbar .date');
  const dateL = await L.textContent('.topbar .date');
  quietNetErrors = true;
  console.log(`restarting server (boot ${before?.boot}) …`);
  execSync(process.env.E2E_RESTART_CMD, { stdio: 'inherit', timeout: 600_000 });
  // wait for a new server process to answer
  let after = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 600_000) {
    after = await S.evaluate(async () => {
      try {
        const r = await fetch('/api/health', { cache: 'no-store' });
        return r.ok ? await r.json() : null;
      } catch {
        return null;
      }
    });
    if (after && after.boot && after.boot !== before?.boot) break;
    await S.waitForTimeout(3000);
  }
  check('server restarted (new process)', !!after && after.boot !== before?.boot, `${before?.boot} → ${after?.boot}, store ${after?.store}`);
  // both phones must reconnect by themselves: no reload, no tap
  const reconnected = async (p) => {
    try {
      await p.waitForFunction(() => !document.body.innerText.includes('انقطع الاتصال') && !document.body.innerText.includes('يستيقظ'), null, { timeout: 120_000 });
      return true;
    } catch {
      return false;
    }
  };
  check('Saud reconnected automatically after restart', await reconnected(S));
  check('Lina reconnected automatically after restart', await reconnected(L));
  quietNetErrors = false;
  check('campaign date survived the restart (Saud)', (await S.textContent('.topbar .date')) === dateS, `${dateS}`);
  check('campaign date survived the restart (Lina)', (await L.textContent('.topbar .date')) === dateL, `${dateL}`);
  // the letter written before the restart is still in Lina's archive
  await dismiss(L);
  await L.click('.sheet button[aria-label="إغلاق"]').catch(() => undefined);
  await nav(L, 'letters');
  check('letter from before the restart is still stored', !!(await L.waitForSelector('text=لنبدأ عهدنا بالسلام', { timeout: 15000 * SLOW }).catch(() => null)));
  // real-time messaging works over the new connections
  await L.fill('textarea', 'إلى الملك سعود: عاد الخادم وحملتنا محفوظة.');
  await L.click('button:has-text("إرسال")');
  await nav(S, 'letters');
  check('letter after restart delivered in real time', !!(await S.waitForSelector('text=عاد الخادم وحملتنا محفوظة', { timeout: 15000 * SLOW }).catch(() => null)));
  await shot(S, '14-after-restart-letter');
  // and a full turn still resolves from the recovered state
  const d0 = await S.textContent('.topbar .date');
  await S.click('.end-btn');
  await L.click('.end-btn');
  const advanced = await S.waitForFunction((d) => document.querySelector('.topbar .date')?.textContent !== d, d0, { timeout: 20000 * SLOW }).then(() => true).catch(() => false);
  check('turn resolves after restart', advanced, `${d0} → ${await S.textContent('.topbar .date')}`);
  const dS = await S.textContent('.topbar .date');
  await L.waitForFunction((d) => document.querySelector('.topbar .date')?.textContent === d, dS, { timeout: 15000 * SLOW }).catch(() => undefined);
  check('both phones agree on the new date', (await L.textContent('.topbar .date')) === dS, dS);
}

// --- desktop layout
const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar-SA' });
const D = await desk.newPage();
await D.goto(BASE);
await D.waitForSelector('.game-title');
await D.screenshot({ path: `${OUT}/13-desktop-menu.png` });

check('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
writeFileSync(`${OUT}/results.json`, JSON.stringify({ base: BASE, at: new Date().toISOString(), results, errors, expectedNoiseDuringRestart: expectedNoise.length }, null, 2));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
