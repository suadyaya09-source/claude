import { open, shot, stroke, tap, sleep, waitFor, state } from './lib.mjs';
const shape = process.argv[2] || 'rect';
const T = await open(process.env.KIND || 'phone');
await sleep(1000);
const shapes = {
  rect: [[90, 300], [320, 300], [320, 620], [90, 620], [92, 304]],
  L: [[70, 250], [200, 250], [200, 480], [340, 480], [340, 640], [70, 640], [72, 254]],
};
await stroke(T, shapes[shape], { tremor: 0.5 });
await waitFor(T, () => window.__app.sheet.door && window.__app.sheet.door.touchable && window.__app.world.M, null, 25000);
await sleep(800);
let s = await state(T);
await T.page.evaluate(() => { window.__app.clock.paused = true; });
await tap(T, s.door.q.x, s.door.q.y);
const step = (ms, f) => T.page.evaluate(([ms, f]) => window.__app.step(ms, f), [ms, f]);
await step(2100, 20); await step(5000, 30); await step(4000, 10);
// stand near the reader, look at the wall with the mark, then at the partition
const info = await T.page.evaluate(() => {
  const w = window.__app.world, M = w.M, E = M.E;
  const ch = M.chair;
  const mk = M.mark, vent = M.vent;
  const u = (c) => (c.x - E.a.x) * E.d.x + (c.y - E.a.y) * E.d.y;
  return { E: { a: E.a, d: E.d, n: E.nIn, L: E.L }, chair: ch, mark: mk && { u: u(mk.c), v0: mk.v0, v1: mk.v1, t: mk.t }, vent: vent && { u: u(vent.c), v: vent.v }, t0: M.t0, sunset: M.sunset, sun: M.sun(), corr: M.corr, wc: M.wc };
});
console.log(JSON.stringify(info));
const place = (x, z, yaw, pitch) => T.page.evaluate(([x, z, yaw, pitch]) => { const w = window.__app.world; w.player.pos = { x, y: z }; w.player.yaw = yaw; w.player.pitch = pitch; }, [x, z, yaw, pitch]);
const E = info.E;
// point 3 m back along the corridor from the chair, in the middle
const back = { x: info.chair.x - E.d.x * 3.2 + E.n.x * 0.2, z: info.chair.y - E.d.y * 3.2 + E.n.y * 0.2 };
const look = (tx, tz) => Math.atan2(-(tx - back.x), -(tz - back.z));
await place(back.x, back.z, look(info.chair.x, info.chair.y), 0.05); await step(100, 2);
await shot(T, `i-${shape}-reader`);
// face the marked wall
const mp = { x: E.a.x + E.d.x * info.mark.u, z: E.a.y + E.d.y * info.mark.u };
await place(mp.x + E.n.x * 2.0, mp.z + E.n.y * 2.0, Math.atan2(E.n.x, E.n.y), 0.12); await step(100, 2);
await shot(T, `i-${shape}-mark`);
// face the partition, above the reader
await place(info.chair.x - E.n.x * 0.2 - E.d.x * 1.6, info.chair.y - E.n.y * 0.2 - E.d.y * 1.6, Math.atan2(-E.n.x, -E.n.y) - 0.6, 0.35); await step(100, 2);
await shot(T, `i-${shape}-partition`);
console.log(T.errors.filter((e) => !/GPU stall/.test(e)).join('\n'));
await T.browser.close();
