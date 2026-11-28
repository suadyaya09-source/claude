// 08 — The Digital Orchestra
import * as R from './core.js';

const C = R.SITE.content;
const S = R.makeCanvas(document.body);
const { ctx } = S;
const rand = R.rng(808);
// eight voices of a D-major pentatonic, each an orb with its own colour and breath
const freqs = [293.66, 329.63, 369.99, 440, 493.88, 587.33, 659.25, 739.99];
const hues = ['#ff8fc0', '#ffb48f', '#ffe08f', '#b9f28f', '#8ff2d6', '#8fc8ff', '#a99bff', '#e39bff'];
const melody = [3, 5, 4, 2, 3, 6, 5, 7];       // the hidden phrase
const orbs = freqs.map((f, i) => ({ f, c: hues[i], a: (i / 8) * Math.PI * 2 - Math.PI / 2, r: 0, x: 0, y: 0, glow: 0, ph: rand() * 6, size: 26 + rand() * 16 }));
const rings = [], sparks = [];
let step = 0, done = false, bloom = 0, stepShown = -1, rot = 0;
function layout() {
  const R0 = Math.min(S.w, S.h) * 0.3;
  orbs.forEach((o, i) => { o.baseR = R0 * (0.85 + 0.25 * Math.sin(i * 2.1)); });
}
layout(); S.onResize(layout);
function play(o, i) {
  R.sound.tone(o.f, 2.6, { type: 'sine', gain: 0.09, pan: Math.cos(o.a) * 0.6 });
  R.sound.tone(o.f * 2, 1.2, { type: 'triangle', gain: 0.02, pan: Math.cos(o.a) * 0.6 });
  o.glow = 1;
  rings.push({ x: o.x, y: o.y, r: o.size, c: o.c, life: 1 });
  for (let k = 0; k < 18; k++) sparks.push({ x: o.x, y: o.y, vx: (rand() - 0.5) * 220, vy: (rand() - 0.5) * 220, c: o.c, life: 1 });
  if (done) return;
  if (i === melody[step]) {
    step++;
    const s = C.steps.findIndex((x) => x.at === step);
    if (s >= 0) showStep(s);
    if (step >= melody.length) finale();
  } else if (i === melody[0]) step = 1; else step = 0;
}
function showStep(i) {
  if (i <= stepShown) return; stepShown = i;
  const el = R.$('#step'); el.classList.remove('on');
  setTimeout(() => { el.textContent = R.t(C.steps[i]); el.classList.add('on'); }, 300);
}
async function finale() {
  done = true; R.$('#step').classList.remove('on');
  // the orchestra answers: the whole phrase, harmonised
  melody.forEach((m, k) => setTimeout(() => { const o = orbs[m]; R.sound.tone(o.f, 3, { gain: 0.07 }); R.sound.tone(o.f * 0.5, 3, { gain: 0.04, type: 'triangle' }); o.glow = 1; rings.push({ x: o.x, y: o.y, r: o.size, c: o.c, life: 1 }); }, 1200 + k * 420));
  setTimeout(() => R.sound.pad([146.83, 220, 293.66, 369.99], 8, 0.04), 1200 + melody.length * 420);
  await R.wait(1600);
  await R.reveal(R.$('#final p'), R.t(C.final), 'rise', { stagger: 70, duration: 1100 });
}
S.canvas.addEventListener('pointerdown', (e) => {
  let best = -1, bd = 1e9;
  orbs.forEach((o, i) => { const d = Math.hypot(o.x - e.clientX, o.y - e.clientY); if (d < bd) { bd = d; best = i; } });
  if (best >= 0 && bd < orbs[best].size * 2.2) play(orbs[best], best);
});
R.langSwitch(); document.body.classList.add('has-lang'); R.sound.toggle();
R.onLang(() => { if (stepShown >= 0) R.$('#step').textContent = R.t(C.steps[stepShown]); if (done) R.$('#final p').textContent = R.t(C.final); });
const P = R.pointer(S.canvas);
let ghostT = 0;
R.loop((dt, t) => {
  const w = S.w, h = S.h, cx = w / 2, cy = h * 0.52;
  bloom = R.lerp(bloom, done ? 1 : step / melody.length, dt * 1.5);
  rot += dt * (0.04 + bloom * 0.12);
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.75);
  g.addColorStop(0, R.mixHex('#0d0b1c', '#2b1d3f', bloom)); g.addColorStop(1, '#05040a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  // the score: faint staves that brighten as the melody is discovered
  ctx.strokeStyle = `rgba(241,237,255,${0.04 + bloom * 0.08})`; ctx.lineWidth = 1;
  for (let k = 0; k < 5; k++) { ctx.beginPath(); for (let x = 0; x <= w; x += 12) ctx.lineTo(x, cy - 40 + k * 20 + Math.sin(x * 0.006 + t * 0.6 + k) * 30 * bloom); ctx.stroke(); }
  const next = done ? -1 : melody[step];
  ctx.globalCompositeOperation = 'lighter';
  orbs.forEach((o, i) => {
    const ring = done ? Math.min(w, h) * 0.28 : o.baseR;
    o.x = cx + Math.cos(o.a + rot) * ring; o.y = cy + Math.sin(o.a + rot) * ring * 0.72 + Math.sin(t * 0.9 + o.ph) * 8;
    o.glow *= 1 - Math.min(1, dt * 1.6);
    const hintPulse = i === next ? (0.5 + 0.5 * Math.sin(t * 3.2)) * 0.55 : 0;
    const k = 0.35 + o.glow * 0.65 + hintPulse;
    const rr = o.size * (1 + o.glow * 0.35 + hintPulse * 0.25);
    const halo = ctx.createRadialGradient(o.x, o.y, 0, o.x, o.y, rr * 3);
    halo.addColorStop(0, R.rgba(o.c, 0.55 * k)); halo.addColorStop(0.35, R.rgba(o.c, 0.18 * k)); halo.addColorStop(1, R.rgba(o.c, 0));
    ctx.fillStyle = halo; ctx.fillRect(o.x - rr * 3, o.y - rr * 3, rr * 6, rr * 6);
    ctx.fillStyle = R.rgba('#ffffff', 0.35 + 0.6 * k); ctx.beginPath(); ctx.arc(o.x, o.y, rr * 0.28, 0, Math.PI * 2); ctx.fill();
  });
  for (let i = rings.length - 1; i >= 0; i--) { const r = rings[i]; r.r += dt * 160; r.life -= dt * 0.7; if (r.life <= 0) { rings.splice(i, 1); continue; } ctx.strokeStyle = R.rgba(r.c, r.life * 0.6); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2); ctx.stroke(); }
  for (let i = sparks.length - 1; i >= 0; i--) { const s = sparks[i]; s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= 0.96; s.vy *= 0.96; s.life -= dt * 0.9; if (s.life <= 0) { sparks.splice(i, 1); continue; } ctx.fillStyle = R.rgba(s.c, s.life); ctx.fillRect(s.x, s.y, 2, 2); }
  // threads between the notes already found
  ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 1;
  ctx.beginPath(); for (let k = 0; k < (done ? melody.length : step); k++) { const o = orbs[melody[k]]; if (k) ctx.lineTo(o.x, o.y); else ctx.moveTo(o.x, o.y); } ctx.stroke();
  ctx.globalCompositeOperation = 'source-over';
  if (!done && P.idle() > 8 && t - ghostT > 1.3) { ghostT = t; play(orbs[next], next); }
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('dot', { title: R.t(R.SITE.title), min: QA ? 300 : 2000 }).then(() => {
  const h = R.hint(R.t(C.hint));
  S.canvas.addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { step = melody.length - 1; play(orbs[melody[step]], melody[step]); }
});
