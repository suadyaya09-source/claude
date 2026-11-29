// mouse and keyboard on a laptop screen
import { open, shot, stroke, tap, sleep, waitFor, state, holdDrag } from './lib.mjs';
const T = await open('laptop');
await sleep(900);
await shot(T, 'l-0-blank');
await stroke(T, [[300, 180], [880, 170], [890, 420], [640, 430], [650, 650], [310, 660], [302, 184]], { tremor: 0.8, step: 8, dt: 6 });
await waitFor(T, () => window.__app.sheet.door && window.__app.sheet.door.touchable && window.__app.world.M, null, 25000);
await sleep(1200);
await shot(T, 'l-1-knock');
let s = await state(T);
console.log('poly', JSON.stringify(s.poly), 'm', s.model.m);
await T.page.evaluate(() => { window.__app.clock.scale = 1; });
await tap(T, s.door.q.x, s.door.q.y);
await waitFor(T, () => window.__app.world.mode === 'inside', null, 120000);
await sleep(2500);
await shot(T, 'l-2-landed');
// look around with the mouse
await T.page.mouse.move(640, 400); await T.page.mouse.down(); await T.page.mouse.move(460, 420, { steps: 10 }); await T.page.mouse.up();
await sleep(400);
await shot(T, 'l-3-looked');
// walk with the keyboard
await T.page.keyboard.down('w'); await sleep(1500); await T.page.keyboard.up('w');
s = await state(T);
console.log('after W', JSON.stringify(s.world.player), 'steps', s.model.footsteps);
// face a wall that is not the marked one and hold, then draw a window there
const target = await T.page.evaluate(() => {
  const w = window.__app.world, M = w.M;
  // the edge facing most to the south, other than the corridor wall
  let best = null;
  for (const e of M.edges) { if (e === M.E || e.L < 3) continue; const s = -e.nIn.y; if (!best || s > best.s) best = { e, s }; }
  const e = best.e;
  // a stretch of that wall with nothing in it
  const ops = M.openingsOn(e);
  let u = (e.u0 + e.u1) / 2, bestGap = -1;
  for (let q = e.u0 + 0.9; q <= e.u1 - 0.9; q += 0.1) { const gap = Math.min(...ops.map((o) => Math.max(o.u0 - q, q - o.u1)), 99); if (gap > bestGap) { bestGap = gap; u = q; } }
  const p = { x: e.a.x + e.d.x * u + e.nIn.x * 2.2, y: e.a.y + e.d.y * u + e.nIn.y * 2.2 };
  w.player.pos = p; w.player.yaw = Math.atan2(e.nIn.x, e.nIn.y); w.player.pitch = 0.1; w.player.path = null;
  return { u };
});
await sleep(600);
await shot(T, 'l-4-wall');
await holdDrag(T, [[560, 330], [720, 330], [720, 500], [560, 500], [560, 335]], 1400);
await sleep(1500);
await shot(T, 'l-5-cut-elsewhere');
s = await state(T);
console.log('windows', s.model.windows, 'sun shown', s.world.sunShown);
// drag the sun
const g = await T.page.evaluate(() => { const w = window.__app.world, g = w.sunGeom(), M = w.M; return { x: g.X(M.time), y: g.Y(M.time) }; });
await T.page.mouse.move(g.x, g.y); await T.page.mouse.down(); await T.page.mouse.move(g.x - 120, g.y + 10, { steps: 20 }); await T.page.mouse.up();
await sleep(800);
await shot(T, 'l-6-sun');
s = await state(T);
console.log('time', s.model.time.toFixed(1), 't0', s.model.t0.toFixed(1));
// slide the new window up
const wv = await T.page.evaluate(() => { const w = window.__app.world, M = w.M; const win = M.windows[M.windows.length - 1]; return { v0: win.v0, c: win.c }; });
const pc = await T.page.evaluate(([c]) => window.__app.world.project(c.x, 1.0, c.y), [wv.c]);
await T.page.mouse.move(pc.x, pc.y); await T.page.mouse.down(); await T.page.mouse.move(pc.x, pc.y - 90, { steps: 15 }); await T.page.mouse.up();
await sleep(800);
const wv2 = await T.page.evaluate(() => { const w = window.__app.world, M = w.M; return M.windows[M.windows.length - 1].v0; });
console.log('window sill', wv.v0.toFixed(2), '->', wv2.toFixed(2));
await shot(T, 'l-7-slid');
console.log(T.errors.filter((e) => !/GPU stall/.test(e)).join('\n'));
await T.browser.close();
