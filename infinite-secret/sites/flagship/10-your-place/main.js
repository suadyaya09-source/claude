// 10 — The Gravity of You
import * as R from './core.js';

const C = R.SITE.content;
const S = R.makeCanvas(document.body, { dpr: Math.min(1.5, devicePixelRatio) });
const { ctx } = S;
const rand = R.rng(1010);
const N = innerWidth < 700 ? 4200 : 7500;
const x = new Float32Array(N), y = new Float32Array(N), vx = new Float32Array(N), vy = new Float32Array(N), tx = new Float32Array(N), ty = new Float32Array(N), hue = new Uint8Array(N);
function seed() {
  const cx = S.w / 2, cy = S.h / 2;
  for (let i = 0; i < N; i++) {
    const a = rand() * Math.PI * 2, r = 40 + Math.pow(rand(), 0.7) * Math.min(S.w, S.h) * 0.45;
    x[i] = cx + Math.cos(a) * r; y[i] = cy + Math.sin(a) * r;
    const v = Math.sqrt(900 * 60 / r) * (0.9 + rand() * 0.2);
    vx[i] = -Math.sin(a) * v; vy[i] = Math.cos(a) * v; hue[i] = rand() < 0.12 ? 1 : 0;
  }
}
seed();
let influence = 0, stepShown = -1, forming = 0, finished = false;
const P = R.pointer(S.canvas);
function makeTargets() {
  // 62% trace a heart curve (x = 16 sin^3 t, y = 13 cos t - 5 cos 2t - 2 cos 3t - cos 4t),
  // the rest write her name inside it
  const name = R.textPoints(R.nameOf(), { font: '400 300px ' + (getComputedStyle(document.body).getPropertyValue('--font-ar') || 'serif'), step: 5, width: 1200, height: 520, dir: 'rtl' });
  const hs = Math.min(S.w, S.h) * 0.026, cx = S.w / 2, cy = S.h * 0.42;
  const nameSc = Math.min(S.w * 0.42, S.h * 0.62);
  for (let i = 0; i < N; i++) {
    if (i % 100 < 62) {
      const t = (i / N) * Math.PI * 2 * 7.3, j = (rand() - 0.5) * 1.4;
      tx[i] = cx + (16 * Math.sin(t) ** 3) * hs * (1 + j * 0.02); ty[i] = cy - (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * hs * (1 + j * 0.02);
    } else { const p = name[i % name.length]; tx[i] = cx + p[0] * nameSc; ty[i] = cy + p[1] * nameSc - hs * 1.5; }
  }
}
function step(i) {
  if (i <= stepShown) return; stepShown = i;
  const el = R.$('#step'); el.classList.remove('on');
  setTimeout(() => { el.textContent = C.steps[i]; el.classList.add('on'); }, 400);
  R.sound.tone([110, 146.83, 196][i], 4, { gain: 0.06, type: 'triangle' });
}
async function finale() {
  finished = true; R.$('#step').classList.remove('on');
  makeTargets();
  R.sound.pad([98, 146.83, 196, 246.94], 10, 0.05);
  await R.wait(3200);
  await R.reveal(R.$('#final p'), C.final, 'blur', { stagger: 90, duration: 1300 });
  R.signoff(R.$('#final p'), C.signature);
}
R.sound.toggle();
let hum = 0;
R.loop((dt, t) => {
  const w = S.w, h = S.h, cx = w / 2, cy = h / 2;
  ctx.fillStyle = `rgba(3,3,4,${finished ? 0.28 : 0.18})`; ctx.fillRect(0, 0, w, h);
  const hold = P.down || (P.ghost && Math.sin(t * 0.7) > -0.2);
  if (P.idle() > 7 && !finished) P.ghostStep(t, w, h);
  if (hold) influence += dt;
  if (influence > 2.5) step(0); if (influence > 7) step(1); if (influence > 12) step(2);
  if (influence > 16 && !finished) finale();
  forming = R.lerp(forming, finished ? 1 : 0, dt * 0.6);
  const G = 900, well = hold ? 5200 : 0, px = P.x, py = P.y;
  const dts = Math.min(dt, 1 / 30);
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = 'rgba(244,242,238,0.55)';
  for (let i = 0; i < N; i++) {
    let ax = 0, ay = 0;
    if (forming < 0.98) {
      const dx = cx - x[i], dy = cy - y[i], r2 = dx * dx + dy * dy + 400, r = Math.sqrt(r2);
      ax += G * 60 * dx / (r2 * r) * 40; ay += G * 60 * dy / (r2 * r) * 40;
      if (well) { const ex = px - x[i], ey = py - y[i], e2 = ex * ex + ey * ey + 900, e = Math.sqrt(e2); ax += well * 60 * ex / (e2 * e) * 40; ay += well * 60 * ey / (e2 * e) * 40; }
      ax *= 1 - forming; ay *= 1 - forming;
    }
    if (forming > 0.01) { ax += (tx[i] - x[i]) * 6 * forming; ay += (ty[i] - y[i]) * 6 * forming; vx[i] *= 1 - forming * 0.12; vy[i] *= 1 - forming * 0.12; }
    vx[i] += ax * dts; vy[i] += ay * dts;
    x[i] += vx[i] * dts; y[i] += vy[i] * dts;
    if (x[i] < -200 || x[i] > w + 200 || y[i] < -200 || y[i] > h + 200) { const a = rand() * 6.283, r = Math.min(w, h) * 0.45; x[i] = cx + Math.cos(a) * r; y[i] = cy + Math.sin(a) * r; vx[i] = -Math.sin(a) * 40; vy[i] = Math.cos(a) * 40; }
    if (hue[i]) { ctx.fillStyle = 'rgba(255,112,67,0.8)'; ctx.fillRect(x[i], y[i], 1.6, 1.6); ctx.fillStyle = 'rgba(244,242,238,0.55)'; }
    else ctx.fillRect(x[i], y[i], 1.1, 1.1);
  }
  ctx.globalCompositeOperation = 'source-over';
  if (!finished) { ctx.strokeStyle = `rgba(255,112,67,${hold ? 0.8 : 0.35})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(px, py, hold ? 10 + Math.sin(t * 8) * 3 : 6, 0, Math.PI * 2); ctx.stroke(); }
  if (hold && t - hum > 0.6) { hum = t; R.sound.tone(55 + influence * 6, 0.9, { gain: 0.04, type: 'sine' }); }
});
S.onResize(() => {});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('dot', { title: R.SITE.title.ar, min: QA ? 300 : 2000 }).then(() => {
  const h = R.hint(C.hint);
  S.canvas.addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) influence = 15.8;
});
