// 29 — لو كان للحب شكل: thousands of points travel between mathematical curves
// (circle, line, cardioid, rose, spiral) and finally write her name.
import * as R from './core.js';

const C = R.SITE.content;
const S = R.makeCanvas(document.body);
const { ctx } = S;
const N = innerWidth < 700 ? 2400 : 4200;
const px = new Float32Array(N), py = new Float32Array(N), fx = new Float32Array(N), fy = new Float32Array(N);
let stage = -1, k = 1, roseK = 5, finished = false, nameT = [];
function shape(st, i, t) {
  const u = i / N, a = u * Math.PI * 2, m = Math.min(S.w, S.h) * 0.3, cx = S.w / 2, cy = S.h * 0.44;
  switch (st) {
    case -1: return [cx + Math.cos(a) * m, cy + Math.sin(a) * m];                                     // a closed circle
    case 0: return [cx + (u - 0.5) * m * 2.6, cy + Math.sin(u * 20 + t) * 3];                           // a straight line
    case 1: { const r = m * 0.55 * (1 - Math.sin(a)); return [cx + Math.cos(a) * r, cy - m * 0.35 + -Math.sin(a) * r * 0.9]; } // cardioid, turned
    case 2: { const r = m * Math.cos(roseK * a); return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; }                     // rose curve
    case 3: { const r = m * 1.1 * Math.sqrt(u), b = u * Math.PI * 26 + t * 0.3; return [cx + Math.cos(b) * r, cy + Math.sin(b) * r]; } // golden spiral
    default: { const p = nameT[i % nameT.length] || [0, 0], sc = Math.min(S.w * 0.85, S.h * 1.4); return [cx + p[0] * sc, cy + p[1] * sc]; }
  }
}
function advance() {
  if (finished || stage >= 4) return;
  for (let i = 0; i < N; i++) { fx[i] = px[i]; fy[i] = py[i]; }
  stage++; k = 0;
  if (stage === 4) nameT = R.textPoints(R.nameOf(), { font: `400 300px ${getComputedStyle(document.body).getPropertyValue('--font-ar')}`, step: 4, width: 1300, height: 520, dir: 'rtl' });
  const el = R.$('#stage'); el.classList.remove('on');
  setTimeout(() => { el.textContent = C.stages[stage]; el.classList.add('on'); }, 400);
  R.sound.bell([261.63, 293.66, 329.63, 392, 440][stage], { gain: 0.06 });
  if (stage === 4) setTimeout(finale, 4200);
}
async function finale() {
  finished = true; R.$('#stage').classList.remove('on');
  R.sound.pad([196, 261.63, 329.63, 392], 9, 0.045);
  await R.reveal(R.$('#final p'), C.final, 'ink', { duration: 1800 });
  R.signoff(R.$('#final p'), C.signature);
}
for (let i = 0; i < N; i++) { const [x, y] = shape(-1, i, 0); px[i] = fx[i] = x; py[i] = fy[i] = y; }
S.canvas.addEventListener('pointerdown', advance);
let dragX = null;
addEventListener('pointermove', (e) => { if (stage === 2) roseK = 2 + Math.round((e.clientX / innerWidth) * 6); });
R.sound.toggle();
const P = R.pointer(window);
let ghostT = 0;
R.loop((dt, t) => {
  k = Math.min(1, k + dt / 2.4);
  const e = R.ease.inOut(k);
  ctx.fillStyle = 'rgba(246,241,234,.35)'; ctx.fillRect(0, 0, S.w, S.h);
  const near = P.active && !P.ghost ? [P.x, P.y] : null;
  for (let i = 0; i < N; i++) {
    let [tx, ty] = shape(stage, i, t);
    if (near && !finished) { const dx = tx - near[0], dy = ty - near[1], d = Math.hypot(dx, dy); if (d < 90) { tx += dx / d * (90 - d) * 0.4; ty += dy / d * (90 - d) * 0.4; } }
    const nx = fx[i] + (tx - fx[i]) * e, ny = fy[i] + (ty - fy[i]) * e;
    px[i] += (nx - px[i]) * Math.min(1, dt * 9); py[i] += (ny - py[i]) * Math.min(1, dt * 9);
    ctx.fillStyle = i % 7 === 0 ? 'rgba(192,57,43,.8)' : 'rgba(31,26,23,.55)';
    ctx.fillRect(px[i], py[i], 1.6, 1.6);
  }
  if (P.idle() > 7 && !finished && t - ghostT > 4.5) { ghostT = t; advance(); }
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('breath', { title: R.SITE.title.ar, min: QA ? 300 : 2000 }).then(() => {
  const h = R.hint(C.hint);
  S.canvas.addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { stage = 3; advance(); }
});
