import { open, shot, stroke, tap, sleep, waitFor, state } from './lib.mjs';
const shape = process.argv[2] || 'rect';
const T = await open(process.env.KIND || 'phone');
await sleep(1200);
const shapes = {
  rect: [[90, 300], [320, 300], [320, 620], [90, 620], [92, 304]],
  L: [[70, 250], [200, 250], [200, 480], [340, 480], [340, 640], [70, 640], [72, 254]],
};
await stroke(T, shapes[shape], { tremor: 0.5 });
await waitFor(T, () => window.__app.sheet.door && window.__app.sheet.door.touchable && window.__app.world.M, null, 25000);
await sleep(1500);
const s = await state(T);
await T.page.evaluate(() => { window.__app.clock.paused = true; });
await tap(T, s.door.q.x, s.door.q.y);
await sleep(100);
const step = (ms, f) => T.page.evaluate(([ms, f]) => window.__app.step(ms, f), [ms, f]);
await step(2000, 40);
await shot(T, `d-${shape}-00`);
await step(60, 2); await sleep(50);
await shot(T, `d-${shape}-01`);
for (let i = 2; i <= 14; i++) { await step(380, 4); await sleep(30); await shot(T, `d-${shape}-${String(i).padStart(2, '0')}`); }
await step(3000, 30);
await shot(T, `d-${shape}-20`);
console.log(JSON.stringify(await state(T)));
console.log(T.errors.filter((e) => !/GPU stall/.test(e)).join('\n'));
await T.browser.close();
