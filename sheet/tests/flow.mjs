// the whole story on one drawing: knock, descend, cut, slide, sun, the reader goes home, the sheet, back up
import { open, shot, stroke, tap, sleep, waitFor, state, holdDrag, drag } from './lib.mjs';
const shape = process.argv[2] || 'rect';
const kind = process.env.KIND || 'phone';
const T = await open(kind);
const W0 = kind === 'laptop' ? 1280 : 402, H0 = kind === 'laptop' ? 800 : 874;
const sx = W0 / 402, sy = H0 / 874;
const shapes = {
  rect: [[90, 300], [320, 300], [320, 620], [90, 620], [92, 304]],
  L: [[70, 250], [200, 250], [200, 480], [340, 480], [340, 640], [70, 640], [72, 254]],
  wide: [[40, 380], [360, 380], [362, 560], [40, 562], [42, 384]],
};
await sleep(800);
await stroke(T, shapes[shape].map(([x, y]) => [x * sx, y * sy]), { tremor: 0.5 });
await waitFor(T, () => window.__app.sheet.door && window.__app.sheet.door.touchable && window.__app.world.M, null, 25000);
await sleep(600);
let s = await state(T);
await T.page.evaluate(() => { window.__app.clock.paused = true; });
await tap(T, s.door.q.x, s.door.q.y);
const step = (ms, f) => T.page.evaluate(([ms, f]) => window.__app.step(ms, f), [ms, f]);
await step(2100, 20); await step(5000, 30); await step(4000, 10);
await shot(T, `f-${shape}-1-landed`);
// walk toward the mark by tapping the floor in front of it
const info = await T.page.evaluate(() => {
  const w = window.__app.world, M = w.M, E = M.E, mk = M.mark;
  const h = M.edgeAt(mk.c, 0.1, 0.1);
  return { E: { a: E.a, d: E.d, n: E.nIn }, u: h.u, mk: { w: mk.w, v0: mk.v0, v1: mk.v1 } };
});
const E = info.E;
const P = (u, off) => ({ x: E.a.x + E.d.x * u + E.n.x * off, y: E.a.y + E.d.y * u + E.n.y * off });
// face the marked wall from 1.6 m
const stand = P(info.u - 0.9, 1.75);
await T.page.evaluate(([p, E]) => { const w = window.__app.world; w.player.pos = p; w.player.yaw = Math.atan2(E.n.x, E.n.y) - 0.35; w.player.pitch = 0.05; }, [stand, E]);
await step(100, 2);
await shot(T, `f-${shape}-2-facing-mark`);
// trace the mark on the wall
const corners = [[info.u - info.mk.w / 2 - 0.02, info.mk.v1 + 0.02], [info.u + info.mk.w / 2 + 0.02, info.mk.v1 + 0.02], [info.u + info.mk.w / 2 + 0.02, info.mk.v0 - 0.02], [info.u - info.mk.w / 2 - 0.02, info.mk.v0 - 0.02], [info.u - info.mk.w / 2 - 0.02, info.mk.v1 + 0.02]];
const scr = [];
for (const [u, v] of corners) {
  const q = P(u, 0.18);
  scr.push(await T.page.evaluate(([x, y, z]) => window.__app.world.project(x, y, z), [q.x, v, q.y]));
}
console.log('mark on screen', JSON.stringify(scr.map((p) => [Math.round(p.x), Math.round(p.y)])));
await T.page.evaluate(() => { window.__app.clock.paused = false; });
await holdDrag(T, scr.map((p) => [p.x, p.y]), 80);
await sleep(1500);
await shot(T, `f-${shape}-3-cut`);
s = await state(T);
console.log('after cut', JSON.stringify(s.model), JSON.stringify(s.world));
// scrub the sun later in one slow drag, until the reader stirs
const g = await T.page.evaluate(() => { const w = window.__app.world, g = w.sunGeom(), M = w.M; return { x: g.X(M.time), y: g.Y(M.time), xL: g.xL, xR: g.xR, tx: g.X(M.mark.t + 8), ty: g.Y(M.mark.t + 8) }; });
console.log('sun from', Math.round(g.x), 'to', Math.round(g.tx));
await T.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: g.x, y: g.y }] });
for (let x = g.x; x >= g.tx; x -= 3) {
  await T.cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: g.y + (g.ty - g.y) * (g.x - x) / Math.max(1, g.x - g.tx) }] });
  await sleep(60);
}
await sleep(400);
await shot(T, `f-${shape}-4a-lit`);
await waitFor(T, () => window.__app.world.reader.state !== 'reading', null, 30000).catch(() => {});
await T.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await shot(T, `f-${shape}-4-sun`);
await sleep(1500);
s = await state(T);
console.log('reader', s.world.reader);
// watch the reader go home
await T.page.evaluate(() => { window.__app.clock.paused = true; });
for (let i = 0; i < 6; i++) { await step(4000, 40); await shot(T, `f-${shape}-5-home-${i}`); }
s = await state(T);
console.log('after', s.world.reader, s.model.readerHome);
console.log(T.errors.filter((e) => !/GPU stall/.test(e)).join('\n'));
await T.browser.close();
