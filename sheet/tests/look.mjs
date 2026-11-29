// put the camera anywhere inside and look; used while tuning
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
const views = JSON.parse(process.argv[3] || '[]');
// each view: [uAlongE, offFromWall, height, yawRelToN(deg), pitch(deg), name]
for (const [u, off, y, yawDeg, pitchDeg, name] of views) {
  await T.page.evaluate(([u, off, y, yawDeg, pitchDeg]) => {
    const w = window.__app.world, E = w.M.E;
    const p = { x: E.a.x + E.d.x * u + E.nIn.x * off, y: E.a.y + E.d.y * u + E.nIn.y * off };
    const base = Math.atan2(-E.nIn.x, -E.nIn.y);
    w.player.pos = p; w.player.yaw = base + yawDeg * Math.PI / 180; w.player.pitch = pitchDeg * Math.PI / 180;
    w._eyeY = y;
  }, [u, off, y, yawDeg, pitchDeg]);
  await step(50, 1); await sleep(50);
  await shot(T, `look-${shape}-${name}`);
}
console.log(T.errors.filter((e) => !/GPU stall/.test(e)).join('\n'));
await T.browser.close();
