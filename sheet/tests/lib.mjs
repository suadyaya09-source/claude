// Shared helpers for driving the page like a hand would.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_PATH || '/opt/node-tools/node_modules/playwright/index.js');
import { mkdirSync } from 'node:fs';

export const URL = process.env.SHEET_URL || 'http://localhost:8765/index.html?test=1';
export const OUT = process.env.SHEET_OUT || '/tmp/claude-0/-home-user-claude/31962665-8150-5b61-a247-dad9169ab059/scratchpad/shots';
mkdirSync(OUT, { recursive: true });

export async function open(kind = 'phone', opts = {}) {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const phone = { viewport: { width: 402, height: 874 }, deviceScaleFactor: opts.dpr || 1, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' };
  const laptop = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: opts.dpr || 1 };
  const narrow = { viewport: { width: 360, height: 740 }, deviceScaleFactor: opts.dpr || 1, isMobile: true, hasTouch: true };
  const ctx = await browser.newContext(kind === 'phone' ? phone : kind === 'narrow' ? narrow : laptop);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
  await page.goto(opts.url || URL);
  await page.waitForFunction(() => window.__app && window.__app.world, null, { timeout: 30000 });
  const cdp = kind === 'laptop' ? null : await ctx.newCDPSession(page);
  return { browser, ctx, page, cdp, errors, kind };
}

export async function shot(T, name) {
  const p = `${OUT}/${name}.png`;
  await T.page.screenshot({ path: p });
  return p;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export { sleep };

// a stroke through points, with a little tremor if asked
export async function stroke(T, pts, { step = 6, tremor = 0, dt = 8 } = {}) {
  const dense = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 0; k < n; k++) dense.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  dense.push(pts[pts.length - 1]);
  const j = (v, i) => v + (tremor ? Math.sin(i * 1.7) * tremor + Math.sin(i * 0.37) * tremor * 0.8 : 0);
  if (T.cdp) {
    await T.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: dense[0][0], y: dense[0][1] }] });
    for (let i = 1; i < dense.length; i++) {
      await T.cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: j(dense[i][0], i), y: j(dense[i][1], i + 3) }] });
      if (dt) await sleep(dt);
    }
    await T.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await T.page.mouse.move(dense[0][0], dense[0][1]);
    await T.page.mouse.down();
    for (let i = 1; i < dense.length; i++) { await T.page.mouse.move(j(dense[i][0], i), j(dense[i][1], i + 3)); if (dt) await sleep(dt); }
    await T.page.mouse.up();
  }
}

export async function tap(T, x, y) {
  if (T.cdp) {
    await T.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await sleep(60);
    await T.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await T.page.mouse.move(x, y); await T.page.mouse.down(); await sleep(60); await T.page.mouse.up();
  }
}

export async function drag(T, x0, y0, x1, y1, n = 12, hold = 0) {
  await stroke(T, [[x0, y0], [x1, y1]], { step: Math.max(2, Math.hypot(x1 - x0, y1 - y0) / n), dt: 16, ...(hold ? {} : {}) });
}

export async function holdDrag(T, pts, holdMs = 450) {
  const [x0, y0] = pts[0];
  if (T.cdp) {
    await T.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
    await sleep(holdMs);
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
      const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 5));
      for (let k = 1; k <= n; k++) { await T.cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: ax + ((bx - ax) * k) / n, y: ay + ((by - ay) * k) / n }] }); await sleep(12); }
    }
    await T.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await T.page.mouse.move(x0, y0); await T.page.mouse.down(); await sleep(holdMs);
    for (let i = 1; i < pts.length; i++) await T.page.mouse.move(pts[i][0], pts[i][1], { steps: 12 });
    await T.page.mouse.up();
  }
}

export async function waitFor(T, fn, arg, timeout = 30000) {
  return T.page.waitForFunction(fn, arg, { timeout, polling: 100 });
}

export const state = (T) => T.page.evaluate(() => {
  const a = window.__app, s = a.sheet, w = a.world, M = a.model;
  return {
    busy: a.busy, entered: s.entered, hasLoop: !!s.loop, cross: s.cross && s.cross.p, poly: s.poly && s.poly.map((p) => [Math.round(p.x), Math.round(p.y)]),
    door: s.door && { q: s.door.q, touchable: s.door.touchable, state: s.door.state },
    fig: { mode: s.fig.mode, x: Math.round(s.fig.x), y: Math.round(s.fig.y), visible: s.fig.visible },
    world: w && { mode: w.mode, player: w.player && w.player.pos, yaw: w.player.yaw, lit: w.lit, pageLit: w.pageLit, reader: w.reader && w.reader.state, sunShown: w.sunShown },
    model: M && { m: M.m, verts: M.poly.length, windows: M.windows.length, time: M.time, t0: M.t0, mark: M.mark && { u: 0, v0: M.mark.v0, v1: M.mark.v1, t: M.mark.t }, part: !!M.part, readerHome: M.readerHome, footsteps: M.footsteps.length, area: Math.abs(M.poly.reduce((s, p, i, P) => s + p.x * P[(i + 1) % P.length].y - P[(i + 1) % P.length].x * p.y, 0) / 2) },
  };
});
