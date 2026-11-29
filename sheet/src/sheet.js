import { clock } from './clock.js';
// The first screen: a sheet of drafting paper, a pen, and a visitor.
import {
  V, add, sub, mul, dot, cross, len, dist, norm, lerp, leftN, clamp, smooth, ease, area, bbox,
  arcLengths, closestOnPath, pointAt, resample, selfCrossings, loopToPolygon, segX, rdpOpen,
  fitLine, lineX, cleanPoly, isSimple, closestOnSeg, perimeter,
} from './geom.js';
import { paintPaper, inkPath, pencilLine, pencilPoly, handwrite, northArrow, scaleBar, INK, PENCIL, PAPER, FONT } from './paper.js';
import { drawFigure, aimAngle } from './figure2d.js';
import { T, TP } from './model.js';

const NOTE1 = 'ارسم بإصبعك حدودَ بيت';
const NOTE2 = 'وعُد إلى أوّلِ نقطة';
const NOTE3 = 'أعِد رسمَ جدار';

export class Sheet {
  constructor(app, root) {
    this.app = app;
    this.root = root;
    this.SW = Math.max(280, Math.round(app.view.w));
    this.SH = Math.max(280, Math.round(app.view.h));
    this.k = Math.min(window.devicePixelRatio || 1, 3);
    this.insets = readInsets();
    this.bg = document.createElement('canvas');
    this.cv = document.createElement('canvas');
    this.cv.className = 'sheet';
    this.bg.className = 'sheet bg';
    root.appendChild(this.bg); root.appendChild(this.cv);
    this.ctx = this.cv.getContext('2d');
    this.ink = { width: clamp(Math.min(this.SW, this.SH) * 0.0068, 2.2, 3.3) };
    this.live = null; this.openStroke = null; this.loop = null;
    this.tails = []; this.ghosts = []; this.fading = []; this.dust = []; this.shudders = [];
    this.cross = null; this.poly = null; this.door = null;
    this.entered = false;
    this.noteT0 = clock.now() + 450;
    this.note3T0 = 0;
    this.active = true;
    this.fig = new Figure(this);
    this.dot = null;
    this.Rc = clamp(Math.min(this.SW, this.SH) * 0.06, 18, 32);
    this.Rsnap = clamp(Math.min(this.SW, this.SH) * 0.06, 20, 30);
    this.fit();
    this.paintBg();
    this.bind();
    window.addEventListener('resize', () => { this.app.measure(); this.fit(); });
  }

  // the sheet keeps its size; it is fitted into whatever window it is in
  fit() {
    const vw = this.app.view.w, vh = this.app.view.h;
    this.fs = Math.min(vw / this.SW, vh / this.SH);
    this.ox = (vw - this.SW * this.fs) / 2; this.oy = (vh - this.SH * this.fs) / 2;
    for (const c of [this.bg, this.cv]) {
      c.style.width = this.SW * this.fs + 'px'; c.style.height = this.SH * this.fs + 'px';
      c.style.left = this.ox + 'px'; c.style.top = this.oy + 'px';
    }
    const k = this.k;
    if (this.cv.width !== Math.round(this.SW * k)) { this.cv.width = Math.round(this.SW * k); this.cv.height = Math.round(this.SH * k); }
  }
  paintBg() {
    const k = this.k;
    this.bg.width = Math.round(this.SW * k); this.bg.height = Math.round(this.SH * k);
    paintPaper(this.bg.getContext('2d'), this.SW, this.SH, k);
  }
  toSheet(e) {
    const v = this.app.view;
    return { x: (e.clientX - v.x - this.ox) / this.fs, y: (e.clientY - v.y - this.oy) / this.fs };
  }
  show(on) {
    this.active = on;
    this.cv.style.visibility = on ? 'visible' : 'hidden';
    this.bg.style.visibility = on ? 'visible' : 'hidden';
  }

  // ---------------- input ----------------
  bind() {
    const el = this.cv;
    el.addEventListener('pointerdown', (e) => {
      this.app.audio.unlock();
      if (!this.active || this.app.busy) return;
      if (this.pid != null) return;
      this.pid = e.pointerId;
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      this.down(this.toSheet(e), e.timeStamp);
      e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.pid) return;
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of (evs.length ? evs : [e])) this.move(this.toSheet(ev), ev.timeStamp || e.timeStamp);
      e.preventDefault();
    });
    const up = (e) => {
      if (e.pointerId !== this.pid) return;
      this.pid = null;
      this.up(this.toSheet(e), e.timeStamp);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  pt(p, t) { return { x: clamp(p.x, 2, this.SW - 2), y: clamp(p.y, 2, this.SH - 2), w: this.ink.width, t: clock.now(), ts: t }; }

  down(p, t) {
    this.downAt = { p, t: clock.now() };
    const q = this.pt(p, t);
    // touching the door
    if (this.door && this.door.touchable && dist(p, this.door.q) < this.doorR()) { this.live = { kind: 'door', pts: [q], len: 0 }; return; }
    if (this.loop) {
      const c = closestOnPath(p, this.loop.pts, true, this.loop.S);
      if (c.d < this.Rsnap) { this.live = { kind: 'patch', pts: [q], len: 0, a: c }; this.fig.watch(p); return; }
      if (this.entered) { this.live = { kind: 'doodle', pts: [q], len: 0 }; return; }
      // a new house in place of the old one
      this.ghostLoop();
    }
    if (this.openStroke) {
      const o = this.openStroke.pts;
      if (dist(p, o[o.length - 1]) < 28) { this.live = this.openStroke; this.live.kind = 'cont'; this.openStroke = null; this.live.pts.push(q); return; }
      if (dist(p, o[0]) < 28) { o.reverse(); this.live = this.openStroke; this.live.kind = 'cont'; this.openStroke = null; this.live.pts.push(q); return; }
      this.ghosts.push({ pts: o, t0: clock.now() });
      this.openStroke = null;
    }
    q.w = this.ink.width * 1.55; // the pen settles
    this.live = { kind: 'new', pts: [q], len: 0, crosses: [] };
    this.fig.watch(p);
  }

  move(p, t) {
    const L = this.live;
    if (!L || L.closed) return;
    const last = L.pts[L.pts.length - 1];
    const d = dist(p, last);
    if (d < 0.9) return;
    const dt = Math.max(1, (t || 0) - (last.ts || 0));
    const speed = d / dt;
    const q = this.pt(p, t);
    const target = this.ink.width * (1.32 - 0.5 * clamp(speed / 1.3, 0, 1));
    q.w = last.w + (target - last.w) * 0.25;
    L.pts.push(q);
    L.len += d;
    this.app.audio.pen(speed);
    if (L.kind === 'door') return;
    // a stroke that set out from the old outline but comes back round to its own start is a new house
    if (L.kind === 'patch' && !this.entered && L.len > 6 * this.Rc && dist(p, L.pts[0]) < this.Rc && bbox(L.pts).diag > 3 * this.Rc) {
      this.ghostLoop();
      L.kind = 'new'; L.crosses = []; L.S0 = null;
    }
    if (L.kind === 'new' || L.kind === 'cont') this.checkClose(L);
  }

  up(p, t) {
    this.app.audio.pen(0);
    const L = this.live;
    this.live = null;
    if (!L) return;
    if (L.kind === 'door') {
      if (L.len < 14 && this.door && this.door.touchable) { this.touchDoor(); return; }
      if (!this.loop) return;
      // it was a stroke after all, starting at the door
      L.kind = 'patch';
      L.a = closestOnPath(L.pts[0], this.loop.pts, true, this.loop.S);
    }
    if (L.closed) return;
    if (L.kind === 'patch') {
      const e0 = L.pts[0], e1 = L.pts[L.pts.length - 1];
      const endNear = closestOnPath(e1, this.loop.pts, true, this.loop.S).d < this.Rsnap * 1.2;
      const bb = bbox(L.pts);
      // a nearly closed loop of its own, not a wall between two points: a new house
      if (!this.entered && L.len > 5 * this.Rc && bb.diag > 3 * this.Rc && dist(e0, e1) < Math.max(2.6 * this.Rc, 0.2 * Math.sqrt(bb.w * bb.h)) && (!endNear || dist(e0, e1) < this.Rc * 1.5)) {
        this.ghostLoop();
        L.kind = 'new';
        this.bridge(L);
        return;
      }
      this.finishPatch(L);
      return;
    }
    if (L.kind === 'doodle') { if (L.len > 3) this.fading.push({ pts: L.pts, t0: clock.now() }); return; }
    // an unclosed outline
    if (L.len < 12) return;
    const s = L.pts[0], e = L.pts[L.pts.length - 1];
    const b = bbox(L.pts);
    const gap = dist(s, e);
    if (L.len > 5 * this.Rc && b.diag > 3 * this.Rc && gap < Math.max(2.6 * this.Rc, 0.2 * Math.sqrt(b.w * b.h))) {
      this.bridge(L);
      return;
    }
    this.openStroke = L;
  }

  doorR() { return Math.max(30, this.door.w * 0.6); }

  // live closure: back at the first point, or across the very beginning
  checkClose(L) {
    const P = L.pts, n = P.length;
    if (n < 6) return;
    const a = P[n - 2], b = P[n - 1];
    const S0 = L.S0 || (L.S0 = [0]);
    while (S0.length < n) S0.push(S0[S0.length - 1] + dist(P[S0.length - 1], P[S0.length]));
    for (let j = 0; j < n - 6; j++) {
      const x = segX(P[j], P[j + 1], a, b);
      if (!x) continue;
      const sj = S0[j] + dist(P[j], x.p);
      if (sj < Math.max(0.14 * L.len, 2.4 * this.Rc) && L.len > 6 * this.Rc) {
        const loop = [{ ...P[j + 1] }].concat(P.slice(j + 2, n - 1).map((q) => ({ ...q })));
        const X = { x: x.p.x, y: x.p.y, w: b.w * 1.25, t: b.t };
        loop.unshift(X);
        this.tails.push({ pts: P.slice(0, j + 1).concat([X]) });
        this.tails.push({ pts: [X, b] });
        L.closed = true;
        this.closeWith(loop);
        return;
      }
      if (!L.crosses.some((c) => dist(c, x.p) < 6)) L.crosses.push(x.p);
    }
    const s = P[0];
    if (L.len > 5 * this.Rc && dist(b, s) < this.Rc) {
      const bb = bbox(P);
      if (bb.diag > 3 * this.Rc) {
        L.closed = true;
        const loop = P.slice(0, n - 1).map((q) => ({ ...q }));
        // the pen meets its own beginning and pools a little
        loop[0].w = Math.max(loop[0].w, this.ink.width * 1.7);
        this.closeWith(loop);
      }
    }
  }

  bridge(L) {
    const P = L.pts, s = P[0], e = P[P.length - 1];
    const steps = Math.max(2, Math.round(dist(s, e) / 3));
    const now = clock.now();
    const bridgePts = [];
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const q = lerp(e, s, t);
      const wob = Math.sin(t * Math.PI) * 0.8;
      const nrm = leftN(norm(sub(s, e)));
      bridgePts.push({ x: q.x + nrm.x * wob, y: q.y + nrm.y * wob, w: this.ink.width * 1.1, t: now + t * 260 });
    }
    L.closed = true;
    this.bridging = { pts: bridgePts, t0: now, base: P };
    this.app.timer(280, () => { this.bridging = null; this.closeWith(P.concat(bridgePts)); });
  }

  ghostLoop() {
    if (!this.loop) return;
    this.ghosts.push({ pts: this.loop.pts.concat([this.loop.pts[0]]), t0: clock.now() });
    for (const t of this.tails) this.ghosts.push({ pts: t.pts, t0: clock.now() });
    this.tails = [];
    this.loop = null; this.poly = null; this.door = null; this.cross = null;
    this.app.forgetHouse();
  }

  // ---------------- the loop ----------------
  closeWith(loopPts) {
    this.openStroke = null;
    this.setLoop(loopPts);
    this.evaluate(null);
  }

  setLoop(pts) {
    // keep a clean list
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) if (dist(pts[i], out[out.length - 1]) > 0.6) out.push(pts[i]);
    if (out.length > 3 && dist(out[0], out[out.length - 1]) < 0.6) out.pop();
    this.loop = { pts: out, S: arcLengths(out, true) };
    this.feet = null;
  }

  // decide what the outline is: a house, or a crossing to fix
  evaluate(prevPoly, patchInfo) {
    const pts = this.loop.pts;
    const rs = resample(pts, 2.5, true);
    const xs = selfCrossings(rs, true);
    if (xs.length) {
      this.cross = { p: xs[0].p, t0: clock.now() };
      this.poly = null;
      if (this.door) { this.door.touchable = false; }
      this.fig.goPoint(this.cross.p);
      this.app.onSheetChanged();
      return false;
    }
    this.cross = null;
    let poly = null;
    if (prevPoly && patchInfo) poly = this.patchPolygon(prevPoly, patchInfo);
    if (!poly) poly = loopToPolygon(pts);
    if (!poly) {
      this.fig.goPoint(centroidOf(pts), true);
      return false;
    }
    this.poly = poly;
    const door = this.entered ? this.app.editHouse(poly) : this.app.planHouse(poly);
    if (!door) return false;
    this.setDoor(door);
    if (this.entered) this.fig.afterEdit(patchInfo);
    else this.fig.goKnock();
    this.app.onSheetChanged();
    return true;
  }

  setDoor(d) {
    // reindex the loop so the door is far from the seam
    const c0 = closestOnPath(d.c, this.loop.pts, true, this.loop.S);
    const n = this.loop.pts.length;
    const half = Math.round(n / 2);
    const startIdx = (c0.i + half) % n;
    const pts = this.loop.pts.slice(startIdx).concat(this.loop.pts.slice(0, startIdx));
    this.loop = { pts, S: arcLengths(pts, true) };
    this.feet = null;
    const hinge = add(d.c, mul(d.d, d.hingeSign * d.w / 2));
    const free = add(d.c, mul(d.d, -d.hingeSign * d.w / 2));
    const ch = closestOnPath(hinge, pts, true, this.loop.S), cf = closestOnPath(free, pts, true, this.loop.S);
    const q = closestOnPath(d.c, pts, true, this.loop.S);
    const prev = this.door;
    this.door = {
      c: d.c, d: d.d, n: d.n, w: d.w, hingeSign: d.hingeSign,
      hinge: ch.q, free: cf.q, sh: ch.s, sf: cf.s, q: q.q, sq: q.s,
      skip: [Math.min(ch.s, cf.s), Math.max(ch.s, cf.s)],
      angle: prev && this.entered ? prev.angle : 0,
      state: prev && this.entered ? prev.state : 'closed',
      touchable: this.entered,
    };
  }

  // keep the corners of the walls that were not touched; fit only the new stroke
  patchPolygon(prevPoly, info) {
    const { A, B, stroke, keptFrom, keptTo, oldLoop, oldS, replaceForward } = info;
    const total = oldS[oldS.length - 1];
    const inRange = (s, a, b) => (a <= b ? s > a && s < b : s > a || s < b);
    const kept = [];
    for (const v of prevPoly) {
      const c = closestOnPath(v, oldLoop, true, oldS);
      if (inRange(c.s, keptFrom, keptTo) && Math.min(Math.abs(c.s - keptFrom), total - Math.abs(c.s - keptFrom)) > 6 && Math.min(Math.abs(c.s - keptTo), total - Math.abs(c.s - keptTo)) > 6) kept.push({ v, s: ((c.s - keptFrom) % total + total) % total });
    }
    kept.sort((a, b) => a.s - b.s);
    // snap A and B onto the old walls, so the untouched walls stay straight
    const onPoly = (p) => {
      let best = null;
      for (let i = 0; i < prevPoly.length; i++) {
        const c = closestOnSeg(p, prevPoly[i], prevPoly[(i + 1) % prevPoly.length]);
        if (!best || c.d < best.d) best = c;
      }
      return best && best.d < 14 ? best.q : p;
    };
    const Ap = onPoly(A), Bp = onPoly(B);
    const rs = resample(stroke, 2, false);
    const eps = clamp(bbox(rs).diag * 0.03, 3, 9);
    const idx = rdpOpen(rs, eps);
    const mid = [];
    for (let k = 1; k < idx.length - 1; k++) mid.push({ x: rs[idx[k]].x, y: rs[idx[k]].y });
    // order: B ... kept ... A? kept runs from keptFrom (end of new stroke) to keptTo (start)
    let poly = [Ap].concat(mid, [Bp], kept.map((k) => k.v));
    if (!replaceForward) poly = [Bp].concat(mid.slice().reverse(), [Ap], kept.map((k) => k.v));
    poly = cleanPoly(poly, Math.max(6, perimeter(poly) * 0.018), (7 * Math.PI) / 180);
    if (poly.length < 3 || !isSimple(poly)) return null;
    if (area(poly) < 0) poly.reverse();
    return poly;
  }

  finishPatch(L) {
    const loop = this.loop;
    const stroke = L.pts;
    const end = stroke[stroke.length - 1];
    const cb = closestOnPath(end, loop.pts, true, loop.S);
    const ca = L.a;
    const total = loop.S[loop.S.length - 1];
    const span = Math.abs(cb.s - ca.s);
    if (cb.d > this.Rsnap * 1.2 || L.len < 20 || Math.min(span, total - span) < 12) {
      this.fading.push({ pts: stroke, t0: clock.now() });
      if (this.door) this.fig.resume();
      return;
    }
    const A = ca.q, B = cb.q;
    const pts = loop.pts;
    const n = pts.length;
    // arc from a forward to b, and the other way round
    const arcPts = (s0, s1) => {
      const out = [];
      let s = s0;
      const L2 = ((s1 - s0) % total + total) % total;
      for (let i = 0; i < n; i++) {
        const sp = loop.S[i];
        const rel = ((sp - s0) % total + total) % total;
        if (rel > 0 && rel < L2) out.push({ s: rel, p: pts[i] });
      }
      out.sort((u, v) => u.s - v.s);
      return out.map((o) => o.p);
    };
    const F = arcPts(ca.s, cb.s);   // a -> b
    const G = arcPts(cb.s, ca.s);   // b -> a
    const st = stroke.map((q) => ({ ...q }));
    st[0] = { ...st[0], x: A.x, y: A.y };
    st[st.length - 1] = { ...st[st.length - 1], x: B.x, y: B.y };
    // replacing F keeps G: loop = A -> stroke -> B -> G -> A
    const loopF = st.concat(G);
    // replacing G keeps F: loop = B -> reversed stroke -> A -> F -> B
    const loopG = st.slice().reverse().concat(F);
    const sweptF = Math.abs(area(st.concat(F.slice().reverse())));
    const sweptG = Math.abs(area(st.concat(G.slice().reverse())));
    const okF = Math.abs(area(loopF)) > total * total * 0.01;
    const okG = Math.abs(area(loopG)) > total * total * 0.01;
    let replaceForward = sweptF <= sweptG;
    if (replaceForward && !okF && okG) replaceForward = false;
    if (!replaceForward && !okG && okF) replaceForward = true;
    const prevPoly = this.poly;
    const oldLoop = pts, oldS = loop.S;
    const erased = replaceForward ? [A].concat(F, [B]) : [B].concat(G, [A]);
    this.ghosts.push({ pts: erased, t0: clock.now(), erase: true });
    this.setLoop(replaceForward ? loopF : loopG);
    const info = {
      A, B, stroke: st, oldLoop, oldS, replaceForward,
      keptFrom: replaceForward ? cb.s : ca.s, keptTo: replaceForward ? ca.s : cb.s,
      mid: stroke[Math.floor(stroke.length / 2)],
    };
    this.evaluate(prevPoly, info);
  }

  touchDoor() {
    const D = this.door;
    if (!D || !D.touchable || this.app.busy) return;
    if (this.cross) { this.fig.goPoint(this.cross.p); return; }
    D.touchable = false;
    if (D.state === 'open') { this.fig.enter(); this.app.timer(1500, () => this.app.descend()); return; }
    D.state = 'opening';
    D.t0 = clock.now();
    this.fig.knockOff();
    this.app.audio.latch({ pan: this.pan(D.q.x) });
    this.app.audio.creak({ pan: this.pan(D.q.x) }, 1.5);
    // the visitor goes in first; we follow
    this.app.timer(1250, () => this.fig.enter());
    this.app.timer(2700, () => this.app.descend());
  }

  pan(x) { return clamp((x / this.SW) * 2 - 1, -1, 1) * 0.8; }

  // the figure walks outside the wall, offset so its body never overlaps the line
  feetPath() {
    if (this.feet && this.feet.ver === this.loop) return this.feet;
    const h = this.fig.h;
    const rs = resample(this.loop.pts, 3, true);
    const n = rs.length;
    const sgn = area(rs) > 0 ? 1 : -1;
    const out = [], normals = [];
    for (let i = 0; i < n; i++) {
      const a = rs[(i - 4 + n) % n], b = rs[(i + 4) % n];
      const t = norm(sub(b, a));
      const nOut = mul(leftN(t), -sgn);
      normals.push(nOut);
    }
    // smooth normals
    const sm = normals.map((_, i) => {
      let x = 0, y = 0;
      for (let k = -5; k <= 5; k++) { const q = normals[(i + k + n) % n]; x += q.x; y += q.y; }
      return norm(V(x, y));
    });
    for (let i = 0; i < n; i++) {
      const nn = sm[i];
      const d = h * 0.12 + h * 0.17 * Math.abs(nn.x) + h * 1.02 * Math.max(0, nn.y) * Math.max(0, nn.y) + 2;
      out.push(add(rs[i], mul(nn, d)));
    }
    let P = out;
    const win = Math.max(2, Math.round((h * 0.5) / 3));
    for (let pass = 0; pass < 2; pass++) {
      P = P.map((_, i) => { let x = 0, y = 0; for (let k = -win; k <= win; k++) { const q = P[(i + k + n) % n]; x += q.x; y += q.y; } return V(x / (2 * win + 1), y / (2 * win + 1)); });
    }
    const S = arcLengths(rs, true);
    this.feet = { ver: this.loop, pts: P, base: rs, nrm: sm, S, n };
    return this.feet;
  }
  feetIndex(sArc) {
    const F = this.feetPath();
    const total = this.loop.S[this.loop.S.length - 1];
    const u = ((sArc / total) % 1 + 1) % 1;
    return Math.round(u * F.n) % F.n;
  }

  // ---------------- frame ----------------
  update(dt, now) {
    if (!this.active) return;
    this.fig.update(dt, now);
    const D = this.door;
    if (D && D.state === 'opening') {
      const u = clamp((now - D.t0) / 1500, 0, 1);
      D.angle = ease(u) * Math.PI / 2;
      if (u >= 1) D.state = 'open';
    }
    for (const p of this.dust) { p.vy += 260 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.97; p.life -= dt; }
    this.dust = this.dust.filter((p) => p.life > 0);
    this.shudders = this.shudders.filter((s) => now - s.t0 < 400);
    this.fading = this.fading.filter((f) => now - f.t0 < 1600);
    this.render(now);
  }

  knockFx(q, nOut, soft) {
    const now = clock.now();
    this.shudders.push({ p: q, n: nOut, t0: now, a: soft ? 0.8 : 1.3 });
    const count = soft ? 5 : 9;
    for (let i = 0; i < count; i++) {
      this.dust.push({
        x: q.x + (Math.random() - 0.5) * 5, y: q.y + (Math.random() - 0.5) * 2,
        vx: nOut.x * (10 + Math.random() * 25) + (Math.random() - 0.5) * 18, vy: -10 - Math.random() * 25,
        r: 0.4 + Math.random() * 0.75, life: 0.7 + Math.random() * 0.8, life0: 1.5,
      });
    }
    this.scuff = (this.scuff || 0) + 1;
    this.app.audio.knock(this.pan(q.x), soft ? 0.4 : 0.6);
    this.app.audio.dust(this.pan(q.x));
  }

  shudderOffset(now) {
    if (!this.shudders.length) return null;
    return (p) => {
      let ox = 0, oy = 0;
      for (const s of this.shudders) {
        const d = dist(p, s.p);
        if (d > 22) continue;
        const t = (now - s.t0) / 1000;
        const a = s.a * Math.exp(-t * 12) * Math.sin(t * 95) * (1 - d / 22);
        ox += s.n.x * a; oy += s.n.y * a;
      }
      return ox || oy ? { x: ox, y: oy } : null;
    };
  }

  render(now) {
    const ctx = this.ctx, k = this.k;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.cv.width, this.cv.height);
    this.drawPlan(ctx, k, now, { figure: true, live: true });
  }

  // used for the screen, for the paper above the house, and for the sheet on the desk
  drawPlan(ctx, k, now, opts = {}) {
    if (opts.bg) ctx.drawImage(this.bg, 0, 0, this.SW * k, this.SH * k);
    const ins = this.insets;
    const size = clamp(this.SW * 0.066, 21, 33);
    const xr = this.SW - Math.max(20, ins.r + 16);
    const y1 = Math.max(ins.t, 8) + size * 1.55;
    const rv = (t0, dur) => clamp((now - t0) / dur, 0, 1);
    const r1 = opts.fullNote ? 1 : rv(this.noteT0, 1500), r2 = opts.fullNote ? 1 : rv(this.noteT0 + 1650, 1100);
    const r3 = this.note3T0 ? (opts.fullNote ? 1 : rv(this.note3T0, 1100)) : 0;
    const writeNotes = (c, kk) => {
      handwrite(c, NOTE1, xr, y1, size, kk, r1);
      handwrite(c, NOTE2, xr - size * 0.2, y1 + size * 1.22, size * 0.74, kk, r2);
      if (this.note3T0) handwrite(c, NOTE3, xr - size * 0.1, y1 + size * 2.4, size * 0.78, kk, r3, `rgba(${INK},0.8)`, -0.035);
    };
    if (r1 >= 1 && r2 >= 1 && (!this.note3T0 || r3 >= 1)) {
      // once written, the words are kept as an image
      const key = `${k}|${this.note3T0 ? 3 : 2}`;
      const caches = this.noteCaches || (this.noteCaches = {});
      if (!caches[key]) {
        const c = document.createElement('canvas');
        c.width = Math.round(this.SW * k); c.height = Math.round(Math.min(this.SH, y1 + size * 3.6) * k);
        writeNotes(c.getContext('2d'), k);
        caches[key] = c;
      }
      ctx.drawImage(caches[key], 0, 0);
    } else writeNotes(ctx, k);
    const M = this.app.model;
    // north, and once there is a house, its scale
    const bx = Math.max(26, ins.l + 22), by = this.SH - Math.max(ins.b, 6) - 34;
    northArrow(ctx, bx, by, 8, k, 0.42);
    if (M && M.m && this.poly) scaleBar(ctx, this.SW - Math.max(22, ins.r + 20), by + 6, M.m, k, 0.42);

    // erased traces
    for (const g of this.ghosts) {
      const age = now - g.t0;
      const a = age < 500 ? 1 - (age / 500) * 0.93 : 0.07;
      ctx.save(); ctx.globalAlpha = a;
      inkPath(ctx, g.pts, k, now, { alpha: 0.75, dryMs: 1 });
      ctx.restore();
    }
    for (const f of this.fading) {
      const a = 1 - clamp((now - f.t0) / 1500, 0, 1);
      ctx.save(); ctx.globalAlpha = a * a;
      inkPath(ctx, f.pts, k, now, {});
      ctx.restore();
    }
    const showInt = M && M.visits > 0 && (opts.interior != null ? opts.interior : this.entered);
    if (showInt) this.drawInterior(ctx, k, now, M);
    const off = this.shudderOffset(now);
    for (const t of this.tails) inkPath(ctx, t.pts, k, now, { offset: off });
    if (this.loop) {
      const D = this.door;
      const skip = D && (D.state !== 'closed') ? D.skip : null;
      inkPath(ctx, this.loop.pts, k, now, { closed: true, S: this.loop.S, skip, offset: off });
      if (D && this.scuff && D.state === 'closed') {
        // where the knocking was, the ink is a little dusted
        ctx.save();
        ctx.fillStyle = `rgba(236,224,198,${Math.min(0.35, this.scuff * 0.09)})`;
        ctx.beginPath(); ctx.arc(D.q.x * k, D.q.y * k, 2.6 * k, 0, 7); ctx.fill();
        ctx.restore();
      }
      if (D && D.state !== 'closed') this.drawDoorLeaf(ctx, k, now, D);
    }
    if (showInt) this.drawOpenings(ctx, k, now, M);
    if (this.openStroke) {
      inkPath(ctx, this.openStroke.pts, k, now, {});
      const s = this.openStroke.pts[0];
      ctx.save(); ctx.strokeStyle = PENCIL + '0.4)'; ctx.lineWidth = 0.8 * k;
      ctx.beginPath(); ctx.arc(s.x * k, s.y * k, this.Rc * 0.55 * k, 0, 7); ctx.stroke(); ctx.restore();
    }
    if (opts.live && this.live && this.live.kind !== 'door') {
      inkPath(ctx, this.live.pts, k, now, {});
      if (this.live.kind === 'new' || this.live.kind === 'cont') {
        const s = this.live.pts[0];
        ctx.save(); ctx.strokeStyle = PENCIL + '0.35)'; ctx.lineWidth = 0.8 * k;
        ctx.beginPath(); ctx.arc(s.x * k, s.y * k, this.Rc * 0.55 * k, 0, 7); ctx.stroke(); ctx.restore();
      }
    }
    if (this.bridging) {
      const b = this.bridging;
      const n = Math.round(clamp((now - b.t0) / 260, 0, 1) * b.pts.length);
      inkPath(ctx, b.base.concat(b.pts.slice(0, n)), k, now, {});
    }
    if (this.cross) {
      const u = ease((now - this.cross.t0 - 900) / 700);
      if (u > 0) {
        const r = Math.max(11, this.fig.h * 0.42);
        ctx.save(); ctx.strokeStyle = PENCIL + '0.62)'; ctx.lineWidth = 1.1 * k; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.ellipse(this.cross.p.x * k, this.cross.p.y * k, r * k, r * 0.86 * k, -0.3, -1.2, -1.2 + u * Math.PI * 2.15);
        ctx.stroke(); ctx.restore();
      }
    }
    for (const p of this.dust) {
      ctx.fillStyle = `rgba(${INK},${0.55 * clamp(p.life / 0.6, 0, 1)})`;
      ctx.beginPath(); ctx.arc(p.x * k, p.y * k, p.r * k, 0, 7); ctx.fill();
    }
    if (opts.figure) this.fig.draw(ctx, k, now);
    if (opts.dot) {
      ctx.fillStyle = `rgba(${INK},${opts.dot.a == null ? 0.9 : opts.dot.a})`;
      ctx.beginPath(); ctx.arc(opts.dot.x * k, opts.dot.y * k, Math.max(4.2, 0.36 / M.m) * k, 0, 7); ctx.fill();
    }
    if (this.dot && !opts.dot) {
      const a = 1 - clamp((now - this.dot.t0) / 2200, 0, 1);
      if (a > 0) {
        ctx.fillStyle = `rgba(${INK},${0.9 * a})`;
        ctx.beginPath(); ctx.arc(this.dot.x * k, this.dot.y * k, Math.max(4.2, 0.36 / M.m) * k, 0, 7); ctx.fill();
      }
    }
  }

  drawDoorLeaf(ctx, k, now, D) {
    // the ink between the jambs turns on its hinge
    const S = this.loop.S, pts = this.loop.pts;
    const seg = [];
    for (let i = 0; i < pts.length; i++) if (S[i] >= D.skip[0] && S[i] <= D.skip[1]) seg.push(pts[i]);
    const hingeFirst = D.sh <= D.sf;
    if (!hingeFirst) seg.reverse();
    const H = D.hinge;
    seg.unshift({ ...H, w: seg[0] ? seg[0].w : this.ink.width, t: seg[0] ? seg[0].t : 0 });
    seg.push({ ...D.free, w: this.ink.width, t: seg[seg.length - 1].t });
    const f = sub(D.free, H);
    const sign = cross(f, D.n) > 0 ? 1 : -1;
    const a = D.angle * sign;
    const ca = Math.cos(a), sa = Math.sin(a);
    const rot = seg.map((p) => { const v = sub(p, H); return { x: H.x + v.x * ca - v.y * sa, y: H.y + v.x * sa + v.y * ca, w: p.w, t: p.t }; });
    // the swing, in pencil
    const r = len(f);
    const a0 = Math.atan2(f.y, f.x);
    ctx.save();
    ctx.strokeStyle = PENCIL + '0.5)';
    ctx.lineWidth = 0.75 * k;
    ctx.setLineDash([2.2 * k, 2.4 * k]);
    ctx.beginPath();
    if (sign > 0) ctx.arc(H.x * k, H.y * k, r * k, a0, a0 + a, false);
    else ctx.arc(H.x * k, H.y * k, r * k, a0 + a, a0, false);
    ctx.stroke();
    ctx.restore();
    inkPath(ctx, rot, k, now, {});
  }

  // pencil: what is inside the house, as the house remembers it
  drawInterior(ctx, k, now, M) {
    const S = (w) => M.toSheet(w);
    const m = M.m;
    const pl = (pts, a, w, closed, dash) => pencilPoly(ctx, pts.map(S), k, a, w, closed, dash);
    // light on the floor
    const sun = M.sun();
    if (sun.alt > 0.3) {
      const s = sun.dir;
      for (const o of M.windows.concat(M.roomWindow ? [M.roomWindow] : [])) {
        const h = M.edgeAt(o.c, 0.1, 0.1);
        if (!h) continue;
        const patch = M.floorPatch(o, h.e, s);
        if (!patch) continue;
        const sp = patch.map(S);
        ctx.save();
        ctx.beginPath(); sp.forEach((p, i) => (i ? ctx.lineTo(p.x * k, p.y * k) : ctx.moveTo(p.x * k, p.y * k))); ctx.closePath();
        ctx.clip(this.housePath(k));
        ctx.fillStyle = 'rgba(255,196,96,0.16)'; ctx.fill();
        ctx.strokeStyle = 'rgba(200,140,40,0.25)'; ctx.lineWidth = 0.6 * k;
        const b = bbox(sp);
        for (let x = b.x0 - b.h; x < b.x1; x += 3.2) { ctx.beginPath(); ctx.moveTo(x * k, b.y1 * k); ctx.lineTo((x + b.h) * k, b.y0 * k); ctx.stroke(); }
        ctx.restore();
      }
    }
    // partition with its door
    const ps = M.partSeg();
    if (ps) {
      const p = M.part;
      const sd = dot(sub(p.door.c, p.p), p.d);
      const s0 = dot(sub(ps.a, p.p), p.d), s1 = dot(sub(ps.b, p.p), p.d);
      for (const side of [-1, 1]) {
        const o = mul(p.n, side * TP / 2);
        const A0 = add(add(p.p, mul(p.d, s0)), o), A1 = add(add(p.p, mul(p.d, sd - p.door.w / 2)), o);
        const B0 = add(add(p.p, mul(p.d, sd + p.door.w / 2)), o), B1 = add(add(p.p, mul(p.d, s1)), o);
        pl([A0, A1], 0.55, 0.85, false); pl([B0, B1], 0.55, 0.85, false);
      }
      const hingeW = add(p.p, mul(p.d, sd + p.door.w / 2));
      const H = S(hingeW);
      const r = p.door.w / m;
      const ang = Math.atan2(-p.d.y, -p.d.x);
      const nAng = Math.atan2(p.n.y, p.n.x);
      const open = M.part.openAmt || 0;
      const leafA = ang + (nAng - ang) * open;
      ctx.save(); ctx.strokeStyle = PENCIL + '0.55)'; ctx.lineWidth = 0.9 * k;
      ctx.beginPath(); ctx.moveTo(H.x * k, H.y * k); ctx.lineTo((H.x + Math.cos(leafA) * r) * k, (H.y + Math.sin(leafA) * r) * k); ctx.stroke();
      ctx.setLineDash([2 * k, 2.4 * k]); ctx.lineWidth = 0.6 * k;
      ctx.beginPath(); ctx.arc(H.x * k, H.y * k, r * k, Math.min(ang, leafA), Math.max(ang, leafA)); ctx.stroke();
      ctx.restore();
    }
    // desk, sheet, chair, reader
    if (M.desk) {
      const c = V(M.desk.x, M.desk.y), d = M.desk.d, n = M.desk.n, W = M.desk.W, D = M.desk.D;
      const q = [add(add(c, mul(d, -W / 2)), mul(n, -D / 2)), add(add(c, mul(d, W / 2)), mul(n, -D / 2)), add(add(c, mul(d, W / 2)), mul(n, D / 2)), add(add(c, mul(d, -W / 2)), mul(n, D / 2))];
      pl(q, 0.5, 0.8, true);
      if (M.sheetSpot) {
        const sw = this.SW >= this.SH ? 0.42 : 0.42 * this.SW / this.SH, sh = this.SW >= this.SH ? 0.42 * this.SH / this.SW : 0.42;
        const sp = V(M.sheetSpot.x, M.sheetSpot.y);
        pl([add(sp, V(-sw / 2, -sh / 2)), add(sp, V(sw / 2, -sh / 2)), add(sp, V(sw / 2, sh / 2)), add(sp, V(-sw / 2, sh / 2))], 0.4, 0.6, true);
      }
    }
    const ch = M.chair;
    {
      const c = V(ch.x, ch.y), f = V(Math.sin(ch.rot), Math.cos(ch.rot)), r = leftN(f);
      const q = [add(add(c, mul(f, 0.23)), mul(r, 0.23)), add(add(c, mul(f, 0.23)), mul(r, -0.23)), add(add(c, mul(f, -0.23)), mul(r, -0.23)), add(add(c, mul(f, -0.23)), mul(r, 0.23))];
      pl(q, 0.6, 0.85, true);
      pl([add(add(c, mul(f, -0.27)), mul(r, 0.24)), add(add(c, mul(f, -0.27)), mul(r, -0.24))], 0.7, 1.3, false);
    }
    if (M.readerPos) {
      const rp = S(M.readerPos);
      ctx.save(); ctx.strokeStyle = PENCIL + '0.6)'; ctx.fillStyle = PENCIL + '0.18)'; ctx.lineWidth = 0.8 * k;
      ctx.beginPath(); ctx.ellipse(rp.x * k, rp.y * k, (0.24 / m) * k, (0.24 / m) * k, 0, 0, 7); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(rp.x * k, rp.y * k, (0.1 / m) * k, 0, 7); ctx.stroke();
      ctx.restore();
    }
    // footsteps
    ctx.save();
    ctx.fillStyle = PENCIL + '0.42)';
    for (const f of M.footsteps) {
      const p = S(add(V(f.x, f.y), mul(leftN(V(Math.sin(f.h), Math.cos(f.h))), f.side * 0.09)));
      ctx.save(); ctx.translate(p.x * k, p.y * k); ctx.rotate(-f.h);
      ctx.beginPath(); ctx.ellipse(0, 0, Math.max(0.7, 0.045 / m) * k, Math.max(1.3, 0.11 / m) * k, 0, 0, 7); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  housePath(k) {
    const p = new Path2D();
    if (!this.poly) return p;
    this.poly.forEach((q, i) => (i ? p.lineTo(q.x * k, q.y * k) : p.moveTo(q.x * k, q.y * k)));
    p.closePath();
    return p;
  }

  // openings cut through the ink line, drawn the way plans draw them
  drawOpenings(ctx, k, now, M) {
    const m = M.m;
    const draw = (o, kind) => {
      const h = M.edgeAt(o.c, 0.1, 0.05);
      if (!h) return;
      const e = h.e;
      const a = M.toSheet(add(e.a, mul(e.d, h.u - o.w / 2))), b = M.toSheet(add(e.a, mul(e.d, h.u + o.w / 2)));
      const d = norm(sub(b, a)), n = leftN(d);
      const t = (T / 2) / m;
      ctx.save();
      // white the ink out between the jambs
      ctx.fillStyle = PAPER;
      ctx.beginPath();
      const q = [add(a, mul(n, -t - 2.5)), add(b, mul(n, -t - 2.5)), add(b, mul(n, t + 2.5)), add(a, mul(n, t + 2.5))];
      q.forEach((p, i) => (i ? ctx.lineTo(p.x * k, p.y * k) : ctx.moveTo(p.x * k, p.y * k))); ctx.closePath();
      ctx.globalAlpha = 0.93; ctx.fill(); ctx.globalAlpha = 1;
      ctx.strokeStyle = `rgba(${INK},0.85)`; ctx.lineWidth = 1.2 * k; ctx.lineCap = 'round';
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo((a.x + n.x * s * t) * k, (a.y + n.y * s * t) * k); ctx.lineTo((a.x - n.x * s * t) * k, (a.y - n.y * s * t) * k); ctx.stroke(); }
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo((b.x + n.x * s * t) * k, (b.y + n.y * s * t) * k); ctx.lineTo((b.x - n.x * s * t) * k, (b.y - n.y * s * t) * k); ctx.stroke(); }
      ctx.lineWidth = 0.75 * k;
      if (kind === 'vent') ctx.setLineDash([1.6 * k, 1.8 * k]);
      for (const s of kind === 'window' ? [-0.55, 0, 0.55] : [-0.45, 0.45]) {
        ctx.beginPath(); ctx.moveTo((a.x + n.x * s * t) * k, (a.y + n.y * s * t) * k); ctx.lineTo((b.x + n.x * s * t) * k, (b.y + n.y * s * t) * k); ctx.stroke();
      }
      if (kind === 'lattice') {
        ctx.lineWidth = 0.5 * k;
        const L = dist(a, b);
        for (let x = 2; x < L; x += 2.5) { const p = add(a, mul(d, x)); ctx.beginPath(); ctx.moveTo((p.x + n.x * t * 0.45) * k, (p.y + n.y * t * 0.45) * k); ctx.lineTo((p.x - n.x * t * 0.45) * k, (p.y - n.y * t * 0.45) * k); ctx.stroke(); }
      }
      ctx.restore();
    };
    if (M.vent) draw(M.vent, 'vent');
    if (M.roomWindow) draw(M.roomWindow, 'lattice');
    for (const w of M.windows) draw(w, 'window');
  }

  // snapshot for textures
  renderTo(canvas, k, opts = {}) {
    canvas.width = Math.round(this.SW * k); canvas.height = Math.round(this.SH * k);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(this.bg, 0, 0, canvas.width, canvas.height);
    this.drawPlan(ctx, k, clock.now(), Object.assign({ fullNote: false }, opts));
    return canvas;
  }

  // ---------------- returning to the sheet ----------------
  enterPlanMode(dotWorld) {
    this.entered = true;
    if (this.door) { this.door.state = 'open'; this.door.angle = Math.PI / 2; this.door.touchable = true; }
    if (!this.note3T0) this.note3T0 = clock.now() + 1300;
    if (dotWorld) { const p = this.app.model.toSheet(dotWorld); this.dot = { x: p.x, y: p.y, t0: clock.now() + 700 }; }
    this.fig.sitByDoor();
  }
}

function centroidOf(pts) { const b = bbox(pts); return V(b.cx, b.cy); }

function readInsets() {
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
  document.body.appendChild(d);
  const cs = getComputedStyle(d);
  const r = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
  d.remove();
  return r;
}

// ---------------- the visitor ----------------
class Figure {
  constructor(sheet) {
    this.s = sheet;
    this.h = 34;
    this.x = -100; this.y = -100; this.face = 1;
    this.visible = false;
    this.mode = 'off';
    this.path = null;
    this.walkPh = 0; this.amp = 0;
    this.pose = {};
    this.t = 0;
  }
  setScale() {
    const M = this.s.app.model;
    this.h = M && M.m ? clamp(1.75 / M.m, 22, 58) : 34;
    this.s.feet = null;
  }

  // plan a walk to a point on the loop (arc length s)
  walkToArc(sArc, stand, then) {
    const S = this.s;
    const F = S.feetPath();
    const n = F.n;
    const it = S.feetIndex(sArc);
    const pts = [];
    if (!this.visible) {
      const total = S.loop.S[S.loop.S.length - 1];
      const D = Math.min(total * 0.42, this.h * 10);
      let best = null;
      for (const dir of [1, -1]) {
        const ia = S.feetIndex(sArc - dir * D);
        const entry = this.entryFor(F.pts[ia], F.nrm[ia]);
        if (!entry) continue;
        const score = dist(entry, F.pts[ia]);
        if (!best || score < best.score) best = { score, ia, dir, entry };
      }
      if (!best) { const ia = S.feetIndex(sArc - D); best = { ia, dir: 1, entry: V(-this.h, F.pts[ia].y) }; }
      pts.push(best.entry);
      const steps = ((it - best.ia) * best.dir + n) % n;
      for (let k = 0; k <= steps; k++) pts.push(F.pts[(best.ia + k * best.dir + n) % n]);
      this.x = best.entry.x; this.y = best.entry.y;
      this.visible = true;
    } else {
      // from where it stands, the short way round
      let ic = 0, bd = Infinity;
      for (let i = 0; i < n; i++) { const d = dist(F.pts[i], this); if (d < bd) { bd = d; ic = i; } }
      pts.push(V(this.x, this.y));
      const fwd = (it - ic + n) % n, back = (ic - it + n) % n;
      const dir = fwd <= back ? 1 : -1, steps = Math.min(fwd, back);
      for (let k = 0; k <= steps; k++) pts.push(F.pts[(ic + k * dir + n) % n]);
    }
    if (stand) pts.push(stand);
    this.path = { pts, S: arcLengths(pts, false), pos: 0, then };
    this.mode = 'walk';
  }

  entryFor(p, nOut) {
    const S = this.s, W = S.SW, H = S.SH, h = this.h;
    const cands = [];
    const ray = (dir) => {
      let t = Infinity;
      if (dir.x > 1e-3) t = Math.min(t, (W - p.x) / dir.x); if (dir.x < -1e-3) t = Math.min(t, -p.x / dir.x);
      if (dir.y > 1e-3) t = Math.min(t, (H - p.y) / dir.y); if (dir.y < -1e-3) t = Math.min(t, -p.y / dir.y);
      return add(p, mul(dir, t + h * 1.3));
    };
    cands.push(ray(nOut));
    cands.push(V(-h, p.y), V(W + h, p.y), V(p.x, H + h * 0.2), V(p.x, -h * 1.2));
    const loop = S.loop.pts;
    let best = null;
    for (const c of cands) {
      let ok = true;
      for (let i = 0; i < loop.length && ok; i++) if (segX(c, p, loop[i], loop[(i + 1) % loop.length])) ok = false;
      if (!ok) continue;
      const d = dist(c, p);
      if (!best || d < best.d) best = { d, c };
    }
    return best ? best.c : null;
  }

  // where to stand to knock on a point of the line
  standFor(q, nOut) {
    const h = this.h;
    const ws = nOut.x * nOut.x, wu = Math.pow(Math.max(0, -nOut.y), 2), wd = Math.pow(Math.max(0, nOut.y), 2);
    const sum = ws + wu + wd;
    const face = Math.abs(nOut.x) > 0.35 ? (nOut.x > 0 ? -1 : 1) : this.face;
    const side = add(add(q, mul(nOut, h * 0.21)), V(0, h * 0.52));
    const up = add(add(q, mul(nOut, h * 0.05)), V(-face * h * 0.17, 0));
    const down = add(q, V(-face * h * 0.1, h * 1.07));
    let p = V((side.x * ws + up.x * wu + down.x * wd) / sum, (side.y * ws + up.y * wu + down.y * wd) / sum);
    // never off the edge of the sheet
    p = V(clamp(p.x, h * 0.3, this.s.SW - h * 0.3), clamp(p.y, h * 1.05, this.s.SH - 3));
    return { p, face, crouch: wu / sum, reachUp: wd / sum };
  }

  outNormalAt(sArc) {
    const F = this.s.feetPath();
    return F.nrm[this.s.feetIndex(sArc)];
  }

  goKnock() {
    this.setScale();
    const D = this.s.door;
    const nOut = this.outNormalAt(D.sq);
    const st = this.standFor(D.q, nOut);
    this.knockPlan = { st, nOut, target: D.q };
    this.cancelKnock();
    this.walkToArc(D.sq, st.p, () => this.beginKnock(false));
  }
  goPoint(p, puzzled) {
    this.setScale();
    const c = closestOnPath(p, this.s.loop.pts, true, this.s.loop.S);
    const nOut = this.outNormalAt(c.s);
    this.cancelKnock();
    const stand = add(add(c.q, mul(nOut, this.h * 0.95)), V(0, this.h * 0.5 * Math.max(0, nOut.y)));
    this.walkToArc(c.s, stand, () => { this.mode = 'point'; this.target = p; this.t = 0; this.puzzled = !!puzzled; });
  }
  watch(p) {
    if (!this.visible || this.mode === 'walk') return;
    if (this.mode === 'knock' || this.mode === 'sit') return;
    this.face = p.x > this.x ? 1 : -1;
  }
  resume() { if (this.s.door && !this.s.entered && this.mode !== 'walk') this.goKnock(); }
  cancelKnock() { this.knockT = null; this.cancelTimer2(); }
  knockOff() { this.cancelKnock(); this.mode = 'stand'; this.pose = {}; }

  beginKnock(again) {
    const S = this.s;
    const kp = this.knockPlan;
    if (!kp) return;
    this.face = kp.st.face;
    this.mode = 'knock';
    this.t = 0;
    this.knockT = { t0: clock.now(), again, hits: [0, 0, 0] };
    // after a long silence, a visitor knocks once more
    this.cancelTimer2();
    if (!again) this.timer2 = clock.after(46000, () => { if (this.mode === 'wait' && S.door && S.door.state === 'closed' && !S.app.busy && S.active) this.beginKnock(true); });
  }
  cancelTimer2() { if (this.timer2) { clock.cancel(this.timer2); this.timer2 = null; } }

  sitByDoor() {
    this.setScale();
    const D = this.s.door;
    if (!D) return;
    const nOut = this.outNormalAt(D.sq);
    const st = this.standFor(D.q, nOut);
    this.knockPlan = { st, nOut, target: D.q };
    const along = norm(sub(D.free, D.hinge));
    const p = add(st.p, mul(along, -this.h * 0.55));
    this.x = p.x; this.y = p.y; this.visible = true;
    this.face = dot(sub(D.q, p), V(1, 0)) >= 0 ? 1 : -1;
    this.mode = 'sit'; this.pose = {};
  }
  afterEdit(info) {
    this.setScale();
    const S = this.s;
    const mid = info && info.mid ? info.mid : S.door.q;
    const c = closestOnPath(mid, S.loop.pts, true, S.loop.S);
    const nOut = this.outNormalAt(c.s);
    const look = add(add(c.q, mul(nOut, this.h * 0.6)), V(0, this.h * 0.5 * Math.max(0, nOut.y)));
    this.walkToArc(c.s, look, () => {
      this.mode = 'look'; this.target = c.q; this.t = 0;
      S.app.timer(1500, () => {
        const D = S.door;
        const nO = this.outNormalAt(D.sq);
        const st = this.standFor(D.q, nO);
        this.knockPlan = { st, nOut: nO, target: D.q };
        this.walkToArc(D.sq, st.p, () => { this.face = st.face; this.gesture(); S.door.touchable = true; });
      });
    });
  }
  gesture() { this.mode = 'gesture'; this.t = 0; }
  enter() {
    const D = this.s.door;
    if (!D) return;
    const h = this.h;
    const nOut = mul(D.n, -1);
    const sill = add(D.c, mul(nOut, h * 0.16));
    const inside = add(D.c, mul(D.n, h * 0.9));
    // feet sit below the body; keep the path at the door's height on the sheet
    const pts = [V(this.x, this.y), add(sill, V(0, h * 0.12 * Math.abs(D.n.x))), add(inside, V(0, h * 0.12 * Math.abs(D.n.x)))];
    this.path = { pts, S: arcLengths(pts, false), pos: 0, then: () => { this.mode = 'fading'; this.t = 0; } };
    this.mode = 'walk';
  }

  update(dt, now) {
    if (!this.visible) return;
    this.t += dt;
    const h = this.h;
    if (this.mode === 'walk' && this.path) {
      const P = this.path;
      const speed = h * 2.1;
      P.pos += speed * dt;
      const total = P.S[P.S.length - 1];
      const q = pointAt(P.pts, false, P.S, P.pos);
      const dx = q.x - this.x;
      if (Math.abs(dx) > speed * dt * 0.35) this.face = dx > 0 ? 1 : -1;
      this.x = q.x; this.y = q.y;
      this.amp = Math.min(0.55, this.amp + dt * 3);
      this.walkPh += (speed * dt) / (h * 0.3);
      if (P.pos >= total) {
        this.path = null;
        const then = P.then;
        this.mode = 'stand'; this.t = 0;
        if (then) then();
      }
    } else {
      this.amp = Math.max(0, this.amp - dt * 4);
      this.walkPh += dt * 2;
      if (this.amp < 0.02) this.walkPh = 0;
    }
  }

  draw(ctx, k, now) {
    if (!this.visible) return;
    const h = this.h;
    const pose = { walk: this.walkPh, amp: this.amp, bob: Math.abs(Math.sin(this.walkPh)) * this.amp * -0.02 };
    const breathe = Math.sin(now / 900) * 0.004;
    if (this.mode === 'knock' || this.mode === 'wait') {
      const kp = this.knockPlan;
      const tt = this.knockT ? (now - this.knockT.t0) / 1000 : 99;
      pose.crouch = kp.st.crouch * smooth((tt - 0.1) / 0.5) * (tt > 3.4 ? 1 - smooth((tt - 3.4) / 0.6) : 1);
      const aim = aimAngle(this.x, this.y, h, this.face, kp.target.x, kp.target.y, pose.crouch * 0.45);
      // raise, three knocks, a pause, lower
      const raise = smooth((tt - 0.55) / 0.35) * (1 - smooth((tt - 2.45) / 0.45));
      const hitAt = [1.05, 1.41, 1.74];
      let bend = 0.55;
      for (let i = 0; i < 3; i++) {
        const d = tt - hitAt[i];
        if (d > -0.14 && d < 0.12) bend = 0.55 - 0.42 * Math.exp(-Math.pow(d / 0.05, 2));
        if (d >= 0 && this.knockT && !this.knockT.hits[i]) {
          this.knockT.hits[i] = 1;
          this.s.knockFx(kp.target, kp.nOut, this.knockT.again);
          if (i === 0 && this.s.door && this.s.door.state === 'closed') this.s.door.touchable = true;
        }
      }
      const reachA = aim.a - (aim.d < 0.36 ? 0.5 : 0.15);
      pose.arm = [0.06 + (reachA - 0.06) * raise, 0.15 + (bend - 0.15) * raise];
      pose.back = [0.04, 0.12];
      pose.lean = (kp.st.reachUp ? -0.06 : 0.03) * raise;
      pose.bob = breathe * (tt > 3 ? 1 : 0);
      if (tt > 2.9 && this.mode === 'knock') this.mode = 'wait';
      pose.head = tt > 4.5 ? Math.sin(now / 2600) * 0.3 : 0.5;
    } else if (this.mode === 'point') {
      const u = smooth(this.t / 0.5);
      const aim = aimAngle(this.x, this.y, h, this.target.x > this.x ? 1 : -1, this.target.x, this.target.y);
      this.face = this.target.x > this.x ? 1 : -1;
      if (this.puzzled) { pose.arm = [0.1, 0.1]; pose.back = [0.1, 0.1]; pose.head = Math.sin(this.t * 2) * 0.6; }
      else { pose.arm = [0.06 + (aim.a - 0.06) * u, 0.1 * (1 - u)]; pose.back = [0.05, 0.1]; pose.lean = 0.06 * u; }
      pose.bob = breathe;
    } else if (this.mode === 'gesture') {
      const u = smooth(this.t / 0.7) * (1 - smooth((this.t - 2.6) / 0.6));
      pose.arm = [0.06 + 1.15 * u, 0.25 - 0.2 * u];
      pose.lean = 0.16 * u;
      pose.back = [0.05, 0.1];
      if (this.t > 3.3) this.mode = 'stand';
    } else if (this.mode === 'sit') {
      pose.sit = 1; pose.arm = [0.7, -0.4]; pose.back = [0.6, -0.3]; pose.bob = breathe;
    } else if (this.mode === 'look') {
      pose.head = 0.6; pose.lean = 0.05; pose.bob = breathe;
      pose.arm = [0.05, 0.1];
    } else {
      pose.bob = breathe;
    }
    let alpha = 1;
    if (this.mode === 'fading') { alpha = 1 - smooth(this.t / 0.45); if (alpha <= 0) { this.visible = false; return; } }
    drawFigure(ctx, this.x, this.y, h, this.face, pose, k, alpha);
  }
}
