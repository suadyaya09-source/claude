// the two hinges: sheet -> 3D at the descent, desk sheet -> sheet at the lift; compare frames on each side
import { open, shot, stroke, tap, sleep, waitFor, state, OUT } from './lib.mjs';
const T = await open(process.env.KIND || 'phone');
await sleep(800);
await stroke(T, [[90, 300], [320, 300], [320, 620], [90, 620], [92, 304]], { tremor: 0.5 });
await waitFor(T, () => window.__app.sheet.door && window.__app.sheet.door.touchable && window.__app.world.M, null, 25000);
let s = await state(T);
await T.page.evaluate(() => { window.__app.clock.paused = true; });
await tap(T, s.door.q.x, s.door.q.y);
const step = (ms, f) => T.page.evaluate(([ms, f]) => window.__app.step(ms, f), [ms, f]);
// up to the instant of the descent
await step(2690, 30);
await shot(T, 's-a-before');
await step(20, 1); await step(40, 1);
await shot(T, 's-b-after');
await step(9000, 50);
// stand at the desk and lift
await T.page.evaluate(() => { const w = window.__app.world, M = w.M; M.readerHome = true; w._placeFurniture(); M.part.open = true; w.rebuild(); const d = M.desk; const p = { x: M.sheetSpot.x + d.n.x * 0.85, y: M.sheetSpot.y + d.n.y * 0.85 }; w.player.pos = p; w.player.yaw = Math.atan2(-(M.sheetSpot.x - p.x), -(M.sheetSpot.y - p.y)); w.player.pitch = -0.7; });
await step(100, 2);
await T.page.evaluate(() => window.__app.lift());
await step(2960, 40);
await shot(T, 's-c-lift-end');
await step(60, 2);
await shot(T, 's-d-plan');
await step(200, 4);
await shot(T, 's-e-plan-later');
await T.browser.close();
