// Plane geometry shared by the sheet and the house.
// Points are {x, y}. On the sheet y grows downward; in the house y is world z.
// Both frames have the same handedness, so a polygon with positive shoelace
// area has its interior on the left of every edge: inward normal (-e.y, e.x).

export const V = (x, y) => ({ x, y });
export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a, s) => ({ x: a.x * s, y: a.y * s });
export const dot = (a, b) => a.x * b.x + a.y * b.y;
export const cross = (a, b) => a.x * b.y - a.y * b.x;
export const len = (a) => Math.hypot(a.x, a.y);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const norm = (a) => { const l = Math.hypot(a.x, a.y) || 1; return { x: a.x / l, y: a.y / l }; };
export const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const leftN = (d) => ({ x: -d.y, y: d.x });
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const ease = (t) => { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };

export function area(poly) {
  let s = 0;
  for (let i = 0, n = poly.length; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

export function perimeter(poly, closed = true) {
  let s = 0;
  const n = poly.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) s += dist(poly[i], poly[(i + 1) % n]);
  return s;
}

export function bbox(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { if (p.x < x0) x0 = p.x; if (p.y < y0) y0 = p.y; if (p.x > x1) x1 = p.x; if (p.y > y1) y1 = p.y; }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, diag: Math.hypot(x1 - x0, y1 - y0) };
}

export function centroid(poly) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, n = poly.length; i < n; i++) {
    const p = poly[i], q = poly[(i + 1) % n];
    const c = p.x * q.y - q.x * p.y;
    a += c; cx += (p.x + q.x) * c; cy += (p.y + q.y) * c;
  }
  if (Math.abs(a) < 1e-9) { const b = bbox(poly); return { x: b.cx, y: b.cy }; }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

export function pointInPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

// Proper intersection of segments ab and cd. Returns {t, u, p} or null.
export function segX(a, b, c, d) {
  const r = sub(b, a), s = sub(d, c);
  const den = cross(r, s);
  if (Math.abs(den) < 1e-12) return null;
  const ca = sub(c, a);
  const t = cross(ca, s) / den, u = cross(ca, r) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { t, u, p: { x: a.x + r.x * t, y: a.y + r.y * t } };
}

export function lineX(p1, d1, p2, d2) {
  const den = cross(d1, d2);
  if (Math.abs(den) < 1e-12) return null;
  const t = cross(sub(p2, p1), d2) / den;
  return { x: p1.x + d1.x * t, y: p1.y + d1.y * t, t };
}

export function closestOnSeg(p, a, b) {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  let t = l2 > 0 ? dot(sub(p, a), ab) / l2 : 0;
  t = clamp(t, 0, 1);
  const q = { x: a.x + ab.x * t, y: a.y + ab.y * t };
  return { t, q, d: dist(p, q) };
}

export function segSegDist(a, b, c, d) {
  if (segX(a, b, c, d)) return 0;
  return Math.min(closestOnSeg(a, c, d).d, closestOnSeg(b, c, d).d, closestOnSeg(c, a, b).d, closestOnSeg(d, a, b).d);
}

// cumulative arc length of a polyline (closed adds the closing segment)
export function arcLengths(pts, closed) {
  const s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + dist(pts[i - 1], pts[i]));
  if (closed) s.push(s[pts.length - 1] + dist(pts[pts.length - 1], pts[0]));
  return s;
}

// closest point on a polyline/loop; returns {d, i, t, q, s}
export function closestOnPath(p, pts, closed, S) {
  S = S || arcLengths(pts, closed);
  let best = { d: Infinity };
  const n = pts.length, m = closed ? n : n - 1;
  for (let i = 0; i < m; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const c = closestOnSeg(p, a, b);
    if (c.d < best.d) best = { d: c.d, i, t: c.t, q: c.q, s: S[i] + c.t * (S[i + 1] - S[i]) };
  }
  return best;
}

// point at arc length s on a path (wraps if closed)
export function pointAt(pts, closed, S, s) {
  const total = S[S.length - 1];
  if (closed) { s = ((s % total) + total) % total; } else s = clamp(s, 0, total);
  let lo = 0, hi = S.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (S[mid] <= s) lo = mid; else hi = mid; }
  const a = pts[lo % pts.length], b = pts[(lo + 1) % pts.length];
  const seg = S[lo + 1] - S[lo];
  const t = seg > 0 ? (s - S[lo]) / seg : 0;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, i: lo, t, dir: norm(sub(b, a)) };
}

export function resample(pts, step, closed) {
  if (pts.length < 2) return pts.slice();
  const S = arcLengths(pts, closed);
  const total = S[S.length - 1];
  const n = Math.max(closed ? 3 : 2, Math.round(total / step));
  const out = [];
  const count = closed ? n : n + 1;
  for (let k = 0; k < count; k++) {
    const s = (total * k) / n;
    const p = pointAt(pts, closed, S, Math.min(s, closed ? s : total));
    out.push({ x: p.x, y: p.y });
  }
  return out;
}

function rdpRange(pts, i0, i1, eps, keep) {
  let maxD = -1, idx = -1;
  const a = pts[i0], b = pts[i1];
  for (let i = i0 + 1; i < i1; i++) {
    const d = closestOnSeg(pts[i], a, b).d;
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD > eps && idx > 0) {
    keep[idx] = true;
    rdpRange(pts, i0, idx, eps, keep);
    rdpRange(pts, idx, i1, eps, keep);
  }
}

export function rdpOpen(pts, eps) {
  const keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  rdpRange(pts, 0, pts.length - 1, eps, keep);
  const out = [];
  keep.forEach((k, i) => k && out.push(i));
  return out;
}

// RDP on a closed loop, anchored on the two mutually farthest points.
export function rdpClosedIdx(pts, eps) {
  const n = pts.length;
  const c = centroid(pts);
  let i0 = 0, best = -1;
  for (let i = 0; i < n; i++) { const d = dist(pts[i], c); if (d > best) { best = d; i0 = i; } }
  let i1 = 0; best = -1;
  for (let i = 0; i < n; i++) { const d = dist(pts[i], pts[i0]); if (d > best) { best = d; i1 = i; } }
  const rot = [];
  for (let k = 0; k <= n; k++) rot.push(pts[(i0 + k) % n]);
  const mid = (i1 - i0 + n) % n;
  const keep = new Array(n + 1).fill(false);
  keep[0] = keep[mid] = keep[n] = true;
  rdpRange(rot, 0, mid, eps, keep);
  rdpRange(rot, mid, n, eps, keep);
  const out = [];
  for (let k = 0; k < n; k++) if (keep[k]) out.push((i0 + k) % n);
  return out;
}

// least-squares line through points: {p (centroid), d (unit direction)}
export function fitLine(pts) {
  let cx = 0, cy = 0;
  for (const p of pts) { cx += p.x; cy += p.y; }
  cx /= pts.length; cy /= pts.length;
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of pts) { const dx = p.x - cx, dy = p.y - cy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { p: { x: cx, y: cy }, d: { x: Math.cos(ang), y: Math.sin(ang) } };
}

export function selfCrossings(pts, closed) {
  const n = pts.length, m = closed ? n : n - 1;
  const out = [];
  for (let i = 0; i < m; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    for (let j = i + 2; j < m; j++) {
      if (closed && i === 0 && j === m - 1) continue;
      const c = pts[j], d = pts[(j + 1) % n];
      // quick reject
      if (Math.max(a.x, b.x) < Math.min(c.x, d.x) || Math.max(c.x, d.x) < Math.min(a.x, b.x) ||
          Math.max(a.y, b.y) < Math.min(c.y, d.y) || Math.max(c.y, d.y) < Math.min(a.y, b.y)) continue;
      const x = segX(a, b, c, d);
      if (x) out.push({ i, j, p: x.p });
    }
  }
  return out;
}

export function isSimple(poly) { return selfCrossings(poly, true).length === 0; }

function turnAngle(a, b, c) {
  const d1 = norm(sub(b, a)), d2 = norm(sub(c, b));
  return Math.abs(Math.atan2(cross(d1, d2), dot(d1, d2)));
}

// Clean a polygon: merge nearly collinear runs and fold away very short edges.
export function cleanPoly(poly, minEdge, angTol) {
  let P = poly.slice();
  let changed = true, guard = 0;
  while (changed && P.length > 3 && guard++ < 200) {
    changed = false;
    for (let i = 0; i < P.length && P.length > 3; i++) {
      const a = P[(i - 1 + P.length) % P.length], b = P[i], c = P[(i + 1) % P.length];
      if (turnAngle(a, b, c) < angTol || dist(a, b) < 1e-6) { P.splice(i, 1); changed = true; i--; }
    }
    for (let i = 0; i < P.length && P.length > 3; i++) {
      const j = (i + 1) % P.length;
      if (dist(P[i], P[j]) < minEdge) {
        const a = P[(i - 1 + P.length) % P.length], b = P[i], c = P[j], d = P[(j + 1) % P.length];
        const x = lineX(a, sub(b, a), d, sub(c, d));
        let np = lerp(b, c, 0.5);
        if (x && dist(x, np) < minEdge * 2.5) np = { x: x.x, y: x.y };
        P[i] = np; P.splice(j, 1); changed = true;
        break;
      }
    }
  }
  return P;
}

// From a raw closed ink loop to architectural corners. Corners are located by
// intersecting least-squares lines fitted to each run, so a shaky hand still
// yields crisp corners and an inside corner stays exactly where it was drawn.
export function loopToPolygon(raw, opts = {}) {
  const pts = resample(raw, opts.step || 2, true);
  const b = bbox(pts);
  let eps = clamp(b.diag * (opts.epsFrac || 0.02), opts.epsMin || 3, opts.epsMax || 11);
  for (let attempt = 0; attempt < 7; attempt++) {
    const idx = rdpClosedIdx(pts, eps);
    if (idx.length >= 3) {
      const runs = [];
      for (let k = 0; k < idx.length; k++) {
        const i0 = idx[k], i1 = idx[(k + 1) % idx.length];
        const run = [];
        const n = (i1 - i0 + pts.length) % pts.length;
        for (let q = 0; q <= n; q++) run.push(pts[(i0 + q) % pts.length]);
        const trim = Math.floor(run.length * 0.16);
        const core = run.length - 2 * trim >= 3 ? run.slice(trim, run.length - trim) : run;
        runs.push(core.length >= 2 ? fitLine(core) : { p: run[0], d: norm(sub(run[run.length - 1], run[0])) });
      }
      let poly = [];
      for (let k = 0; k < idx.length; k++) {
        const L0 = runs[(k - 1 + runs.length) % runs.length], L1 = runs[k];
        const raw0 = pts[idx[k]];
        const x = lineX(L0.p, L0.d, L1.p, L1.d);
        const sinA = Math.abs(cross(L0.d, L1.d));
        if (x && sinA > 0.12 && dist(x, raw0) < eps * 2.6) poly.push({ x: x.x, y: x.y });
        else poly.push({ x: raw0.x, y: raw0.y });
      }
      const per = perimeter(poly);
      poly = cleanPoly(poly, Math.max(opts.minEdge || 7, per * 0.022), (opts.angTolDeg || 9) * Math.PI / 180);
      if (poly.length > (opts.maxVerts || 26)) { eps *= 1.35; continue; }
      if (poly.length >= 3 && isSimple(poly) && Math.abs(area(poly)) > per * per * 0.012) {
        if (area(poly) < 0) poly.reverse();
        return poly;
      }
    }
    eps *= 0.72;
  }
  return null;
}

// Offset a positive-area polygon; d > 0 moves inward. Miters are limited.
export function offsetPoly(poly, d, miterLimit = 3) {
  const n = poly.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = poly[(i - 1 + n) % n], b = poly[i], c = poly[(i + 1) % n];
    const d0 = norm(sub(b, a)), d1 = norm(sub(c, b));
    const n0 = leftN(d0), n1 = leftN(d1);
    const p0 = add(a, mul(n0, d)), p1 = add(b, mul(n1, d));
    let x = lineX(p0, d0, p1, d1);
    if (!x) x = add(b, mul(n1, d));
    let q = { x: x.x, y: x.y };
    const off = sub(q, b);
    const L = len(off), lim = Math.abs(d) * miterLimit;
    if (L > lim) q = add(b, mul(off, lim / L));
    out.push(q);
  }
  return out;
}

// Intervals (in parameter s along p + d*s) where the line is inside the polygon.
export function lineIntervals(poly, p, d) {
  const xs = [];
  const n = poly.length;
  const nrm = leftN(d);
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const da = dot(sub(a, p), nrm), db = dot(sub(b, p), nrm);
    if ((da > 0) !== (db > 0)) {
      const t = da / (da - db);
      const q = lerp(a, b, t);
      xs.push(dot(sub(q, p), d));
    }
  }
  xs.sort((u, v) => u - v);
  const out = [];
  for (let k = 0; k + 1 < xs.length; k += 2) out.push([xs[k], xs[k + 1]]);
  return out;
}

// --- shortest paths among wall segments (visibility graph) ---
export function segClear(a, b, walls, r) {
  for (const w of walls) {
    if (segSegDist(a, b, w.a, w.b) < r + (w.r || 0) - 1e-4) return false;
  }
  return true;
}

export function findPath(from, to, nodes, walls, r) {
  if (segClear(from, to, walls, r)) return [to];
  const pts = [from, to, ...nodes];
  const N = pts.length;
  const distA = new Array(N).fill(Infinity), prev = new Array(N).fill(-1), done = new Array(N).fill(false);
  distA[0] = 0;
  const vis = new Map();
  const canSee = (i, j) => {
    const k = i < j ? i * N + j : j * N + i;
    if (!vis.has(k)) vis.set(k, segClear(pts[i], pts[j], walls, r));
    return vis.get(k);
  };
  for (let it = 0; it < N; it++) {
    let u = -1, best = Infinity;
    for (let i = 0; i < N; i++) if (!done[i] && distA[i] < best) { best = distA[i]; u = i; }
    if (u < 0) break;
    if (u === 1) break;
    done[u] = true;
    for (let v = 0; v < N; v++) {
      if (done[v] || v === u) continue;
      const alt = distA[u] + dist(pts[u], pts[v]);
      if (alt < distA[v] && canSee(u, v)) { distA[v] = alt; prev[v] = u; }
    }
  }
  if (prev[1] < 0) return null;
  const path = [];
  for (let v = 1; v !== 0 && v >= 0; v = prev[v]) path.unshift(pts[v]);
  return path;
}

export function pushOut(p, walls, r) {
  let q = { x: p.x, y: p.y };
  for (let k = 0; k < 3; k++) {
    for (const w of walls) {
      const rr = r + (w.r || 0);
      const c = closestOnSeg(q, w.a, w.b);
      if (c.d < rr) {
        let nrm = c.d > 1e-6 ? mul(sub(q, c.q), 1 / c.d) : leftN(norm(sub(w.b, w.a)));
        q = add(c.q, mul(nrm, rr + 1e-4));
      }
    }
  }
  return q;
}
