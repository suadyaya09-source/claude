// Pure geometry checks, no browser: shapes in, houses out.
import { loopToPolygon, area, isSimple, selfCrossings, resample, dist, pointInPoly, closestOnSeg } from '../src/geom.js';
import { Model } from '../src/model.js';

let fail = 0;
const ok = (c, msg) => { if (!c) { fail++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const dense = (pts, step = 3, tremor = 0, seed = 1) => {
  let s = seed; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; };
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const n = Math.max(1, Math.round(dist({ x: a[0], y: a[1] }, { x: b[0], y: b[1] }) / step));
    for (let k = 0; k < n; k++) out.push({ x: a[0] + ((b[0] - a[0]) * k) / n + r() * tremor, y: a[1] + ((b[1] - a[1]) * k) / n + r() * tremor });
  }
  return out;
};
const shapes = {
  rect: [[90, 300], [320, 300], [320, 620], [90, 620]],
  L: [[70, 250], [200, 250], [200, 480], [340, 480], [340, 640], [70, 640]],
  strangeL: [[60, 200], [140, 205], [150, 560], [350, 548], [352, 640], [58, 655]],
  U: [[60, 250], [340, 250], [340, 640], [250, 640], [250, 400], [150, 400], [150, 640], [60, 640]],
  tri: [[200, 220], [360, 640], [40, 640]],
  hex: Array.from({ length: 6 }, (_, i) => [200 + 140 * Math.cos(i * Math.PI / 3), 440 + 140 * Math.sin(i * Math.PI / 3)]),
  tiny: [[180, 400], [240, 400], [240, 470], [180, 470]],
  laptopWide: [[200, 200], [1000, 200], [1000, 600], [200, 600]],
};
for (const [name, P] of Object.entries(shapes)) {
  for (const tremor of [0, 3.5]) {
    const raw = dense(P, 3, tremor, 7);
    const poly = loopToPolygon(raw);
    ok(poly && isSimple(poly) && area(poly) > 0, `${name} tremor ${tremor}: polygon ${poly ? poly.length : 'none'} verts`);
    if (!poly) continue;
    if (['rect', 'L', 'strangeL', 'U', 'tri'].includes(name)) ok(poly.length === P.length, `${name} tremor ${tremor}: ${P.length} corners kept (got ${poly.length})`);
    // every drawn corner is within a few px of a polygon corner
    const worst = Math.max(...P.map(([x, y]) => Math.min(...poly.map((q) => dist(q, { x, y })))));
    if (name !== 'hex') ok(worst < 6 + tremor * 1.5, `${name} tremor ${tremor}: corners within ${worst.toFixed(1)} px`);
    const W = name === 'laptopWide' ? 1280 : 402, H = name === 'laptopWide' ? 800 : 874;
    const M = new Model(W, H);
    M.plan(poly);
    const inner = M.poly;
    const side = Math.sqrt(Math.abs(area(inner)));
    ok(side > 8 && side < 17.5, `${name}: house ${side.toFixed(1)} m across, scale ${(M.m * 1000).toFixed(1)} mm/px`);
    ok(pointInPoly({ x: M.chair.x, y: M.chair.y }, inner), `${name}: chair inside`);
    ok(M.desk && pointInPoly({ x: M.desk.x, y: M.desk.y }, inner), `${name}: desk inside`);
    ok(M.edgeAt(M.door.c, 0.05, 0.3), `${name}: door on a wall`);
    ok(M.mark && M.vent, `${name}: mark and vent placed (part ${!!M.part})`);
    if (name === 'strangeL' || name === 'L') {
      // the inside corner survives into the house: a world vertex at the drawn reflex corner
      const reflex = name === 'L' ? [200, 480] : [150, 560];
      const w = M.toWorld({ x: reflex[0], y: reflex[1] });
      const d = Math.min(...inner.map((q) => dist(q, w)));
      ok(d < 0.25, `${name}: inside corner within ${(d * 100).toFixed(0)} cm in the house`);
    }
  }
}
// crossing outline
const eight = dense([[100, 300], [300, 600], [300, 300], [100, 600]], 3, 0);
ok(selfCrossings(resample(eight, 2.5, true), true).length > 0, 'figure-eight crossing detected');
// redraw one wall: push the east wall of the rectangle outward
{
  const poly = loopToPolygon(dense(shapes.rect, 3, 1.5, 3));
  const M = new Model(402, 874);
  M.plan(poly);
  const before = M.poly.map((p) => ({ ...p }));
  const edited = poly.map((p) => (p.x > 300 ? { x: p.x + 40, y: p.y } : p));
  M.edit(edited);
  const moved = M.poly.filter((p, i) => dist(p, before[i]) > 1).length;
  ok(moved === 2, `edit moves exactly the two corners of the redrawn wall (${moved})`);
  ok(M.edgeAt(M.door.c, 0.05, 0.3), 'door survives the edit');
}
console.log(fail ? `${fail} failures` : 'all geometry checks pass');
process.exit(fail ? 1 : 0);
