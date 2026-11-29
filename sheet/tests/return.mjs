// the end: the sheet on the desk, back up to the plan, redraw a wall, go down again
import { open, shot, stroke, tap, sleep, waitFor, state } from './lib.mjs';
const shape = process.argv[2] || 'rect';
const kind = process.env.KIND || 'phone';
const T = await open(kind);
const shapes = {
  rect: { pts: [[90, 300], [320, 300], [320, 620], [90, 620], [92, 304]], redraw: [[320, 360], [372, 380], [372, 560], [320, 580]] },
  L: { pts: [[70, 250], [200, 250], [200, 480], [340, 480], [340, 640], [70, 640], [72, 254]], redraw: [[200, 300], [250, 300], [252, 480]] },
};
const S = shapes[shape];
const sx = kind === 'laptop' ? 1280 / 402 : 1, sy = kind === 'laptop' ? 800 / 874 : 1;
const sc = (pts) => pts.map(([x, y]) => [x * sx, y * sy]);
await sleep(800);
await stroke(T, sc(S.pts), { tremor: 0.5 });
await waitFor(T, () => window.__app.sheet.door && window.__app.sheet.door.touchable && window.__app.world.M, null, 25000);
let s = await state(T);
await T.page.evaluate(() => { window.__app.clock.paused = true; });
await tap(T, s.door.q.x, s.door.q.y);
const step = (ms, f) => T.page.evaluate(([ms, f]) => window.__app.step(ms, f), [ms, f]);
await step(2100, 20); await step(5000, 30); await step(4000, 10);
// a window where the mark is, the sun a little later: the reader goes home
await T.page.evaluate(() => { const w = window.__app.world, M = w.M; M.windows.push({ c: M.mark.c, w: M.mark.w, v0: M.mark.v0, v1: M.mark.v1 }); w.rebuild(); w.sunShown = true; M.time = M.mark.t + 12; });
await T.page.evaluate(() => { const w = window.__app.world, M = w.M, E = M.E, c = M.chair; const p = { x: c.x - E.d.x * 2.6 + E.nIn.x * 0.4, y: c.y - E.d.y * 2.6 + E.nIn.y * 0.4 }; w.player.pos = p; const dx = c.x - p.x, dz = c.y - p.y; w.player.yaw = Math.atan2(-dx, -dz) + 0.25; w.player.pitch = -0.22; });
for (let i = 0; i < 12; i++) { await step(3000, 15); await shot(T, `r-${shape}-0-reader-${String(i).padStart(2, '0')}`); }
s = await state(T);
console.log('reader', s.world.reader, 'home', s.model.readerHome);
// walk to the desk with a few taps on the floor (the real path finder), then look at the sheet
const deskInfo = await T.page.evaluate(() => { const M = window.__app.world.M; return { spot: M.sheetSpot, d: M.desk.d, n: M.desk.n, D: M.desk.D }; });
const stand = { x: deskInfo.spot.x + deskInfo.n.x * (deskInfo.D / 2 + 0.55), y: deskInfo.spot.y + deskInfo.n.y * (deskInfo.D / 2 + 0.55) };
const found = await T.page.evaluate(([st]) => { const w = window.__app.world; const p = w.M.navNodes(0.24); const { findPath } = window.__geom || {}; w.player.path = null; return true; }, [stand]);
await T.page.evaluate(([st, dk]) => { const w = window.__app.world; w.tapWalk({ hit: { point: { x: st.x, y: 0, z: st.y }, face: null, object: w.house.floor } }); }, [stand, deskInfo]);
for (let i = 0; i < 20; i++) await step(1000, 10);
s = await state(T);
console.log('player after walking', JSON.stringify(s.world.player), 'target', JSON.stringify(stand), 'footsteps', s.model.footsteps);
await T.page.evaluate(([dk]) => { const w = window.__app.world; const p = w.player.pos; const dx = dk.spot.x - p.x, dz = dk.spot.y - p.y; w.player.yaw = Math.atan2(-dx, -dz); w.player.pitch = -0.75; }, [deskInfo]);
await step(100, 2);
await shot(T, `r-${shape}-1-desk`);
const sp = await T.page.evaluate(([dk]) => window.__app.world.project(dk.spot.x, 0.77, dk.spot.y), [deskInfo]);
await tap(T, sp.x, sp.y);
await sleep(200);
for (let i = 0; i < 6; i++) { await step(500, 6); await shot(T, `r-${shape}-2-lift-${i}`); }
await step(800, 8);
await shot(T, `r-${shape}-3-plan`);
await step(2500, 20);
await shot(T, `r-${shape}-3-plan-b`);
s = await state(T);
console.log('entered', s.entered, 'world', s.world.mode, 'fig', s.fig.mode);
// redraw one wall
await T.page.evaluate(() => { window.__app.clock.paused = false; });
const before = s.poly;
await stroke(T, sc(S.redraw), { tremor: 0.4 });
await sleep(800);
s = await state(T);
console.log('poly before', JSON.stringify(before), 'after', JSON.stringify(s.poly));
await shot(T, `r-${shape}-4-redrawn`);
await waitFor(T, () => window.__app.sheet.door.touchable, null, 30000).catch(() => console.log('door not touchable'));
await sleep(500);
await shot(T, `r-${shape}-5-figure-back`);
s = await state(T);
await T.page.evaluate(() => { window.__app.clock.paused = true; });
await tap(T, s.door.q.x, s.door.q.y);
await step(800, 8); await step(5000, 30); await step(4000, 10);
await shot(T, `r-${shape}-6-down-again`);
// look at the redrawn wall from inside
const view = await T.page.evaluate(() => {
  const w = window.__app.world, M = w.M;
  // the edge farthest east
  let best = null; for (const e of M.edges) { const mx = (e.a.x + e.b.x) / 2; if (!best || mx > best.mx) best = { e, mx }; }
  const e = best.e; const mid = { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 };
  w.player.pos = { x: mid.x + e.nIn.x * 3.2, y: mid.y + e.nIn.y * 3.2 }; w.player.yaw = Math.atan2(e.nIn.x, e.nIn.y); w.player.pitch = 0.05;
  return { verts: M.poly.length };
});
await step(100, 2);
await shot(T, `r-${shape}-7-new-wall`);
console.log('verts below', view.verts);
console.log(T.errors.filter((e) => !/GPU stall/.test(e)).join('\n'));
await T.browser.close();
