// The house: one polygon shared by the plan on the sheet and the rooms below it.
import {
  V, add, sub, mul, dot, cross, len, dist, norm, lerp, leftN, clamp, area, bbox, centroid,
  pointInPoly, closestOnSeg, offsetPoly, lineIntervals, segClear, perimeter, segX,
} from './geom.js';
import { sunAt, sunsetMinutes, madinahToday } from './solar.js';

export const T = 0.36;      // outer wall thickness
export const TP = 0.2;      // partition thickness
export const HH = 3.15;     // ceiling height
export const EYE = 1.58;
export const DOOR_W = 0.95;
export const ROOMDOOR_W = 0.9;

export class Model {
  constructor(sheetW, sheetH) {
    this.SW = sheetW; this.SH = sheetH;
    this.day = madinahToday();
    this.sunset = sunsetMinutes(this.day);
    this.tMin = this.sunset - 255;
    this.tMax = this.sunset - 3;
    this.t0 = this.sunset - 150;
    this.time = this.t0;
    this.windows = [];
    this.footsteps = [];
    this.readerHome = false;
    this.version = 0;
    this.visits = 0;
  }

  toWorld(p) { return { x: (p.x - this.SW / 2) * this.m, y: (p.y - this.SH / 2) * this.m }; }
  toSheet(w) { return { x: w.x / this.m + this.SW / 2, y: w.y / this.m + this.SH / 2 }; }
  sun(t = this.time) { return sunAt(this.day, t); }

  // ---------- first layout from the drawn polygon ----------
  plan(polySheet) {
    const A = Math.abs(area(polySheet));
    let m = 11.2 / Math.sqrt(A);
    const rIn = inradius(polySheet);
    if (rIn * m < 2.45) m = Math.min(m * 1.75, 2.45 / rIn);
    const side = Math.sqrt(A) * m;
    if (side > 17) m *= 17 / side;
    if (side < 8.5) m *= 8.5 / side;
    this.m = m;
    this.poly = polySheet.map((p) => this.toWorld(p));
    this._edges();
    this._layout();
    this.version++;
    return true;
  }

  _edges() {
    const P = this.poly, n = P.length;
    this.edges = [];
    for (let i = 0; i < n; i++) {
      const a = P[i], b = P[(i + 1) % n];
      const d = norm(sub(b, a));
      this.edges.push({ i, a, b, d, nIn: leftN(d), L: dist(a, b) });
    }
    this.inner = offsetPoly(P, T / 2, 3);
    this.outer = offsetPoly(P, -T / 2, 3);
    for (const e of this.edges) {
      const n2 = this.poly.length;
      const ia = this.inner[e.i], ib = this.inner[(e.i + 1) % n2];
      const oa = this.outer[e.i], ob = this.outer[(e.i + 1) % n2];
      e.uIn0 = dot(sub(ia, e.a), e.d); e.uIn1 = dot(sub(ib, e.a), e.d);
      e.uOut0 = dot(sub(oa, e.a), e.d); e.uOut1 = dot(sub(ob, e.a), e.d);
      e.u0 = Math.max(e.uIn0, e.uOut0); e.u1 = Math.min(e.uIn1, e.uOut1);
    }
  }

  // depth of free space from an edge's inner face along its inward normal
  _depth(e, u) {
    const o = add(add(e.a, mul(e.d, u)), mul(e.nIn, T / 2 + 0.01));
    let best = Infinity;
    const far = add(o, mul(e.nIn, 200));
    const P = this.poly;
    for (let j = 0; j < P.length; j++) {
      if (j === e.i) continue;
      const x = segX(o, far, P[j], P[(j + 1) % P.length]);
      if (x) best = Math.min(best, x.t * 200 - T / 2);
    }
    return best;
  }

  _chooseCorridor() {
    const hs = [0, 30, 60].map((k) => { const s = this.sun(this.t0 + k).dir; return norm(V(s.x, s.z)); });
    let best = null;
    for (const e of this.edges) {
      if (e.L < 2.2) continue;
      const nOut = mul(e.nIn, -1);
      const f = hs.reduce((a, h) => a + dot(nOut, h), 0) / hs.length;
      const depth = Math.min(this._depth(e, e.L * 0.35), this._depth(e, e.L * 0.5), this._depth(e, e.L * 0.65));
      let s = Math.min(e.L, 11) * Math.max(0.02, f + 0.25) * (0.75 + 0.25 * Math.abs(nOut.x));
      if (f < 0.12) s *= 0.15;
      if (depth < 3.4) s *= 0.5;
      if (e.L < 4.4) s *= 0.5;
      if (!best || s > best.s) best = { e, s, depth };
    }
    if (!best) { const e = this.edges.reduce((a, b) => (b.L > a.L ? b : a)); best = { e, depth: this._depth(e, e.L / 2) }; }
    return best;
  }

  _layout() {
    const { e: E, depth } = this._chooseCorridor();
    this.E = E;
    const wc = clamp(depth * 0.38, 1.75, 2.4);
    const pLine = add(E.a, mul(E.nIn, T / 2 + wc + TP / 2));
    let part = null;
    if (depth - wc - TP > 2.3) {
      const ivs = lineIntervals(this.poly, pLine, E.d);
      let bestIv = null, bestOv = -1;
      for (const iv of ivs) {
        const ov = Math.min(iv[1], E.u1) - Math.max(iv[0], E.u0);
        if (ov > bestOv) { bestOv = ov; bestIv = iv; }
      }
      if (bestIv && bestOv > 3.2) part = { p: pLine, d: E.d, n: E.nIn, s0: bestIv[0], s1: bestIv[1] };
    }
    // corridor span along E
    let cu0 = E.uIn0 + 0.05, cu1 = E.uIn1 - 0.05;
    if (part) { cu0 = Math.max(cu0, part.s0 + TP / 2); cu1 = Math.min(cu1, part.s1 - TP / 2); }
    if (cu1 - cu0 < 3) { cu0 = E.uIn0 + 0.05; cu1 = E.uIn1 - 0.05; }
    const Lc = cu1 - cu0;
    // which end gets the entrance: the one whose outside is more open on the sheet
    const atA = true;
    const uDoor = atA ? cu0 + Math.min(1.05, Lc * 0.2) + DOOR_W / 2 - 0.1 : cu1 - 1.0;
    const hingeU = uDoor - DOOR_W / 2;
    this.door = { c: add(E.a, mul(E.d, uDoor)), w: DOOR_W, hingeSide: -1, open: true };
    let uChair = uDoor + clamp((cu1 - uDoor) * 0.5, 2.6, 4.4);
    uChair = clamp(uChair, uDoor + 1.6, cu1 - 0.75);
    let uRoom = Math.min(uChair + 1.6, cu1 - ROOMDOOR_W / 2 - 0.15);
    if (uRoom - uChair < 0.9) uRoom = Math.min(cu1 - ROOMDOOR_W / 2 - 0.1, uChair + 0.9);
    const cd = clamp(wc * 0.64, 0.95, 1.5);
    const chairPos = add(add(E.a, mul(E.d, uChair)), mul(E.nIn, T / 2 + cd));
    const face = Math.atan2(-E.nIn.x, -E.nIn.y); // heading toward the wall
    this.chair = { x: chairPos.x, y: chairPos.y, rot: face, home: false };
    this.wc = wc;
    this.corr = { cu0, cu1, uChair, uDoor, hingeU };
    if (part) {
      part.door = { c: add(part.p, mul(part.d, uRoom)), w: ROOMDOOR_W };
      part.open = false;
      part.ref = part.door.c;
    }
    this.part = part;

    // the small high opening that is lighting the wall above the reader
    this.vent = this._placeVent();
    // pencil mark of a window that would put light on the page
    this.mark = this._placeMark();
    this.mark2 = null;
    // the room: desk and the reader's home
    this._placeDesk();
    this._placeRoomWindow();
  }

  bookPoint(chair = this.chair) {
    const f = { x: Math.sin(chair.rot), y: Math.cos(chair.rot) };
    return { x: chair.x + f.x * 0.4, y: 0.7, z: chair.y + f.y * 0.4 };
  }

  // ray from a 3D point toward the sun, hits the inner face plane of edge e
  _toWall(e, P, s, extra = 0) {
    const hN = dot(V(s.x, s.z), e.nIn);
    if (hN > -0.05) return null;
    const dn = dot(sub(V(P.x, P.z), e.a), e.nIn) - T / 2 + extra;
    const lam = dn / -hN;
    const X = { x: P.x + s.x * lam, y: P.y + s.y * lam, z: P.z + s.z * lam };
    return { u: dot(sub(V(X.x, X.z), e.a), e.d), v: X.y };
  }

  _placeVent() {
    const E = this.E, s = this.sun(this.t0).dir;
    const uC = this.corr.uChair;
    const off = this.part ? T / 2 + this.wc : T / 2 + this.wc + 0.6;
    for (const h of [2.0, 1.75, 2.3, 1.5, 2.55]) {
      for (const du of [0, 0.35, -0.35, 0.7, -0.7]) {
        const p2 = add(add(E.a, mul(E.d, uC + du)), mul(E.nIn, off));
        const hit = this._toWall(E, { x: p2.x, y: h, z: p2.y }, s);
        if (!hit) continue;
        if (hit.v > 2.0 && hit.v < HH - 0.4 && hit.u > this.corr.cu0 + 0.45 && hit.u < this.corr.cu1 - 0.35 && Math.abs(hit.u - this.corr.uDoor) > 0.95)
          return { c: add(E.a, mul(E.d, hit.u)), v: hit.v, w: 0.56, h: 0.5 };
      }
    }
    return { c: add(E.a, mul(E.d, uC)), v: HH - 0.55, w: 0.56, h: 0.5 };
  }

  _placeMark() {
    // A window whose top edge meets the sunlight that will reach the page a little later this
    // afternoon: cut as marked, the light first lands short of the page, and climbs onto it as
    // the sun goes down (or as the window slides up).
    const E = this.E, B = this.bookPoint();
    const ventU = this.vent ? dot(sub(this.vent.c, E.a), E.d) : -99;
    const now = this._toWall(E, B, this.sun(this.t0).dir);
    let best = null;
    for (let t = this.t0 + 18; t < this.tMax - 8; t += 2) {
      const hit = this._toWall(E, B, this.sun(t).dir);
      if (!hit) continue;
      const ok = hit.v > 0.7 && hit.v < 1.75 && hit.u > this.corr.cu0 + 0.6 && hit.u < this.corr.cu1 - 0.6 &&
        Math.abs(hit.u - this.corr.uDoor) > 1.3 && (Math.abs(hit.u - ventU) > 0.75 || hit.v < 1.5) &&
        (!now || now.v - hit.v > 0.07);
      if (!ok) continue;
      const score = -Math.abs(t - (this.t0 + 34));
      if (!best || score > best.score) best = { score, t, u: hit.u, v: hit.v };
    }
    const w = 0.72;
    if (best) {
      // the head of the window must clear the ray at the outside face of the wall, frame included
      const out = this._toWall(E, B, this.sun(best.t).dir, T);
      const v1 = (out ? out.v : best.v + 0.15) + 0.07, v0 = Math.max(0.42, v1 - 0.85);
      return { c: add(E.a, mul(E.d, best.u)), w, v0, v1, t: best.t };
    }
    // no hour works from here: mark the wall in front of the reader all the same
    for (let t = this.tMin + 10; t < this.tMax - 6; t += 3) {
      const hit = this._toWall(E, B, this.sun(t).dir);
      if (hit && hit.v > 0.6 && hit.v < 2 && hit.u > this.corr.cu0 + 0.5 && hit.u < this.corr.cu1 - 0.5) {
        const v0 = clamp(hit.v - 0.36, 0.16, HH - 1.1);
        return { c: add(E.a, mul(E.d, hit.u)), w, v0, v1: v0 + 0.72, t };
      }
    }
    const u = clamp(this.corr.uChair, this.corr.cu0 + 0.6, this.corr.cu1 - 0.6);
    return { c: add(E.a, mul(E.d, u)), w, v0: 0.7, v1: 1.42, t: this.t0 + 30, none: true };
  }

  roomSide(p) {
    if (!this.part) return true;
    return dot(sub(p, this.part.p), this.part.n) > 0;
  }

  _placeDesk() {
    const inner = offsetPoly(this.poly, T / 2 + 0.04, 3);
    const W = 1.3, D = 0.66;
    const doorC = this.part ? add(this.part.door.c, mul(this.part.n, 0.5)) : null;
    const chair0 = V(this.chair.x, this.chair.y);
    let best = null;
    for (const e of this.edges) {
      if (e === this.E && this.part) continue;
      if (e.L < 1.7) continue;
      for (let u = e.u0 + 0.75; u <= e.u1 - 0.75; u += 0.35) {
        const c = add(add(e.a, mul(e.d, u)), mul(e.nIn, T / 2 + D / 2 + 0.04));
        const corners = [
          add(add(c, mul(e.d, -W / 2)), mul(e.nIn, -D / 2)), add(add(c, mul(e.d, W / 2)), mul(e.nIn, -D / 2)),
          add(add(c, mul(e.d, W / 2)), mul(e.nIn, D / 2 + 0.75)), add(add(c, mul(e.d, -W / 2)), mul(e.nIn, D / 2 + 0.75)),
        ];
        if (!corners.every((q) => pointInPoly(q, inner))) continue;
        if (this.part && !corners.every((q) => dot(sub(q, this.part.p), this.part.n) > TP / 2 + 0.12)) continue;
        if (!this.part && dist(c, chair0) < 3) continue;
        let score = 0;
        if (doorC) {
          const dd = dist(c, doorC);
          if (dd < 1.4) continue;
          score -= Math.abs(dd - 3.2);
          if (segClear(doorC, c, this.wallSegs(true), 0.05)) score += 2.5;
        } else score += dist(c, chair0) * 0.3;
        if (!best || score > best.score) best = { score, c, e, u };
      }
    }
    if (!best) {
      // somewhere free, facing anywhere
      const b = bbox(inner);
      let bp = null;
      for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) {
        const q = V(b.x0 + (b.w * (i + 0.5)) / 24, b.y0 + (b.h * (j + 0.5)) / 24);
        if (!pointInPoly(q, inner)) continue;
        if (this.part && !this.roomSide(q)) continue;
        let clr = Infinity;
        for (const e of this.edges) clr = Math.min(clr, closestOnSeg(q, e.a, e.b).d);
        const sc = Math.min(clr, 1.6) + dist(q, chair0) * 0.05;
        if (!bp || sc > bp.sc) bp = { sc, q };
      }
      const e = this.edges[0];
      best = { c: bp ? bp.q : centroid(this.poly), e, u: 0, free: true };
    }
    const e = best.e;
    const rot = Math.atan2(e.nIn.x, e.nIn.y) + Math.PI; // desk front faces into the room
    this.desk = { x: best.c.x, y: best.c.y, d: e.d, n: e.nIn, W, D, rot };
    // the reader's seat at home, and the sheet on the desk
    const seat = add(add(best.c, mul(e.d, -0.3)), mul(e.nIn, D / 2 + 0.3));
    this.homeChair = { x: seat.x, y: seat.y, rot: Math.atan2(-e.nIn.x, -e.nIn.y) };
    const sp = add(add(best.c, mul(e.d, 0.34)), mul(e.nIn, 0.06));
    this.sheetSpot = { x: sp.x, y: sp.y };
  }

  _placeRoomWindow() {
    const hs = norm(V(this.sun(this.t0).dir.x, this.sun(this.t0).dir.z));
    let best = null;
    for (const e of this.edges) {
      if (e === this.E) continue;
      const mid = add(e.a, mul(e.d, (e.u0 + e.u1) / 2));
      if (this.part && !this.roomSide(add(mid, mul(e.nIn, 0.5)))) continue;
      if (e.u1 - e.u0 < 2.0) continue;
      const f = dot(mul(e.nIn, -1), hs);
      const deskOnIt = this.desk && this.desk.d && Math.abs(dot(this.desk.n, e.nIn) - 1) < 1e-3 && closestOnSeg(V(this.desk.x, this.desk.y), e.a, e.b).d < 0.8;
      const s = f + (deskOnIt ? -0.6 : 0) + 0.05 * Math.min(e.L, 6);
      if (!best || s > best.s) best = { s, e };
    }
    this.roomWindow = null;
    if (best) {
      const e = best.e;
      let u = (e.u0 + e.u1) / 2;
      const deskU = dot(sub(V(this.desk.x, this.desk.y), e.a), e.d);
      if (Math.abs(dot(this.desk.n, e.nIn) - 1) < 1e-3 && Math.abs(deskU - u) < 1.2) u = deskU > u ? Math.max(e.u0 + 0.9, deskU - 1.5) : Math.min(e.u1 - 0.9, deskU + 1.5);
      this.roomWindow = { c: add(e.a, mul(e.d, u)), w: 1.05, v0: 0.95, v1: 2.25, lattice: true };
    }
  }

  // ---------- after a wall is redrawn ----------
  edit(polySheet) {
    const oldPoly = this.poly;
    this.poly = polySheet.map((p) => this.toWorld(p));
    this._edges();
    const snap = (o) => {
      const h = this.edgeAt(o.c, 0.09, o.w / 2 + 0.25);
      if (!h) return false;
      o.c = add(h.e.a, mul(h.e.d, h.u));
      return true;
    };
    // the entrance survives: if its wall moved, it slides to the nearest wall
    if (!snap(this.door)) {
      let bestE = null;
      for (const e of this.edges) {
        if (e.u1 - e.u0 < DOOR_W + 0.6) continue;
        const c = closestOnSeg(this.door.c, add(e.a, mul(e.d, e.u0 + 0.75)), add(e.a, mul(e.d, e.u1 - 0.75)));
        if (!bestE || c.d < bestE.d) bestE = { d: c.d, q: c.q };
      }
      if (bestE) this.door.c = bestE.q;
    }
    this.vent = snap(this.vent) ? this.vent : null;
    this.windows = this.windows.filter(snap);
    if (this.roomWindow && !snap(this.roomWindow)) this.roomWindow = null;
    if (this.mark && !snap(this.mark)) this.mark = null;
    const doorEdge = this.edgeAt(this.door.c, 0.09, 0.5);
    if (doorEdge) this.E = doorEdge.e;
    // the partition keeps its line and meets the new walls
    if (this.part) {
      const ivs = lineIntervals(this.poly, this.part.p, this.part.d);
      const s = dot(sub(this.part.ref, this.part.p), this.part.d);
      const iv = ivs.find((q) => q[0] < s - 0.6 && q[1] > s + 0.6);
      if (iv && pointInPoly(this.part.ref, this.poly)) { this.part.s0 = iv[0]; this.part.s1 = iv[1]; this.part.gone = false; }
      else this.part.gone = true;
    }
    // furniture stays where it is, nudged off any wall that moved onto it
    const inner = offsetPoly(this.poly, T / 2 + 0.05, 3);
    const keepIn = (o, r) => {
      const p = V(o.x, o.y);
      if (pointInPoly(p, inner) && this.edges.every((e) => closestOnSeg(p, e.a, e.b).d > T / 2 + r)) return;
      let q = p;
      if (!pointInPoly(p, inner)) {
        let best = null;
        for (let i = 0; i < inner.length; i++) {
          const c = closestOnSeg(p, inner[i], inner[(i + 1) % inner.length]);
          if (!best || c.d < best.d) best = c;
        }
        const cen = centroid(inner);
        q = lerp(best.q, cen, Math.min(0.5, (r + 0.15) / Math.max(0.01, dist(best.q, cen))));
      }
      o.x = q.x; o.y = q.y;
    };
    if (this.desk) keepIn(this.desk, 0.45);
    keepIn(this.chair, 0.35);
    if (this.homeChair) keepIn(this.homeChair, 0.3);
    if (this.sheetSpot && this.desk) {
      const e = { d: this.desk.d, n: this.desk.n };
      const sp = add(add(V(this.desk.x, this.desk.y), mul(e.d, 0.34)), mul(e.n, 0.06));
      this.sheetSpot = { x: sp.x, y: sp.y };
      const seat = add(add(V(this.desk.x, this.desk.y), mul(e.d, -0.3)), mul(e.n, this.desk.D / 2 + 0.3));
      if (this.chair.home) { this.chair.x = seat.x; this.chair.y = seat.y; }
      this.homeChair.x = seat.x; this.homeChair.y = seat.y;
    }
    this.footsteps = this.footsteps.filter((f) => pointInPoly(V(f.x, f.y), this.poly));
    this.version++;
    this.lastEditOld = oldPoly;
    return true;
  }

  edgeAt(c, tol = 0.09, margin = 0.3) {
    let best = null;
    for (const e of this.edges) {
      const q = closestOnSeg(c, e.a, e.b);
      if (q.d > tol) continue;
      const u = q.t * e.L;
      if (u < e.u0 + margin - 0.02 || u > e.u1 - margin + 0.02) continue;
      if (!best || q.d < best.d) best = { e, u, d: q.d };
    }
    return best;
  }

  // openings on each outer edge, for the builder
  openingsOn(e) {
    const out = [];
    const add1 = (o, kind, v0, v1) => {
      const q = closestOnSeg(o.c, e.a, e.b);
      if (q.d > 0.09) return;
      const u = q.t * e.L;
      out.push({ kind, u0: u - o.w / 2, u1: u + o.w / 2, v0, v1, ref: o });
    };
    add1(this.door, 'door', 0, 2.2);
    if (this.vent) add1(this.vent, 'vent', this.vent.v - this.vent.h / 2, this.vent.v + this.vent.h / 2);
    if (this.roomWindow) add1(this.roomWindow, 'lattice', this.roomWindow.v0, this.roomWindow.v1);
    for (const w of this.windows) add1(w, 'window', w.v0, w.v1);
    return out.sort((a, b) => a.u0 - b.u0);
  }

  partSeg() {
    if (!this.part || this.part.gone) return null;
    const p = this.part;
    return { a: add(p.p, mul(p.d, p.s0)), b: add(p.p, mul(p.d, p.s1)) };
  }

  // wall segments for walking and line-of-sight
  wallSegs(ignoreRoomDoor = false, doorOpen = false) {
    const segs = [];
    for (const e of this.edges) {
      const ops = this.openingsOn(e).filter((o) => o.kind === 'door' && doorOpen);
      let u = 0;
      for (const o of ops) { segs.push({ a: add(e.a, mul(e.d, u)), b: add(e.a, mul(e.d, o.u0)), r: T / 2 }); u = o.u1; }
      segs.push({ a: add(e.a, mul(e.d, u)), b: e.b, r: T / 2 });
    }
    const ps = this.partSeg();
    if (ps) {
      const p = this.part;
      const sd = dot(sub(p.door.c, p.p), p.d);
      if (p.open || ignoreRoomDoor) {
        segs.push({ a: ps.a, b: add(p.p, mul(p.d, sd - p.door.w / 2)), r: TP / 2 });
        segs.push({ a: add(p.p, mul(p.d, sd + p.door.w / 2)), b: ps.b, r: TP / 2 });
      } else segs.push({ a: ps.a, b: ps.b, r: TP / 2 });
    }
    return segs;
  }

  obstacles(readerPos) {
    const segs = this.wallSegs(false, false);
    const box = (cx, cy, d, n, W, D, r) => {
      const c = V(cx, cy);
      const q = [add(add(c, mul(d, -W / 2)), mul(n, -D / 2)), add(add(c, mul(d, W / 2)), mul(n, -D / 2)), add(add(c, mul(d, W / 2)), mul(n, D / 2)), add(add(c, mul(d, -W / 2)), mul(n, D / 2))];
      for (let i = 0; i < 4; i++) segs.push({ a: q[i], b: q[(i + 1) % 4], r });
    };
    if (this.desk) box(this.desk.x, this.desk.y, this.desk.d, this.desk.n, this.desk.W, this.desk.D, 0.02);
    const ch = this.chair;
    segs.push({ a: V(ch.x, ch.y), b: V(ch.x, ch.y), r: 0.3 });
    if (readerPos) segs.push({ a: readerPos, b: readerPos, r: 0.26 });
    return segs;
  }

  navNodes(r) {
    const nodes = [];
    for (const q of offsetPoly(this.poly, T / 2 + r + 0.08, 2.5)) nodes.push(q);
    const ps = this.partSeg();
    if (ps) {
      const p = this.part, sd = dot(sub(p.door.c, p.p), p.d);
      const dc = add(p.p, mul(p.d, sd));
      for (const k of [-1, 1]) { nodes.push(add(dc, mul(p.n, k * 0.55))); nodes.push(add(dc, mul(p.n, k * 1.05))); }
      for (const end of [ps.a, ps.b]) for (const k of [-1, 1]) nodes.push(add(end, mul(p.n, k * (TP / 2 + r + 0.1))));
    }
    if (this.desk) {
      const c = V(this.desk.x, this.desk.y), d = this.desk.d, n = this.desk.n;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) nodes.push(add(add(c, mul(d, sx * (this.desk.W / 2 + r + 0.1))), mul(n, sy * (this.desk.D / 2 + r + 0.1))));
    }
    const ch = this.chair;
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; nodes.push(V(ch.x + Math.cos(a) * (0.3 + r + 0.1), ch.y + Math.sin(a) * (0.3 + r + 0.1))); }
    return nodes.filter((q) => pointInPoly(q, this.poly));
  }

  entryPose() {
    const h = this.edgeAt(this.door.c, 0.1, 0.2);
    const e = h ? h.e : this.E;
    const p = add(this.door.c, mul(e.nIn, T / 2 + 0.62));
    return { p, e };
  }

  // light-patch polygon on the floor for a rectangular opening (for the plan)
  floorPatch(o, e, s) {
    if (s.y <= 0.01) return null;
    const hN = dot(V(s.x, s.z), e.nIn);
    if (hN > -0.05) return null;
    const out = [];
    const u = dot(sub(o.c, e.a), e.d);
    for (const [du, v] of [[-o.w / 2, o.v0], [o.w / 2, o.v0], [o.w / 2, o.v1], [-o.w / 2, o.v1]]) {
      const P = add(add(e.a, mul(e.d, u + du)), mul(e.nIn, T / 2));
      const lam = v / s.y;
      out.push(V(P.x - s.x * lam, P.y - s.z * lam));
    }
    return out;
  }
}

// largest inscribed circle radius (coarse)
export function inradius(poly) {
  const b = bbox(poly);
  let best = 0;
  const N = 28;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const q = V(b.x0 + (b.w * (i + 0.5)) / N, b.y0 + (b.h * (j + 0.5)) / N);
    if (!pointInPoly(q, poly)) continue;
    let d = Infinity;
    for (let k = 0; k < poly.length; k++) d = Math.min(d, closestOnSeg(q, poly[k], poly[(k + 1) % poly.length]).d);
    if (d > best) best = d;
  }
  return best;
}
