// 11 — The Art of Breathing (فنّ التنفّس)
import * as R from './core.js';

const C = R.SITE.content;
const S = R.makeCanvas(document.body, { alpha: true });
const { ctx } = S;
document.body.style.background = '';
const IN = 4.5, OUT = 6.5, CYCLE = IN + OUT;
let breaths = 0, sync = 0, finished = false, lastPhase = 'out', clock = 0;
const P = R.pointer(S.canvas);
const lines = R.$('#lines');
C.lines.forEach((l) => lines.append(R.el('p', {}, l)));
const cue = R.$('#cue');
function nextLine() {
  const ps = [...lines.children];
  ps.forEach((p, i) => { p.classList.toggle('old', i < breaths - 1); p.classList.toggle('on', i === breaths - 1); p.style.display = i < breaths - 3 ? 'none' : ''; });
}
async function finale() {
  finished = true;
  [...lines.children].forEach((p) => p.classList.add('old'));
  R.sound.pad([174.61, 220, 261.63, 349.23], 12, 0.04);
  await R.wait(1500);
  await R.reveal(R.$('#final p'), C.final, 'blur', { stagger: 120, duration: 1600 });
  R.signoff(R.$('#final p'), C.signature);
}
R.sound.toggle();
R.loop((dt, t) => {
  clock += dt;
  const ph = clock % CYCLE, inhaling = ph < IN;
  const k = inhaling ? R.ease.sine(ph / IN) : 1 - R.ease.sine((ph - IN) / OUT);
  // syncing: holding during the inhale and releasing during the exhale makes the light bloom faster
  const held = P.down || (P.ghost && inhaling);
  if (P.idle() > 8) P.ghost = true;
  sync = R.clamp(sync + dt * ((held === inhaling) ? 0.25 : -0.15));
  const phase = inhaling ? 'in' : 'out';
  if (phase !== lastPhase) {
    lastPhase = phase;
    cue.textContent = inhaling ? C.inhale : C.exhale;
    if (inhaling) { R.sound.tone(196, IN, { gain: 0.035, attack: IN * 0.8, type: 'sine' }); R.sound.tone(293.66, IN, { gain: 0.02, attack: IN * 0.8 }); }
    else { breaths++; if (breaths <= C.lines.length) nextLine(); if (breaths >= C.lines.length + 1 && !finished) finale(); R.sound.tone(146.83, OUT, { gain: 0.03, attack: 0.4 }); }
  }
  cue.style.opacity = String(finished ? 0 : 0.35 + 0.5 * k);
  const w = S.w, h = S.h, cx = w / 2, cy = h * 0.46, base = Math.min(w, h) * 0.13;
  ctx.clearRect(0, 0, w, h);
  // breathing light
  const rad = base * (1 + k * 0.9);
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad * 2.4);
  g.addColorStop(0, `rgba(255,255,250,${0.7 + 0.2 * k})`); g.addColorStop(0.45, `rgba(170,210,190,${0.18 + 0.2 * k + sync * 0.15})`); g.addColorStop(1, 'rgba(170,210,190,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, rad * 2.4, 0, Math.PI * 2); ctx.fill();
  // a rosette of circles: one more ring of petals with every completed breath
  const layers = Math.min(6, breaths + 1);
  for (let L = 0; L < layers; L++) {
    const n = 6 * (L + 1), rr = base * (0.55 + L * 0.38) * (0.92 + k * 0.16), pr = base * (0.55 + L * 0.12);
    const grow = L === layers - 1 ? R.clamp((clock % CYCLE) / CYCLE * 2) : 1;
    ctx.strokeStyle = `rgba(63,110,92,${(0.28 - L * 0.03) * grow})`; ctx.lineWidth = 1;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + L * 0.26 + t * 0.02 * (L % 2 ? -1 : 1);
      ctx.beginPath(); ctx.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, pr, 0, Math.PI * 2); ctx.stroke();
    }
  }
  ctx.strokeStyle = `rgba(95,156,134,${0.5 + 0.3 * k})`; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('breath', { title: R.SITE.title.ar, min: QA ? 300 : 2600 }).then(() => {
  const h = R.hint(C.hint, { delay: 1500 });
  S.canvas.addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { breaths = C.lines.length; nextLine(); clock = CYCLE - 0.2 + IN; }
});
