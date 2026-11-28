// 04 — The Eclipse (الكسوف)
import * as R from './core.js';

const C = R.SITE.content;
const S = R.makeCanvas(document.body);
const { ctx } = S;
const rand = R.rng(404);
let mx = 0, my = 0, tx = 0, ty = 0, aligned = 0, done = false, phaseShown = -1;
const stars = Array.from({ length: 260 }, () => [rand(), rand() * 0.85, rand()]);
const hills = Array.from({ length: 3 }, (_, k) => Array.from({ length: 40 }, (_, i) => 0.78 + k * 0.05 + Math.sin(i * 0.5 + k * 2) * 0.025 + rand() * 0.02));

// the corona is precomputed once: thousands of soft radial streamers
let corona = null;
function buildCorona(r) {
  const size = Math.ceil(r * 9), c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d'), cx = size / 2;
  x.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 900; i++) {
    const a = rand() * Math.PI * 2, len = r * (1.2 + Math.pow(rand(), 3) * 3.2 * (0.6 + 0.4 * Math.abs(Math.cos(a))));
    const g = x.createLinearGradient(cx + Math.cos(a) * r, cx + Math.sin(a) * r, cx + Math.cos(a) * (r + len), cx + Math.sin(a) * (r + len));
    g.addColorStop(0, 'rgba(255,244,220,0.16)'); g.addColorStop(1, 'rgba(255,230,190,0)');
    x.strokeStyle = g; x.lineWidth = 1 + rand() * 3;
    x.beginPath(); x.moveTo(cx + Math.cos(a) * r, cx + Math.sin(a) * r);
    const bend = (rand() - 0.5) * 0.25;
    x.quadraticCurveTo(cx + Math.cos(a + bend) * (r + len * 0.5), cx + Math.sin(a + bend) * (r + len * 0.5), cx + Math.cos(a + bend * 1.6) * (r + len), cx + Math.sin(a + bend * 1.6) * (r + len));
    x.stroke();
  }
  const halo = x.createRadialGradient(cx, cx, r, cx, cx, r * 3);
  halo.addColorStop(0, 'rgba(255,240,210,.55)'); halo.addColorStop(1, 'rgba(255,240,210,0)');
  x.fillStyle = halo; x.fillRect(0, 0, size, size);
  return c;
}
let lastR = 0;
const P = R.pointer(S.canvas);
let dragging = false;
S.canvas.addEventListener('pointerdown', () => { dragging = true; });
addEventListener('pointerup', () => { dragging = false; });

async function finale() {
  done = true;
  R.$('#phase').classList.remove('on');
  R.sound.pad([110, 164.81, 220, 277.18], 10, 0.05);
  R.sound.bell(880, { gain: 0.06, dur: 4 });
  await R.wait(1600);
  await R.reveal(R.$('#final p'), C.final, 'blur', { stagger: 110, duration: 1500 });
  const a = R.$('#final .after'); a.textContent = R.fmt(C.after);
  a.animate([{ opacity: 0 }, { opacity: 0.85 }], { duration: 2000, fill: 'forwards' });
}
function phase(i) {
  if (i <= phaseShown || done) return;
  phaseShown = i;
  const el = R.$('#phase');
  el.classList.remove('on');
  setTimeout(() => { el.textContent = C.phases[i]; el.classList.add('on'); }, 500);
  R.sound.bell([392, 440, 523.25][i], { gain: 0.05 });
}
R.sound.toggle();
let ghost = 0;
R.loop((dt, t) => {
  const w = S.w, h = S.h, r = Math.min(w, h) * 0.13, sx = w / 2, sy = h * 0.42;
  if (Math.abs(r - lastR) > 2) { corona = buildCorona(r); lastR = r; }
  if (!mx && !my) { mx = sx + r * 3.2; my = sy - r * 1.1; tx = mx; ty = my; }
  if (dragging) { tx = P.x; ty = P.y; }
  else if (P.idle() > 7 && !done) { ghost = Math.min(1, ghost + dt * 0.08); tx = R.lerp(tx, sx, dt * 0.35 * ghost); ty = R.lerp(ty, sy, dt * 0.35 * ghost); }
  // the moon is drawn toward the sun when close: alignment feels like gravity
  const d0 = Math.hypot(tx - sx, ty - sy);
  if (d0 < r * 0.35 && !dragging) { tx = R.lerp(tx, sx, dt * 2); ty = R.lerp(ty, sy, dt * 2); }
  mx = R.lerp(mx, tx, Math.min(1, dt * 6)); my = R.lerp(my, ty, Math.min(1, dt * 6));
  const d = Math.hypot(mx - sx, my - sy);
  const cover = R.clamp(1 - d / (r * 2));
  aligned = R.lerp(aligned, cover, Math.min(1, dt * 3));
  const total = R.smooth(0.93, 0.99, aligned);
  if (aligned > 0.25) phase(0); if (aligned > 0.55) phase(1); if (aligned > 0.8) phase(2);
  if (total > 0.9 && !done) finale();

  // sky darkens with coverage
  const day = 1 - Math.pow(aligned, 2.2);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, R.mixHex('#04060d', '#6f95c9', day * 0.85)); g.addColorStop(0.75, R.mixHex('#0b1020', '#e9c79b', day * 0.7)); g.addColorStop(1, R.mixHex('#05070c', '#c8a27c', day * 0.5));
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  for (const [x, y, s] of stars) { ctx.fillStyle = `rgba(255,248,235,${(1 - day) * (0.3 + 0.6 * s) * (0.7 + 0.3 * Math.sin(t * 2 * s + x * 40))})`; ctx.fillRect(x * w, y * h, 1.3, 1.3); }
  // corona, visible as the light of the disk is blocked
  if (corona && aligned > 0.6) {
    ctx.globalAlpha = R.smooth(0.6, 0.99, aligned); ctx.globalCompositeOperation = 'lighter';
    ctx.save(); ctx.translate(sx, sy); ctx.rotate(t * 0.01); ctx.drawImage(corona, -corona.width / 2, -corona.height / 2); ctx.restore();
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  }
  // the sun
  ctx.globalCompositeOperation = 'lighter';
  const glow = ctx.createRadialGradient(sx, sy, r * 0.9, sx, sy, r * (3 + day * 5));
  glow.addColorStop(0, `rgba(255,236,200,${0.6 * day + 0.05})`); glow.addColorStop(1, 'rgba(255,236,200,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  const disc = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
  disc.addColorStop(0, '#fffaf0'); disc.addColorStop(0.85, '#ffe9be'); disc.addColorStop(1, '#ffcf88');
  ctx.fillStyle = disc; ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
  // the moon
  ctx.fillStyle = R.mixHex('#05060a', '#2a2f3d', day * 0.6);
  ctx.beginPath(); ctx.arc(mx, my, r * 1.015, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = `rgba(255,240,215,${0.12 + total * 0.5})`; ctx.lineWidth = 1.2; ctx.stroke();
  // diamond ring and Baily's beads just before totality
  const bead = R.smooth(0.86, 0.95, aligned) * (1 - R.smooth(0.985, 1, aligned + (done ? 0.02 : 0)));
  if (bead > 0.01) {
    const ang = Math.atan2(sy - my, sx - mx) + Math.PI, bx = sx + Math.cos(ang) * r, by = sy + Math.sin(ang) * r;
    ctx.globalCompositeOperation = 'lighter';
    const bg = ctx.createRadialGradient(bx, by, 0, bx, by, r * 1.6);
    bg.addColorStop(0, `rgba(255,255,255,${bead})`); bg.addColorStop(0.08, `rgba(255,240,210,${bead * 0.8})`); bg.addColorStop(1, 'rgba(255,240,210,0)');
    ctx.fillStyle = bg; ctx.fillRect(bx - r * 2, by - r * 2, r * 4, r * 4);
    ctx.strokeStyle = `rgba(255,250,240,${bead * 0.6})`; ctx.lineWidth = 1;
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; ctx.beginPath(); ctx.moveTo(bx - Math.cos(a) * r, by - Math.sin(a) * r); ctx.lineTo(bx + Math.cos(a) * r, by + Math.sin(a) * r); ctx.stroke(); }
    ctx.globalCompositeOperation = 'source-over';
  }
  // horizon silhouettes
  hills.forEach((hl, k) => {
    ctx.fillStyle = R.mixHex('#020306', ['#3c3a44', '#2b2a33', '#1c1b22'][k], day);
    ctx.beginPath(); ctx.moveTo(0, h);
    hl.forEach((v, i) => ctx.lineTo((i / (hl.length - 1)) * w, v * h + k * 10));
    ctx.lineTo(w, h); ctx.closePath(); ctx.fill();
  });
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('iris', { title: R.SITE.title.ar, min: QA ? 300 : 2200 }).then(() => {
  const h = R.hint(C.hint);
  S.canvas.addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { tx = S.w / 2; ty = S.h * 0.42; mx = tx + 1; my = ty; }
});
