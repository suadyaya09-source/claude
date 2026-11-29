import { open, shot, stroke, tap, sleep, waitFor, state } from './lib.mjs';
const shape = process.argv[2] || 'L';
const T = await open('phone');
const shapes = {
  rect: [[90, 300], [320, 300], [320, 620], [90, 620], [92, 304]],
  L: [[70, 250], [200, 250], [200, 480], [340, 480], [340, 640], [70, 640], [72, 254]],
};
await sleep(800);
await stroke(T, shapes[shape], { tremor: 0.5 });
await waitFor(T, () => window.__app.sheet.door && window.__app.sheet.door.touchable && window.__app.world.M, null, 25000);
let s = await state(T);
await T.page.evaluate(() => { window.__app.clock.paused = true; });
await tap(T, s.door.q.x, s.door.q.y);
const step = (ms, f) => T.page.evaluate(([ms, f]) => window.__app.step(ms, f), [ms, f]);
await step(2800, 20); await step(9000, 40);
const info = await T.page.evaluate(() => {
  const w = window.__app.world, M = w.M;
  w.mode = 'plancheck'; w.ceiling(0);
  w.setCam(new (w.camera.position.constructor)(0, 48, 0.5), 0, -Math.PI / 2, 40);
  // count triangles per group
  const g = w.house.walls.geometry;
  return { groups: g.groups.map((q) => [q.start, q.count, q.materialIndex]), edges: M.edges.map((e) => ({ L: +e.L.toFixed(2), uIn: [+e.uIn0.toFixed(2), +e.uIn1.toFixed(2)], uOut: [+e.uOut0.toFixed(2), +e.uOut1.toFixed(2)], ops: (e.ops || []).length })) };
});
console.log(JSON.stringify(info));
await step(60, 2);
await shot(T, `ab-${shape}`);
await T.browser.close();
