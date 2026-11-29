// one house, three looks: where you land, from above, and toward its inside corner
import { open, shot, stroke, tap, sleep, waitFor, state } from './lib.mjs';
const shape = process.argv[2] || 'L';
const kind = process.env.KIND || 'phone';
const T = await open(kind);
const shapes = {
  rect: [[90, 300], [320, 300], [320, 620], [90, 620], [92, 304]],
  L: [[70, 250], [200, 250], [200, 480], [340, 480], [340, 640], [70, 640], [72, 254]],
  strangeL: [[60, 200], [140, 205], [150, 560], [350, 548], [352, 640], [58, 655], [61, 204]],
  tri: [[200, 220], [360, 640], [40, 640], [198, 224]],
  wideL: [[200, 150], [700, 150], [700, 380], [520, 380], [520, 650], [200, 650], [203, 154]],
  hex: Array.from({ length: 7 }, (_, i) => [200 + 160 * Math.cos(i * Math.PI / 3 + 0.25), 460 + 160 * Math.sin(i * Math.PI / 3 + 0.25)]),
};
await sleep(800);
await stroke(T, shapes[shape], { tremor: 0.6 });
await sleep(300);
await shot(T, `t-${shape}-0-drawn`);
await waitFor(T, () => window.__app.sheet.door && window.__app.sheet.door.touchable && window.__app.world.M, null, 25000);
let s = await state(T);
await shot(T, `t-${shape}-1-knock`);
await T.page.evaluate(() => { window.__app.clock.paused = true; });
await tap(T, s.door.q.x, s.door.q.y);
const step = (ms, f) => T.page.evaluate(([ms, f]) => window.__app.step(ms, f), [ms, f]);
await step(2100, 20); await step(2000, 12);
await shot(T, `t-${shape}-2-descending`);
await step(3000, 20); await step(4000, 10);
await shot(T, `t-${shape}-3-landed`);
const info = await T.page.evaluate(() => {
  const w = window.__app.world, M = w.M;
  // the reflex corner, if any
  const P = M.poly, n = P.length; let reflex = null;
  for (let i = 0; i < n; i++) { const a = P[(i - 1 + n) % n], b = P[i], c = P[(i + 1) % n]; const cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x); if (cr < 0) reflex = { x: b.x, y: b.y, i }; }
  return { reflex, verts: n, part: !!M.part, poly: P.map((p) => [+p.x.toFixed(2), +p.y.toFixed(2)]) };
});
console.log(shape, JSON.stringify(info));
if (info.reflex) {
  // stand inside, facing the inside corner from 4 m away
  await T.page.evaluate(([r]) => {
    const w = window.__app.world, M = w.M; const P = M.poly, n = P.length;
    const a = P[(r.i - 1 + n) % n], c = P[(r.i + 1) % n];
    const bis = { x: (a.x - r.x) / Math.hypot(a.x - r.x, a.y - r.y) + (c.x - r.x) / Math.hypot(c.x - r.x, c.y - r.y), y: (a.y - r.y) / Math.hypot(a.x - r.x, a.y - r.y) + (c.y - r.y) / Math.hypot(c.x - r.x, c.y - r.y) };
    const L = Math.hypot(bis.x, bis.y); bis.x /= L; bis.y /= L;
    // the bisector of a reflex corner points outside; stand on the opposite side
    const p = { x: r.x - bis.x * 3.5, y: r.y - bis.y * 3.5 };
    w.player.pos = p; w.player.yaw = Math.atan2(-(r.x - p.x), -(r.y - p.y)); w.player.pitch = 0.08;
  }, [info.reflex]);
  await step(60, 2);
  await shot(T, `t-${shape}-4-corner`);
}
// from above, without the roof
await T.page.evaluate(() => {
  const w = window.__app.world, M = w.M;
  const c = M.poly.reduce((a, p) => ({ x: a.x + p.x / M.poly.length, y: a.y + p.y / M.poly.length }), { x: 0, y: 0 });
  w.mode = 'plancheck'; w.ceiling(0);
  w.setCam(new (w.camera.position.constructor)(c.x, 26, c.y), 0, -Math.PI / 2, 40);
});
await step(60, 2);
await shot(T, `t-${shape}-5-above`);
console.log(T.errors.filter((e) => !/GPU stall/.test(e)).join('\n'));
await T.browser.close();
