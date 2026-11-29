import { open, shot, stroke, tap, sleep, waitFor, state } from './lib.mjs';
const T = await open('phone', { dpr: 1 });
await sleep(800);
await stroke(T, [[70, 250], [200, 250], [200, 480], [340, 480], [340, 640], [70, 640], [72, 254]], { tremor: 0.5 });
await waitFor(T, () => window.__app.sheet.door && window.__app.sheet.door.touchable && window.__app.world.M, null, 25000);
let s = await state(T);
await T.page.evaluate(() => { window.__app.clock.paused = true; });
await tap(T, s.door.q.x, s.door.q.y);
const step = (ms, f) => T.page.evaluate(([ms, f]) => window.__app.step(ms, f), [ms, f]);
await step(2800, 20); await step(9000, 40);
const n = await T.page.evaluate(() => window.__app.world.M.poly.length);
for (let i = 0; i < n; i++) {
  await T.page.evaluate(([i]) => {
    const w = window.__app.world, M = w.M, P = M.inner, N = P.length;
    const b = P[i], a = P[(i - 1 + N) % N], c = P[(i + 1) % N];
    const na = { x: a.x - b.x, y: a.y - b.y }, nc = { x: c.x - b.x, y: c.y - b.y };
    const la = Math.hypot(na.x, na.y), lc = Math.hypot(nc.x, nc.y);
    let bis = { x: na.x / la + nc.x / lc, y: na.y / la + nc.y / lc }; const L = Math.hypot(bis.x, bis.y); bis = { x: bis.x / L, y: bis.y / L };
    const cross = na.x * nc.y - na.y * nc.x;
    // keep the camera inside: the bisector points in at a convex corner, out at a reflex one
    const sgn = cross < 0 ? 1 : -1;
    const p = { x: b.x + bis.x * 2.2 * sgn, y: b.y + bis.y * 2.2 * sgn };
    w.player.pos = p; w.player.yaw = Math.atan2(-(b.x - p.x), -(b.y - p.y)); w.player.pitch = 0.05;
  }, [i]);
  await step(60, 2);
  await shot(T, `c-corner-${i}`);
}
await T.page.evaluate(() => { const w = window.__app.world; w.mode = 'plancheck'; w.ceiling(0); w.setCam(new (w.camera.position.constructor)(0, 48, 0.5), 0, -Math.PI / 2, 40); });
await step(60, 2);
await shot(T, 'c-above');
await T.browser.close();
