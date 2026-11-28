// 20 — The Final Secret: from a single point to a universe that spells her name.
import * as R from './core.js';

const C = R.SITE.content;
const S = R.makeCanvas(document.body);
const { ctx } = S;
const rand = R.rng(2020);
const N = innerWidth < 700 ? 3600 : 6400;
// every particle carries its own target for each stage; between stages it
// travels along an eased path, so the universe re-forms instead of cutting
const px = new Float32Array(N), py = new Float32Array(N), ox = new Float32Array(N), oy = new Float32Array(N);
const u = Float32Array.from({ length: N }, () => rand()), v = Float32Array.from({ length: N }, () => rand()), arm = Uint8Array.from({ length: N }, () => Math.floor(rand() * 3));
let stage = -1, k = 1, nameT = [], finished = false;
function target(st, i, t, out) {
  const w = S.w, h = S.h, cx = w / 2, cy = h * 0.46, m = Math.min(w, h);
  const a = u[i] * Math.PI * 2;
  switch (st) {
    case 0: out[0] = cx + Math.cos(a) * 2 * v[i]; out[1] = cy + Math.sin(a) * 2 * v[i]; break;
    case 1: out[0] = cx + (u[i] - 0.5) * w * 0.8; out[1] = cy + (v[i] - 0.5) * 1.5; break;
    case 2: out[0] = cx + Math.cos(a + t * 0.2) * m * 0.22; out[1] = cy + Math.sin(a + t * 0.2) * m * 0.22; break;
    case 3: { const ray = Math.floor(u[i] * 12) / 12 * Math.PI * 2 + t * 0.05, r = m * (0.05 + Math.pow(v[i], 1.6) * 0.42); out[0] = cx + Math.cos(ray) * r; out[1] = cy + Math.sin(ray) * r; break; }
    case 4: { const r = m * 0.42 * Math.pow(v[i], 0.6), sp = arm[i] * Math.PI * 2 / 3 + r * 0.018 - t * 0.12 + (u[i] - 0.5) * 0.6; out[0] = cx + Math.cos(sp) * r; out[1] = cy + Math.sin(sp) * r * 0.55; break; }
    case 5: { const g = Math.floor(u[i] * 14), gr = R.rng(g + 7), gx = cx + (gr() - 0.5) * w * 0.9, gy = cy + (gr() - 0.5) * h * 0.7, rr = m * 0.06 * Math.pow(v[i], 0.7), sp = arm[i] * 2.09 + rr * 0.08 - t * 0.2; out[0] = gx + Math.cos(sp) * rr; out[1] = gy + Math.sin(sp) * rr * 0.6; break; }
    default: { const p = nameT[i % nameT.length] || [0, 0]; const sc = Math.min(w * 0.82, h * 1.5); out[0] = cx + p[0] * sc + Math.sin(t * 0.7 + i) * 0.8; out[1] = cy * 0.9 + p[1] * sc + Math.cos(t * 0.6 + i) * 0.8; }
  }
}
function makeName() {
  const fam = getComputedStyle(document.body).getPropertyValue('--font-ar');
  nameT = R.textPoints(R.nameOf(), { font: `400 300px ${fam}`, step: 4, width: 1400, height: 520, dir: 'rtl' });
}
const out = [0, 0];
function advance() {
  if (finished || stage >= C.stages.length) return;
  for (let i = 0; i < N; i++) { const [x, y] = current(i); ox[i] = x; oy[i] = y; }
  stage++; k = 0;
  if (stage === C.stages.length - 1) makeName();
  const el = R.$('#stage'); el.classList.remove('on');
  setTimeout(() => { el.textContent = C.stages[stage]; el.classList.add('on'); }, 500);
  const chord = [261.63, 329.63, 392, 493.88, 587.33, 659.25, 783.99];
  R.sound.bell(chord[stage % chord.length] / 2, { gain: 0.06 });
  if (stage >= 4) R.sound.pad(chord.slice(0, stage - 1).map((f) => f / 2), 6, 0.025);
  if (stage === C.stages.length - 1) setTimeout(finale, 5200);
}
function current(i) { return [px[i], py[i]]; }
async function finale() {
  finished = true; R.$('#stage').classList.remove('on');
  R.sound.pad([130.81, 196, 261.63, 329.63, 392], 12, 0.045);
  await R.wait(900);
  // the long letter, paragraph by paragraph, over the universe
  const letter = R.$('#letter'); letter.classList.add('on');
  for (const para of C.letter) {
    const p = R.el('p'); letter.append(p);
    await R.reveal(p, para, 'rise', { stagger: 55, duration: 1000 });
    letter.scrollTo({ top: letter.scrollHeight, behavior: 'smooth' });
    await R.wait(auto ? 900 : 1500);
  }
  await R.wait(1200);
  letter.classList.add('done');
  R.$('#final').classList.add('on');
  await R.reveal(R.$('#final p'), C.final, 'lines', { stagger: 2200, duration: 1600 });
  const coda = R.$('#final .coda'); coda.textContent = C.coda; coda.classList.add('on');
}
let auto = false;
addEventListener('pointerdown', advance);
addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') advance(); });
R.sound.toggle();
let lastAdvance = 0;
const P = R.pointer(window);
R.loop((dt, t) => {
  const w = S.w, h = S.h;
  if (stage < 0) { for (let i = 0; i < N; i++) { px[i] = w / 2; py[i] = h * 0.46; } }
  k = Math.min(1, k + dt / 3.2);
  const e = R.ease.inOut(k);
  ctx.fillStyle = `rgba(0,0,0,${stage >= 5 ? 0.35 : 0.25})`; ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'lighter';
  const visible = stage <= 0 ? 1 : N;
  for (let i = 0; i < N; i++) {
    if (stage < 0) break;
    target(stage, i, t, out);
    const bend = Math.sin(e * Math.PI) * 40 * (v[i] - 0.5);
    px[i] = ox[i] + (out[0] - ox[i]) * e + bend; py[i] = oy[i] + (out[1] - oy[i]) * e - bend * 0.5;
    if (i >= visible && stage <= 0) continue;
    const warm = stage >= 6 ? 1 : 0.5;
    ctx.fillStyle = i % 9 === 0 ? `rgba(255,217,160,${0.5 + 0.3 * warm})` : 'rgba(246,241,231,0.42)';
    ctx.fillRect(px[i], py[i], 1.3, 1.3);
  }
  // the first point, alone, breathing
  if (stage <= 0) { const r = 3 + Math.sin(t * 2.2) * 1.2; const g = ctx.createRadialGradient(w / 2, h * 0.46, 0, w / 2, h * 0.46, r * 10); g.addColorStop(0, 'rgba(255,240,215,.9)'); g.addColorStop(1, 'rgba(255,240,215,0)'); ctx.fillStyle = g; ctx.fillRect(w / 2 - r * 10, h * 0.46 - r * 10, r * 20, r * 20); }
  ctx.globalCompositeOperation = 'source-over';
  if (!finished && P.idle() > 6 && t - lastAdvance > 5.5) { lastAdvance = t; auto = true; advance(); }
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('dot', { title: R.SITE.title.ar, min: QA ? 300 : 2400 }).then(() => {
  const h = R.hint(C.hint);
  addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { stage = C.stages.length - 2; advance(); }
});
