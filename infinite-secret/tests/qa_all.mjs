// Full QA of the destinations, as a phone would see them.
//   node tests/qa_all.mjs                  all 600
//   node tests/qa_all.mjs slug1 slug2      a selection
//   node tests/qa_all.mjs --workers 4
//   node tests/qa_all.mjs --live            the deployed sites (manifest URLs) instead of dist/
// For each site: opens it at 390x844 (touch, mobile), interacts, waits for the
// ending, then checks
//   - no page errors, console errors or failed requests
//   - <html lang="ar" dir="rtl">
//   - the final message is on screen, in Arabic, with no Latin letters,
//     placeholders ({name}, undefined, NaN...) or empty text
//   - the signature arrived
//   - Arabic is never split into letters (no per-letter wrappers on Arabic,
//     no letter-spacing on Arabic text)
//   - no horizontal overflow and the message box fits inside the screen
// and saves a screenshot of the ending to out/qa/<slug>-b.png.
// Results: out/qa/qa_all.json (read by the private dashboard).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/usr/lib/node_modules/playwright')); }
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest/destinations.json'), 'utf8'));
const args = process.argv.slice(2);
const wi = args.indexOf('--workers');
const WORKERS = wi >= 0 ? Number(args[wi + 1]) : 3;
const named = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--workers');
const LIVE = args.includes('--live');
let picks = named.length ? manifest.destinations.filter((d) => named.includes(d.slug)) : manifest.destinations;
const shots = path.join(ROOT, 'out/qa');
fs.mkdirSync(shots, { recursive: true });
const flagContent = (d) => {
  if (d.kind !== 'flagship') return null;
  const f = path.join(ROOT, 'content/flagship', `${d.id}.json`);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
};

const port = 8000 + Math.floor(Math.random() * 900);
const server = LIVE ? null : spawn('node', [path.join(ROOT, 'tools/serve.mjs'), `--port=${port}`], { stdio: 'ignore' });
if (!LIVE) await new Promise((r) => setTimeout(r, 700));
// local: our static server; live: the real address of each site, exactly as its QR code holds it
const urlOf = (d) => (LIVE ? d.url : `http://localhost:${port}/${d.slug}/`);
const own = (u) => (LIVE ? u.startsWith(manifest.baseUrl) : u.includes(`localhost:${port}`));
const short = (u) => (LIVE ? u.slice(manifest.baseUrl.length) : u.split(`${port}`)[1]);
const proxy = LIVE && (process.env.HTTPS_PROXY || process.env.https_proxy) ? { server: process.env.HTTPS_PROXY || process.env.https_proxy } : undefined;
const browser = await chromium.launch({ proxy, args: ['--use-gl=angle', '--use-angle=swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'ar' });

const AR = /[؀-ۿ]/g;
async function check(d) {
  const page = await ctx.newPage();
  const errors = [], failed = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  page.on('requestfailed', (r) => { if (own(r.url())) failed.push(short(r.url())); });
  page.on('response', (r) => { if (r.status() >= 400 && own(r.url())) failed.push(`${r.status()} ${short(r.url())}`); });
  const t0 = Date.now();
  const res = { index: d.index, frame: d.frame, slug: d.slug, kind: d.kind, world: d.world || null, category: d.category || null, problems: [] };
  try {
    const resp = await page.goto(`${urlOf(d)}?qa=reveal`, { waitUntil: 'load', timeout: 45000 });
    res.status = resp ? resp.status() : 0;
    if (res.status !== 200) res.problems.push(`HTTP ${res.status}`);
    await page.waitForTimeout(1500);
    // a visitor: a few touches, a drag
    for (let i = 0; i < 9; i++) {
      const x = 390 * (0.3 + 0.4 * Math.sin(i * 0.9)), y = 844 * (0.4 + 0.25 * Math.cos(i * 0.6));
      await page.mouse.move(x, y, { steps: 3 });
      if (i % 3 === 0) { await page.mouse.down(); await page.waitForTimeout(90); await page.mouse.up(); }
    }
    // wait for the ending: the signature (or the flagship's last words) on screen
    const fc = flagContent(d);
    const endings = d.kind === 'flagship' ? [fc.signature, fc.coda, fc.end, fc.after, fc.for, fc.last2].filter(Boolean).map((s) => s.replaceAll('{frame}', '').replaceAll('{name}', 'لينا').trim().slice(0, 12)) : [];
    const deadline = Date.now() + (d.kind === 'flagship' ? 30000 : 14000);
    let seenEnd = false;
    while (Date.now() < deadline) {
      seenEnd = await page.evaluate((ends) => {
        const vis = (el) => { if (!el) return false; const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && Number(s.opacity) > 0.3 && s.visibility !== 'hidden'; };
        if (ends.length === 0) { const s = document.querySelector('.sig'); return !!s && s.textContent.trim().length > 0 && vis(s) && Number(getComputedStyle(s).opacity) > 0.6; }
        const txt = document.body.innerText;
        return ends.some((e) => txt.includes(e));
      }, endings);
      if (seenEnd) break;
      await page.waitForTimeout(700);
    }
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(shots, LIVE ? `live-${d.slug}.png` : `${d.slug}-b.png`) });
    const info = await page.evaluate(() => {
      const html = document.documentElement;
      const msg = document.querySelector('.message') || document.querySelector('[data-final]');
      const box = document.querySelector('.msgbox');
      const r = box ? box.getBoundingClientRect() : null;
      const text = document.body.innerText;
      // Arabic split into letters? (per-letter wrappers around Arabic glyphs)
      const letterWraps = [...document.querySelectorAll('.w')].filter((w) => /[؀-ۿ]/.test(w.textContent) && w.children.length > 1).length;
      // letter-spacing on Arabic text breaks the joining in Safari
      const spaced = [...document.querySelectorAll('body *')].filter((e) => e.children.length === 0 && /[؀-ۿ]{2}/.test(e.textContent || '')
        && getComputedStyle(e).display !== 'none' && !['normal', '0px'].includes(getComputedStyle(e).letterSpacing)).map((e) => e.className || e.tagName).slice(0, 3);
      const fs = msg ? parseFloat(getComputedStyle(msg).fontSize) : 0;
      return { lang: html.lang, dir: html.dir, msg: msg ? msg.textContent.trim() : '', fontSize: fs,
        box: r && { top: r.top, bottom: r.bottom, left: r.left, right: r.right }, overflowX: html.scrollWidth > innerWidth + 2,
        text, letterWraps, spaced, title: document.title };
    });
    res.ms = Date.now() - t0;
    res.title = info.title;
    res.message = info.msg.slice(0, 140);
    if (info.lang !== 'ar' || info.dir !== 'rtl') res.problems.push(`lang/dir ${info.lang}/${info.dir}`);
    if (!seenEnd) res.problems.push('ending (signature) not reached');
    if (d.kind === 'world') {
      if ((info.msg.match(AR) || []).length < 12) res.problems.push('message missing or too short');
      if (info.box && (info.box.top < -2 || info.box.bottom > 846 || info.box.left < -2 || info.box.right > 392)) res.problems.push(`message box outside screen ${JSON.stringify(info.box)}`);
      if (info.fontSize && info.fontSize < 15) res.problems.push(`message font ${info.fontSize}px`);
    }
    const latin = info.text.replace(/https?:\S+/g, '').match(/[A-Za-z]{2,}/g);
    if (latin) res.problems.push(`latin text: ${[...new Set(latin)].slice(0, 5).join(' ')}`);
    if (/\{[a-z]+\}|undefined|NaN|\bnull\b|TODO|lorem/i.test(info.text)) res.problems.push('placeholder text on page');
    if (info.letterWraps) res.problems.push(`arabic split into letters (${info.letterWraps})`);
    if (info.spaced.length) res.problems.push(`letter-spacing on arabic: ${info.spaced.join(',')}`);
    if (info.overflowX) res.problems.push('horizontal overflow');
  } catch (e) {
    res.problems.push(`exception ${String(e).slice(0, 160)}`);
  }
  res.errors = errors.slice(0, 5);
  res.failed = [...new Set(failed)].slice(0, 5);
  if (errors.length) res.problems.push(`js errors: ${errors[0]}`);
  if (failed.length) res.problems.push(`failed requests: ${res.failed.join(' ')}`);
  res.ok = res.problems.length === 0;
  await page.close();
  return res;
}

const queue = [...picks];
const results = [];
let done = 0;
async function worker() {
  while (queue.length) {
    const d = queue.shift();
    const r = await check(d);
    results.push(r);
    done++;
    if (!r.ok || done % 25 === 0) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${String(done).padStart(3)}/${picks.length} ${d.slug.padEnd(22)} ${r.problems.join(' | ').slice(0, 220)}`);
  }
}
await Promise.all(Array.from({ length: WORKERS }, worker));
await browser.close();
if (server) server.kill();
results.sort((a, b) => a.index - b.index);
const out = path.join(shots, LIVE ? 'qa_live.json' : 'qa_all.json');
const prev = fs.existsSync(out) && named.length ? JSON.parse(fs.readFileSync(out, 'utf8')).results : [];
const merged = named.length ? [...prev.filter((p) => !named.includes(p.slug)), ...results].sort((a, b) => a.index - b.index) : results;
fs.writeFileSync(out, JSON.stringify({ generated: new Date().toISOString(), target: LIVE ? manifest.baseUrl : 'local dist/', viewport: '390x844 mobile touch', checked: merged.length, ok: merged.filter((r) => r.ok).length, results: merged }, null, 1));
const bad = results.filter((r) => !r.ok);
console.log(`${results.length - bad.length}/${results.length} passed`);
process.exit(bad.length ? 1 : 0);
