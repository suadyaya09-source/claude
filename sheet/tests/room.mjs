// the reader's room once the reader is home, and the little sheet with its dot
import { open, shot, stroke, tap, sleep, waitFor, state } from './lib.mjs';
const shape = process.argv[2] || 'rect';
const T = await open('phone', { dpr: 2 });
const shapes = {
  rect: [[90, 300], [320, 300], [320, 620], [90, 620], [92, 304]],
  hex: Array.from({ length: 7 }, (_, i) => [200 + 150 * Math.cos(i * Math.PI / 3 + 0.2), 450 + 150 * Math.sin(i * Math.PI / 3 + 0.2)]),
};
await sleep(800);
await stroke(T, shapes[shape], { tremor: 0.5 });
await waitFor(T, () => window.__app.sheet.door && window.__app.sheet.door.touchable && window.__app.world.M, null, 25000);
let s = await state(T);
await T.page.evaluate(() => { window.__app.clock.paused = true; });
await tap(T, s.door.q.x, s.door.q.y);
const step = (ms, f) => T.page.evaluate(([ms, f]) => window.__app.step(ms, f), [ms, f]);
await step(2800, 20); await step(9000, 40);
await shot(T, `m-${shape}-0-landed`);
await T.page.evaluate(() => { const w = window.__app.world, M = w.M; M.windows.push({ c: M.mark.c, w: M.mark.w, v0: M.mark.v0, v1: M.mark.v1 }); w.rebuild(); w.sunShown = true; M.time = M.mark.t + 10; });
for (let i = 0; i < 14; i++) await step(3000, 12);
s = await state(T);
console.log('reader', s.world.reader, 'home', s.model.readerHome);
// in the room doorway, looking at the desk
await T.page.evaluate(() => {
  const w = window.__app.world, M = w.M;
  const p0 = M.part && !M.part.gone ? { x: M.part.door.c.x + M.part.n.x * 0.7, y: M.part.door.c.y + M.part.n.y * 0.7 } : { x: M.chair.x + 2, y: M.chair.y };
  w.player.pos = p0; w._eyeY = 1.58;
  w.player.yaw = Math.atan2(-(M.desk.x - p0.x), -(M.desk.y - p0.y)); w.player.pitch = -0.12;
});
await step(1500, 10);
await shot(T, `m-${shape}-1-room`);
// at the desk, looking down at the sheet
await T.page.evaluate(() => {
  const w = window.__app.world, M = w.M, d = M.desk;
  const p = { x: M.sheetSpot.x + d.n.x * 0.8 + d.d.x * 0.2, y: M.sheetSpot.y + d.n.y * 0.8 + d.d.y * 0.2 };
  w.player.pos = p; w.player.yaw = Math.atan2(-(M.sheetSpot.x - p.x), -(M.sheetSpot.y - p.y)); w.player.pitch = -0.85;
});
await step(3000, 10);
await shot(T, `m-${shape}-2-desk`);
await T.page.evaluate(() => { const w = window.__app.world; w.player.pos = { x: w.player.pos.x + 0.25, y: w.player.pos.y }; });
await step(1200, 6);
await shot(T, `m-${shape}-3-desk-moved`);
console.log(T.errors.filter((e) => !/GPU stall/.test(e)).join('\n'));
await T.browser.close();
