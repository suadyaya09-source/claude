import { open, shot, stroke, tap, sleep, waitFor, state } from './lib.mjs';
const T = await open('phone');
await sleep(800);
await stroke(T, [[90, 300], [320, 300], [320, 620], [90, 620], [92, 304]], { tremor: 0.5 });
await waitFor(T, () => window.__app.sheet.door && window.__app.sheet.door.touchable && window.__app.world.M, null, 25000);
let s = await state(T);
await T.page.evaluate(() => { window.__app.clock.paused = true; });
await tap(T, s.door.q.x, s.door.q.y);
const step = (ms, f) => T.page.evaluate(([ms, f]) => window.__app.step(ms, f), [ms, f]);
await step(2100, 20); await step(5000, 30); await step(4000, 10);
const out = await T.page.evaluate(() => {
  const w = window.__app.world, M = w.M;
  const mk = M.mark;
  M.windows.push({ c: mk.c, w: mk.w, v0: mk.v0, v1: mk.v1 });
  w.rebuild();
  const res = [];
  const book = w.reader.book;
  const bp = book.getWorldPosition(new (book.position.constructor)());
  const pages = book.userData.pages.map((p) => { const v = new (book.position.constructor)(); p.getWorldPosition(v); return [v.x.toFixed(2), v.y.toFixed(2), v.z.toFixed(2)]; });
  const E = M.E;
  const hit = M.edgeAt(mk.c, 0.1, 0.1);
  for (let t = M.t0; t <= M.tMax; t += 3) {
    M.time = t; w.updateSun(true);
    w.lit = 0; w._checkLight(0.016);
    const s = M.sun().dir;
    const P = { x: bp.x, y: bp.y, z: bp.z };
    const q = M._toWall(E, P, s);
    res.push([Math.round(t), w.pageLit, q && q.u.toFixed(2), q && q.v.toFixed(2)]);
  }
  return { res, mark: { u: hit.u, w: mk.w, v0: mk.v0, v1: mk.v1, t: mk.t }, book: [bp.x, bp.y, bp.z], pages, bookPoint: M.bookPoint(), state: w.reader.state };
});
console.log(JSON.stringify(out.mark), JSON.stringify(out.book), JSON.stringify(out.pages), JSON.stringify(out.bookPoint), out.state);
for (const r of out.res) console.log(r.join(' '));
await T.browser.close();
