// Walls, openings, floor, ceiling and furniture, built from the same polygon as the plan.
import * as THREE from 'three';
import { V, add, sub, mul, dot, norm, leftN, dist, offsetPoly } from './geom.js';
import { T, TP, HH } from './model.js';

class Geo {
  constructor(groups) { this.g = []; for (let i = 0; i < groups; i++) this.g.push({ p: [], n: [], uv: [] }); }
  tri(gi, a, b, c, na, uva, uvb, uvc) {
    const G = this.g[gi];
    G.p.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    G.n.push(na.x, na.y, na.z, na.x, na.y, na.z, na.x, na.y, na.z);
    G.uv.push(uva[0], uva[1], uvb[0], uvb[1], uvc[0], uvc[1]);
  }
  // quad a,b,c,d (in order around), facing n
  quad(gi, a, b, c, d, n, uv) {
    const e1 = new THREE.Vector3().subVectors(b, a), e2 = new THREE.Vector3().subVectors(d, a);
    const fn = new THREE.Vector3().crossVectors(e1, e2);
    uv = uv || [[0, 0], [1, 0], [1, 1], [0, 1]];
    if (fn.dot(n) >= 0) { this.tri(gi, a, b, c, n, uv[0], uv[1], uv[2]); this.tri(gi, a, c, d, n, uv[0], uv[2], uv[3]); }
    else { this.tri(gi, a, c, b, n, uv[0], uv[2], uv[1]); this.tri(gi, a, d, c, n, uv[0], uv[3], uv[2]); }
  }
  box(gi, c, size, ex, ey, ez, uvs = 1) {
    // ex, ey, ez: unit axes (THREE.Vector3); size [sx, sy, sz]
    const hx = ex.clone().multiplyScalar(size[0] / 2), hy = ey.clone().multiplyScalar(size[1] / 2), hz = ez.clone().multiplyScalar(size[2] / 2);
    const P = (sx, sy, sz) => c.clone().add(hx.clone().multiplyScalar(sx)).add(hy.clone().multiplyScalar(sy)).add(hz.clone().multiplyScalar(sz));
    const faces = [
      [ex, [1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1], [size[2], size[1]]],
      [ex.clone().negate(), [-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1], [size[2], size[1]]],
      [ey, [-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1], [size[0], size[2]]],
      [ey.clone().negate(), [-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1], [size[0], size[2]]],
      [ez, [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1], [size[0], size[1]]],
      [ez.clone().negate(), [1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1], [size[0], size[1]]],
    ];
    for (const f of faces) {
      const [n, a, b, cc, d, s] = f;
      const u = s[0] * uvs, v = s[1] * uvs;
      this.quad(gi, P(...a), P(...b), P(...cc), P(...d), n, [[0, 0], [u, 0], [u, v], [0, v]]);
    }
  }
  build() {
    const geo = new THREE.BufferGeometry();
    const p = [], n = [], uv = [];
    let start = 0;
    this.g.forEach((G, i) => {
      p.push(...G.p); n.push(...G.n); uv.push(...G.uv);
      const count = G.p.length / 3;
      if (count) geo.addGroup(start, count, i);
      start += count;
    });
    geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeBoundingSphere();
    return geo;
  }
}

const v3 = (p, y = 0) => new THREE.Vector3(p.x, y, p.y);

// rectangles of a face [ua,ub]x[0,H] minus openings
function faceRects(ua, ub, H, ops) {
  const xs = new Set([ua, ub]);
  for (const o of ops) { if (o.u0 > ua && o.u0 < ub) xs.add(o.u0); if (o.u1 > ua && o.u1 < ub) xs.add(o.u1); }
  const X = [...xs].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i + 1 < X.length; i++) {
    const a = X[i], b = X[i + 1], mid = (a + b) / 2;
    let segs = [[0, H]];
    for (const o of ops) {
      if (mid <= o.u0 || mid >= o.u1) continue;
      const next = [];
      for (const [s0, s1] of segs) {
        if (o.v1 <= s0 || o.v0 >= s1) { next.push([s0, s1]); continue; }
        if (o.v0 > s0) next.push([s0, o.v0]);
        if (o.v1 < s1) next.push([o.v1, s1]);
      }
      segs = next;
    }
    for (const [s0, s1] of segs) if (s1 - s0 > 1e-4) out.push([a, b, s0, s1]);
  }
  return out;
}

// one straight wall with openings; faces at offsets +/- t/2 along nIn
function wallPiece(G, gIn, gOut, gCap, a, d, nIn, t, spanIn, spanOut, ops, uOff, capQuad) {
  const Y = new THREE.Vector3(0, 1, 0);
  const nI = new THREE.Vector3(nIn.x, 0, nIn.y), nO = nI.clone().negate();
  const D3 = new THREE.Vector3(d.x, 0, d.y);
  const P = (u, v, off) => new THREE.Vector3(a.x + d.x * u + nIn.x * off, v, a.y + d.y * u + nIn.y * off);
  const S = 1 / 1.6;
  for (const [ua, ub, va, vb] of faceRects(spanIn[0], spanIn[1], HH, ops)) {
    G.quad(gIn, P(ua, va, t / 2), P(ub, va, t / 2), P(ub, vb, t / 2), P(ua, vb, t / 2), nI, [[(ua + uOff) * S, va * S], [(ub + uOff) * S, va * S], [(ub + uOff) * S, vb * S], [(ua + uOff) * S, vb * S]]);
  }
  for (const [ua, ub, va, vb] of faceRects(spanOut[0], spanOut[1], HH, ops)) {
    G.quad(gOut, P(ua, va, -t / 2), P(ub, va, -t / 2), P(ub, vb, -t / 2), P(ua, vb, -t / 2), nO, [[(ua + uOff) * S, va * S], [(ub + uOff) * S, va * S], [(ub + uOff) * S, vb * S], [(ua + uOff) * S, vb * S]]);
  }
  // footings below the floor, so no sunlight slips in where wall meets floor
  const F = -0.35;
  G.quad(gIn, P(spanIn[0], F, t / 2), P(spanIn[1], F, t / 2), P(spanIn[1], 0, t / 2), P(spanIn[0], 0, t / 2), nI);
  G.quad(gOut, P(spanOut[0], F, -t / 2), P(spanOut[1], F, -t / 2), P(spanOut[1], 0, -t / 2), P(spanOut[0], 0, -t / 2), nO);
  for (const o of ops) {
    const tS = t * S;
    G.quad(gIn, P(o.u0, o.v0, t / 2), P(o.u0, o.v0, -t / 2), P(o.u0, o.v1, -t / 2), P(o.u0, o.v1, t / 2), D3, [[0, o.v0 * S], [tS, o.v0 * S], [tS, o.v1 * S], [0, o.v1 * S]]);
    G.quad(gIn, P(o.u1, o.v0, t / 2), P(o.u1, o.v0, -t / 2), P(o.u1, o.v1, -t / 2), P(o.u1, o.v1, t / 2), D3.clone().negate(), [[0, o.v0 * S], [tS, o.v0 * S], [tS, o.v1 * S], [0, o.v1 * S]]);
    if (o.v0 > 0.001) G.quad(gIn, P(o.u0, o.v0, t / 2), P(o.u1, o.v0, t / 2), P(o.u1, o.v0, -t / 2), P(o.u0, o.v0, -t / 2), Y, [[o.u0 * S, 0], [o.u1 * S, 0], [o.u1 * S, tS], [o.u0 * S, tS]]);
    G.quad(gIn, P(o.u0, o.v1, t / 2), P(o.u1, o.v1, t / 2), P(o.u1, o.v1, -t / 2), P(o.u0, o.v1, -t / 2), Y.clone().negate(), [[o.u0 * S, 0], [o.u1 * S, 0], [o.u1 * S, tS], [o.u0 * S, tS]]);
  }
  if (capQuad) G.quad(gCap, capQuad[0], capQuad[1], capQuad[2], capQuad[3], Y);
}

function shapeFrom(pts, flipZ) {
  const s = new THREE.Shape();
  pts.forEach((p, i) => (i ? s.lineTo(p.x, flipZ ? -p.y : p.y) : s.moveTo(p.x, flipZ ? -p.y : p.y)));
  s.closePath();
  return s;
}

function horizontal(pts, y, up, mat, uvFn) {
  const geo = new THREE.ShapeGeometry(shapeFrom(pts, up));
  if (up) geo.rotateX(-Math.PI / 2); else geo.rotateX(Math.PI / 2);
  geo.translate(0, y, 0);
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const [u, v] = uvFn(pos.getX(i), pos.getZ(i));
    uv.setXY(i, u, v);
  }
  const m = new THREE.Mesh(geo, mat);
  return m;
}

export function buildHouse(M, mats) {
  const group = new THREE.Group();
  const colliders = [];
  const G = new Geo(3);
  let uOff = 0;
  const edges = M.edges;
  const n = edges.length;
  for (const e of edges) {
    const ops = M.openingsOn(e).map((o) => ({ ...o, u0: Math.max(o.u0, e.u0 + 0.04), u1: Math.min(o.u1, e.u1 - 0.04) })).filter((o) => o.u1 - o.u0 > 0.1);
    e.ops = ops;
    const ia = M.inner[e.i], ib = M.inner[(e.i + 1) % n], oa = M.outer[e.i], ob = M.outer[(e.i + 1) % n];
    const cap = [v3(ia, HH), v3(ib, HH), v3(ob, HH), v3(oa, HH)];
    wallPiece(G, 0, 1, 2, e.a, e.d, e.nIn, T, [e.uIn0, e.uIn1], [e.uOut0, e.uOut1], ops, uOff, cap);
    uOff += e.L;
  }
  // partition
  const ps = M.partSeg();
  let partInfo = null;
  if (ps) {
    const p = M.part, d = p.d, nn = p.n;
    const a = ps.a, L = dist(ps.a, ps.b);
    const sd = dot(sub(p.door.c, a), d);
    const ops = [{ u0: sd - p.door.w / 2, u1: sd + p.door.w / 2, v0: 0, v1: 2.12 }];
    const cap = [
      v3(add(a, mul(nn, TP / 2)), HH - 0.002), v3(add(ps.b, mul(nn, TP / 2)), HH - 0.002), v3(add(ps.b, mul(nn, -TP / 2)), HH - 0.002), v3(add(a, mul(nn, -TP / 2)), HH - 0.002),
    ];
    wallPiece(G, 0, 0, 2, a, d, nn, TP, [0, L], [0, L], ops, 0, cap);
    partInfo = { a, d, n: nn, sd, L };
  }
  const wallGeo = G.build();
  const walls = new THREE.Mesh(wallGeo, [mats.plaster, mats.plasterOut, mats.poche]);
  walls.castShadow = true; walls.receiveShadow = true;
  walls.userData.kind = 'walls';
  group.add(walls);
  colliders.push(walls);

  // floor, ceiling, roof
  const E = M.E;
  const floor = horizontal(M.poly, 0, true, mats.floor, (x, z) => [x / 2.4, z / 2.4]);
  floor.receiveShadow = true; floor.userData.kind = 'floor';
  group.add(floor);
  const ceilMat = mats.ceiling.clone();
  ceilMat.transparent = true; ceilMat.opacity = 1;
  const ceiling = horizontal(M.poly, HH - 0.003, false, ceilMat, (x, z) => [(x * E.nIn.x + z * E.nIn.y) / 1.8, (x * E.d.x + z * E.d.y) / 1.8]);
  ceiling.receiveShadow = true; ceiling.userData.kind = 'ceiling';
  group.add(ceiling);
  const roofMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
  roofMat.shadowSide = THREE.DoubleSide;
  const roof = horizontal(M.outer, HH + 0.01, true, roofMat, () => [0, 0]);
  roof.castShadow = true;
  roof.userData.kind = 'roof';
  group.add(roof);
  colliders.push(roof);

  // frames, lattices, doors
  const parts = { group, walls, floor, ceiling, roof, colliders, windowFrames: [], partInfo };
  const W = new Geo(1);
  const Y = new THREE.Vector3(0, 1, 0);
  for (const e of edges) {
    const D3 = new THREE.Vector3(e.d.x, 0, e.d.y), N3 = new THREE.Vector3(e.nIn.x, 0, e.nIn.y);
    const at = (u, v, off) => new THREE.Vector3(e.a.x + e.d.x * u + e.nIn.x * off, v, e.a.y + e.d.y * u + e.nIn.y * off);
    for (const o of e.ops) {
      const w = o.u1 - o.u0, h = o.v1 - o.v0, cu = (o.u0 + o.u1) / 2, cv = (o.v0 + o.v1) / 2;
      if (o.kind === 'window') {
        const f = 0.055, dep = 0.12;
        W.box(0, at(cu, o.v0 + f / 2, 0), [w, f, dep], D3, Y, N3);
        W.box(0, at(cu, o.v1 - f / 2, 0), [w, f, dep], D3, Y, N3);
        W.box(0, at(o.u0 + f / 2, cv, 0), [f, h - 2 * f, dep], D3, Y, N3);
        W.box(0, at(o.u1 - f / 2, cv, 0), [f, h - 2 * f, dep], D3, Y, N3);
        W.box(0, at(cu, o.v0 - 0.02, T / 2 + 0.02), [w + 0.12, 0.04, 0.1], D3, Y, N3);
      } else if (o.kind === 'vent' || o.kind === 'lattice') {
        const step = o.kind === 'vent' ? w / 3 : 0.085;
        const bar = o.kind === 'vent' ? 0.022 : 0.022;
        for (let x = o.u0 + step; x < o.u1 - step * 0.4; x += step) W.box(0, at(x, cv, 0), [bar, h, 0.05], D3, Y, N3);
        for (let y = o.v0 + step; y < o.v1 - step * 0.4; y += step) W.box(0, at(cu, y, 0), [w, bar, 0.05], D3, Y, N3);
        const fr = o.kind === 'vent' ? 0.025 : 0.04;
        W.box(0, at(cu, o.v0 + fr / 2, 0), [w, fr, 0.09], D3, Y, N3);
        W.box(0, at(cu, o.v1 - fr / 2, 0), [w, fr, 0.09], D3, Y, N3);
        W.box(0, at(o.u0 + fr / 2, cv, 0), [fr, h, 0.09], D3, Y, N3);
        W.box(0, at(o.u1 - fr / 2, cv, 0), [fr, h, 0.09], D3, Y, N3);
        if (o.kind === 'lattice') W.box(0, at(cu, o.v0 - 0.03, T / 2 + 0.03), [w + 0.16, 0.05, 0.14], D3, Y, N3);
      } else if (o.kind === 'door') {
        W.box(0, at(cu, o.v1 + 0.07, 0), [w + 0.36, 0.14, T + 0.04], D3, Y, N3);
      }
    }
  }
  if (partInfo) {
    const { a, d, n: nn, sd } = partInfo;
    const D3 = new THREE.Vector3(d.x, 0, d.y), N3 = new THREE.Vector3(nn.x, 0, nn.y);
    const c = add(a, mul(d, sd));
    W.box(0, new THREE.Vector3(c.x, 2.12 + 0.06, c.y), [M.part.door.w + 0.26, 0.12, TP + 0.04], D3, Y, N3);
  }
  const frames = new THREE.Mesh(W.build(), mats.wood);
  frames.castShadow = true; frames.receiveShadow = true;
  group.add(frames);
  colliders.push(frames);

  // entrance door leaf, hinged on the side toward the corridor's near end
  {
    const h = M.edgeAt(M.door.c, 0.1, 0.1);
    const e = h ? h.e : E;
    const u = h ? h.u : 0;
    const hingeU = u - M.door.w / 2 + 0.02;
    const hinge = add(add(e.a, mul(e.d, hingeU)), mul(e.nIn, T / 2 - 0.04));
    const pivot = new THREE.Group();
    pivot.position.set(hinge.x, 0, hinge.y);
    pivot.rotation.y = Math.atan2(-e.d.y, e.d.x);
    const LG = new Geo(1);
    const X = new THREE.Vector3(1, 0, 0), Yv = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
    const lw = M.door.w - 0.04;
    LG.box(0, new THREE.Vector3(lw / 2, 1.08, 0), [lw, 2.16, 0.055], X, Yv, Z);
    for (const y of [0.45, 1.1, 1.75]) LG.box(0, new THREE.Vector3(lw / 2, y, 0.035), [lw - 0.08, 0.08, 0.02], X, Yv, Z);
    LG.box(0, new THREE.Vector3(lw / 2, 1.08, -0.035), [0.08, 2.0, 0.02], X, Yv, Z);
    const leaf = new THREE.Mesh(LG.build(), mats.wood);
    leaf.castShadow = true; leaf.receiveShadow = true;
    pivot.add(leaf);
    // a brass ring on the street side
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.009, 8, 20), mats.brass);
    ring.position.set(lw - 0.16, 1.15, -0.06);
    pivot.add(ring);
    group.add(pivot);
    colliders.push(leaf);
    parts.door = { pivot, leaf, e, sign: 1 };
  }
  // the reader's door in the partition
  if (partInfo) {
    const { a, d, n: nn, sd } = partInfo;
    const hinge = add(add(a, mul(d, sd + M.part.door.w / 2 - 0.02)), mul(nn, 0));
    const pivot = new THREE.Group();
    pivot.position.set(hinge.x, 0, hinge.y);
    pivot.rotation.y = Math.atan2(d.y, -d.x);
    const LG = new Geo(1);
    const X = new THREE.Vector3(1, 0, 0), Yv = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
    const lw = M.part.door.w - 0.04;
    LG.box(0, new THREE.Vector3(lw / 2, 1.04, 0), [lw, 2.08, 0.045], X, Yv, Z);
    for (const y of [0.5, 1.6]) LG.box(0, new THREE.Vector3(lw / 2, y, 0.03), [lw - 0.1, 0.06, 0.016], X, Yv, Z);
    const leaf = new THREE.Mesh(LG.build(), mats.wood);
    leaf.castShadow = true; leaf.receiveShadow = true;
    pivot.add(leaf);
    group.add(pivot);
    colliders.push(leaf);
    parts.roomDoor = { pivot, leaf };
  }

  // a palm mat along the corridor
  if (M.corr && M.E) {
    const e = M.E;
    const u0 = M.corr.uDoor + 0.75, u1 = Math.max(u0 + 1, M.corr.cu1 - 0.35);
    const cOff = T / 2 + M.wc * 0.5;
    const ctr = add(add(e.a, mul(e.d, (u0 + u1) / 2)), mul(e.nIn, cOff));
    const L = u1 - u0;
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(0.85, L), mats.mat);
    rug.rotation.x = -Math.PI / 2;
    rug.rotation.z = Math.atan2(e.d.x, e.d.y) + 0;
    rug.position.set(ctr.x, 0.004, ctr.y);
    rug.material = mats.mat.clone();
    rug.material.map = mats.mat.map.clone(); rug.material.map.repeat.set(1, L / 0.85); rug.material.map.needsUpdate = true;
    rug.receiveShadow = true;
    rug.userData.kind = 'floor';
    group.add(rug);
    parts.rug = rug;
  }
  return parts;
}

export function buildChair(mats) {
  const g = new THREE.Group();
  const G = new Geo(2);
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) G.box(0, V3(sx * 0.19, 0.22, sz * 0.19), [0.04, 0.44, 0.04], X, Y, Z);
  for (const sx of [-1, 1]) G.box(0, V3(sx * 0.19, 0.7, -0.19), [0.045, 0.52, 0.045], X, Y, Z);
  for (const y of [0.62, 0.78, 0.9]) G.box(0, V3(0, y, -0.195), [0.36, 0.05, 0.025], X, Y, Z);
  for (const sz of [-1, 1]) G.box(0, V3(0, 0.14, sz * 0.19), [0.36, 0.025, 0.025], X, Y, Z);
  G.box(0, V3(0, 0.445, 0), [0.44, 0.03, 0.44], X, Y, Z);
  G.box(1, V3(0, 0.465, 0.0), [0.4, 0.012, 0.4], X, Y, Z, 2);
  const mesh = new THREE.Mesh(G.build(), [mats.wood, mats.mat]);
  mesh.castShadow = true; mesh.receiveShadow = true;
  g.add(mesh);
  g.userData.mesh = mesh;
  return g;
}

export function buildDesk(M, mats) {
  const g = new THREE.Group();
  const G = new Geo(1);
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const W = M.desk.W, D = M.desk.D;
  G.box(0, V3(0, 0.745, 0), [W, 0.04, D], X, Y, Z);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) G.box(0, V3(sx * (W / 2 - 0.05), 0.36, sz * (D / 2 - 0.05)), [0.05, 0.72, 0.05], X, Y, Z);
  G.box(0, V3(0, 0.66, -D / 2 + 0.06), [W - 0.12, 0.12, 0.03], X, Y, Z);
  G.box(0, V3(0.3, 0.66, D / 2 - 0.06), [0.5, 0.11, 0.03], X, Y, Z);
  const mesh = new THREE.Mesh(G.build(), mats.wood);
  mesh.castShadow = true; mesh.receiveShadow = true;
  g.add(mesh);
  // ink pot and reed pen, a water jug
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.05, 16), mats.clay);
  pot.position.set(-W / 2 + 0.16, 0.79, -D / 2 + 0.14);
  const pen = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.24, 6), mats.wood);
  pen.rotation.z = Math.PI / 2; pen.rotation.y = 0.5; pen.position.set(-W / 2 + 0.3, 0.772, -D / 2 + 0.2);
  const pts = [];
  for (let i = 0; i <= 16; i++) { const t = i / 16; const r = 0.02 + Math.sin(t * Math.PI) * 0.075 + (t > 0.85 ? 0.02 * (t - 0.85) / 0.15 : 0); pts.push(new THREE.Vector2(Math.max(0.012, r * (t > 0.78 ? 0.55 : 1)), t * 0.3)); }
  const jug = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), mats.clay);
  jug.position.set(-W / 2 + 0.12, 0.765, D / 2 - 0.16);
  for (const o of [pot, pen, jug]) { o.castShadow = true; o.receiveShadow = true; g.add(o); }
  const books = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.05, 0.24), mats.leather);
  books.position.set(-0.12, 0.79, -D / 2 + 0.16); books.rotation.y = 0.15; books.castShadow = true;
  g.add(books);
  return g;
}

// an open book: two halves, each a page block on a cover board, hinged at the spine
export function buildBook(mats) {
  const g = new THREE.Group();
  const half = (side) => {
    const h = new THREE.Group();
    const geo = new THREE.BoxGeometry(0.15, 0.012, 0.21);
    geo.translate(side * 0.077, 0.009, 0);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, side > 0 ? 0.5 + uv.getX(i) * 0.5 : uv.getX(i) * 0.5);
    const page = new THREE.Mesh(geo, mats.pages);
    const cov = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.005, 0.222), mats.leather);
    cov.position.set(side * 0.08, 0.0, 0);
    h.add(page, cov);
    for (const m of [page, cov]) { m.castShadow = true; m.receiveShadow = true; }
    h.rotation.z = -side * 0.12;
    return { h, page };
  };
  const L = half(-1), R = half(1);
  g.add(L.h, R.h);
  const turning = new THREE.Group();
  const tp = new THREE.Mesh(new THREE.PlaneGeometry(0.148, 0.205), mats.pages);
  tp.rotation.x = -Math.PI / 2; tp.position.set(0.075, 0.017, 0);
  tp.material = mats.pages.clone(); tp.material.side = THREE.DoubleSide;
  turning.add(tp); turning.visible = false;
  turning.rotation.z = -0.12;
  g.add(turning);
  g.userData = { lp: L.h, rp: R.h, turning, pages: [L.page, R.page] };
  return g;
}
