// The sheet itself: paper, ink, pencil, handwriting.
import { dist, clamp } from './geom.js';

export const INK = [26, 31, 52];
export const PENCIL = 'rgba(64, 60, 54, ';
export const PAPER = '#ede0c3';
export const FONT = '"Aref Ruqaa", "Noto Naskh Arabic", "Geeza Pro", "Damascus", serif';

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
}

let noiseTile = null;
function getNoiseTile() {
  if (noiseTile) return noiseTile;
  const n = 192, c = document.createElement('canvas');
  c.width = c.height = n;
  const x = c.getContext('2d'), img = x.createImageData(n, n);
  const r = rng(7);
  for (let i = 0; i < n * n; i++) {
    const v = (r() - 0.5) * 24 + (r() - 0.5) * 10;
    img.data[i * 4] = 128 + v; img.data[i * 4 + 1] = 124 + v; img.data[i * 4 + 2] = 112 + v; img.data[i * 4 + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  noiseTile = c;
  return c;
}

// Warm drafting paper at a given pixel scale (css px -> device px).
export function paintPaper(ctx, W, H, k, seed = 3) {
  const r = rng(seed);
  ctx.save();
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W * k, H * k);
  // slow tonal clouds
  for (let i = 0; i < 18; i++) {
    const x = r() * W * k, y = r() * H * k, rad = (140 + r() * 320) * k;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    const light = r() > 0.4;
    g.addColorStop(0, light ? 'rgba(255,248,228,0.09)' : 'rgba(170,138,92,0.03)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W * k, H * k);
  }
  // grain
  ctx.globalAlpha = 0.11;
  ctx.globalCompositeOperation = 'overlay';
  const pat = ctx.createPattern(getNoiseTile(), 'repeat');
  ctx.fillStyle = pat; ctx.fillRect(0, 0, W * k, H * k);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  // fibres
  ctx.lineCap = 'round';
  for (let i = 0; i < W * H * 0.0018; i++) {
    const x = r() * W, y = r() * H, a = r() * Math.PI, l = 3 + r() * 9;
    ctx.strokeStyle = r() > 0.6 ? 'rgba(255,250,235,0.35)' : 'rgba(120,96,60,0.10)';
    ctx.lineWidth = (0.35 + r() * 0.35) * k;
    ctx.beginPath();
    ctx.moveTo(x * k, y * k);
    ctx.quadraticCurveTo((x + Math.cos(a) * l * 0.5 + (r() - 0.5) * 2) * k, (y + Math.sin(a) * l * 0.5 + (r() - 0.5) * 2) * k, (x + Math.cos(a) * l) * k, (y + Math.sin(a) * l) * k);
    ctx.stroke();
  }
  // faint drafting grid, 5 mm and 25 mm
  const step = 22;
  ctx.lineWidth = Math.max(0.5, 0.5 * k);
  for (let gx = step, i = 1; gx < W; gx += step, i++) {
    ctx.strokeStyle = i % 5 === 0 ? 'rgba(130,104,66,0.075)' : 'rgba(130,104,66,0.04)';
    ctx.beginPath(); ctx.moveTo(gx * k, 0); ctx.lineTo(gx * k, H * k); ctx.stroke();
  }
  for (let gy = step, i = 1; gy < H; gy += step, i++) {
    ctx.strokeStyle = i % 5 === 0 ? 'rgba(130,104,66,0.075)' : 'rgba(130,104,66,0.04)';
    ctx.beginPath(); ctx.moveTo(0, gy * k); ctx.lineTo(W * k, gy * k); ctx.stroke();
  }
  // edges age a little
  const vg = ctx.createRadialGradient(W * k * 0.55, H * k * 0.45, Math.min(W, H) * k * 0.3, W * k / 2, H * k / 2, Math.max(W, H) * k * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(120,86,38,0.12)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W * k, H * k);
  ctx.restore();
}

// --- ink ---
// pts: [{x, y, w, t}] in css px; k: device scale; now: ms
export function inkPath(ctx, pts, k, now, opts = {}) {
  const n = pts.length;
  if (n < 2) {
    if (n === 1) { ctx.fillStyle = `rgba(${INK},0.9)`; ctx.beginPath(); ctx.arc(pts[0].x * k, pts[0].y * k, (pts[0].w || 2.4) * 0.6 * k, 0, 7); ctx.fill(); }
    return;
  }
  const closed = !!opts.closed;
  const skip = opts.skip || null; // [s0, s1] arc range to leave out (door)
  const S = opts.S;
  const dryMs = opts.dryMs || 9000;
  const jitter = opts.offset || null;
  const P = (i) => { const p = pts[i % n]; if (!jitter) return p; const o = jitter(p); return o ? { x: p.x + o.x, y: p.y + o.y, w: p.w, t: p.t } : p; };
  const m = closed ? n : n - 1;
  const alpha = opts.alpha == null ? 1 : opts.alpha;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // three passes: feathered spread, body, wet sheen
  for (let pass = 0; pass < 3; pass++) {
    let open = false, lastKey = null;
    for (let i = 0; i < m; i++) {
      if (skip && S) {
        const sa = S[i], sb = S[i + 1];
        if (sb > skip[0] && sa < skip[1]) { if (open) { ctx.stroke(); open = false; } continue; }
      }
      const a = P(i), b = P(i + 1);
      const w = ((a.w || 2.4) + (b.w || 2.4)) / 2;
      const age = now - (a.t || 0);
      const wet = clamp(1 - age / dryMs, 0, 1);
      let lw, col;
      if (pass === 0) { lw = w + 1.6; col = `rgba(${INK},${0.07 * alpha})`; }
      else if (pass === 1) {
        lw = w * (1 + 0.12 * wet);
        const c0 = INK.map((v, j) => Math.round(v - 10 * wet + (j === 2 ? 6 * wet : 0)));
        col = `rgba(${c0},${(0.86 + 0.1 * wet) * alpha})`;
      } else {
        if (wet <= 0.02) { if (open) { ctx.stroke(); open = false; } continue; }
        lw = Math.max(0.5, w * 0.32);
        col = `rgba(170,186,225,${0.42 * wet * alpha})`;
      }
      const key = col + '|' + Math.round(lw * 4);
      if (key !== lastKey) {
        if (open) ctx.stroke();
        ctx.beginPath();
        ctx.strokeStyle = col; ctx.lineWidth = lw * k;
        const ox = pass === 2 ? -0.35 : 0;
        ctx.moveTo((a.x + ox) * k, (a.y + ox) * k);
        open = true; lastKey = key;
      }
      const ox = pass === 2 ? -0.35 : 0;
      ctx.lineTo((b.x + ox) * k, (b.y + ox) * k);
    }
    if (open) ctx.stroke();
  }
}

export function pencilLine(ctx, a, b, k, alpha = 0.5, w = 0.8, dash = null) {
  ctx.save();
  ctx.strokeStyle = PENCIL + alpha + ')';
  ctx.lineWidth = w * k; ctx.lineCap = 'round';
  if (dash) ctx.setLineDash(dash.map((v) => v * k));
  ctx.beginPath(); ctx.moveTo(a.x * k, a.y * k); ctx.lineTo(b.x * k, b.y * k); ctx.stroke();
  ctx.restore();
}

export function pencilPoly(ctx, pts, k, alpha = 0.5, w = 0.8, closed = true, dash = null, fill = null) {
  if (pts.length < 2) return;
  ctx.save();
  ctx.strokeStyle = PENCIL + alpha + ')';
  ctx.lineWidth = w * k; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (dash) ctx.setLineDash(dash.map((v) => v * k));
  ctx.beginPath();
  ctx.moveTo(pts[0].x * k, pts[0].y * k);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x * k, pts[i].y * k);
  if (closed) ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  ctx.stroke();
  ctx.restore();
}

// Handwritten line, revealed right to left as if written now.
export function handwrite(ctx, text, x, y, size, k, reveal = 1, color = `rgba(${INK},0.88)`, rot = -0.02) {
  if (reveal <= 0) return 0;
  ctx.save();
  ctx.font = `${size * k}px ${FONT}`;
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  const w = ctx.measureText(text).width;
  ctx.translate(x * k, y * k);
  ctx.rotate(rot);
  if (reveal < 1) {
    ctx.beginPath();
    ctx.rect(-w * reveal - 4 * k, -size * 1.6 * k, w * reveal + 8 * k, size * 2.6 * k);
    ctx.clip();
  }
  ctx.fillStyle = color;
  ctx.fillText(text, 0, 0);
  ctx.restore();
  return w / k;
}

export function northArrow(ctx, x, y, s, k, alpha = 0.55) {
  ctx.save();
  ctx.translate(x * k, y * k);
  ctx.strokeStyle = PENCIL + alpha + ')';
  ctx.fillStyle = PENCIL + alpha * 0.9 + ')';
  ctx.lineWidth = 0.8 * k;
  ctx.beginPath(); ctx.arc(0, 0, s * k, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -s * 1.25 * k); ctx.lineTo(s * 0.32 * k, s * 0.55 * k); ctx.lineTo(0, s * 0.25 * k); ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, -s * 1.25 * k); ctx.lineTo(-s * 0.32 * k, s * 0.55 * k); ctx.lineTo(0, s * 0.25 * k); ctx.closePath(); ctx.stroke();
  ctx.font = `${s * 0.95 * k}px ${FONT}`;
  ctx.textAlign = 'center'; ctx.direction = 'rtl';
  ctx.fillText('ش', 0, -s * 1.55 * k);
  ctx.restore();
}

export function scaleBar(ctx, x, y, m, k, alpha = 0.55) {
  // x is the right end; bar reads 0 . 1 . 5 metres right to left
  const px1 = 1 / m;
  const len5 = 5 / m;
  ctx.save();
  ctx.strokeStyle = PENCIL + alpha + ')';
  ctx.fillStyle = PENCIL + alpha + ')';
  ctx.lineWidth = 0.8 * k;
  const x0 = x - len5;
  ctx.beginPath(); ctx.moveTo(x0 * k, y * k); ctx.lineTo(x * k, y * k); ctx.stroke();
  for (let i = 0; i <= 5; i++) {
    const xx = x - i * px1;
    ctx.beginPath(); ctx.moveTo(xx * k, (y - (i === 0 || i === 1 || i === 5 ? 3.5 : 2)) * k); ctx.lineTo(xx * k, y * k); ctx.stroke();
  }
  ctx.fillRect((x - px1) * k, (y - 1.6) * k, px1 * k, 1.6 * k);
  ctx.font = `${9.5 * k}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('٠', x * k, (y + 11) * k);
  ctx.fillText('١', (x - px1) * k, (y + 11) * k);
  ctx.fillText('٥ م', (x - len5) * k, (y + 11) * k);
  ctx.restore();
}

export function pathLen(pts) { let s = 0; for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]); return s; }
