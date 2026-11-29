// the light on the page, seen over the reader's shoulder
import { open, shot, stroke, tap, sleep, waitFor, state } from './lib.mjs';
const shape = process.argv[2] || 'rect';
const T = await open('phone', { dpr: 2 });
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
await step(2100, 20); await step(5000, 30); await step(4000, 10);
const times = await T.page.evaluate(() => { const w = window.__app.world, M = w.M; M.windows.push({ c: M.mark.c, w: M.mark.w, v0: M.mark.v0, v1: M.mark.v1 }); w.rebuild(); w.sunShown = true; return { t0: M.t0, mt: M.mark.t }; });
const view = async (name, t) => {
  await T.page.evaluate(([t]) => {
    const w = window.__app.world, M = w.M, E = M.E, c = M.chair;
    M.time = t;
    const f = { x: Math.sin(c.rot), y: Math.cos(c.rot) }, r = { x: -f.y, y: f.x };
    const p = { x: c.x - f.x * 0.55 + r.x * 0.55, y: c.y - f.y * 0.55 + r.y * 0.55 };
    w.player.pos = p; w._eyeY = 1.75;
    const b = { x: c.x + f.x * 0.4, y: c.y + f.y * 0.4 };
    w.player.yaw = Math.atan2(-(b.x - p.x), -(b.y - p.y)); w.player.pitch = -0.72;
    w.lit = -100; // keep the reader still for the picture
  }, [t]);
  await step(60, 2);
  await shot(T, `p-${shape}-${name}`);
};
await view('a-now', times.t0);
await view('b-closer', times.mt - 14);
await view('c-lit', times.mt + 6);
// and the corridor at the lit moment, from the door end
await T.page.evaluate(() => { const w = window.__app.world, M = w.M, E = M.E, c = M.chair; const p = { x: c.x - E.d.x * 3 + E.nIn.x * 0.2, y: c.y - E.d.y * 3 + E.nIn.y * 0.2 }; w.player.pos = p; w._eyeY = 1.58; w.player.yaw = Math.atan2(-(c.x - p.x), -(c.y - p.y)) + 0.3; w.player.pitch = -0.2; });
await step(60, 2);
await shot(T, `p-${shape}-d-corridor`);
await T.browser.close();
