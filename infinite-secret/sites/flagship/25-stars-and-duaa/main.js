// 25 — بين النجوم والدعاء: two rings of stars turning in opposite directions;
// gold stars keep Saud's words, white stars keep his prayers.
import * as R from './core.js';

const C = R.SITE.content;
const S = R.makeCanvas(document.body);
const { ctx } = S;
const rand = R.rng(2525);
const field = Array.from({ length: 700 }, () => ({ a: rand() * Math.PI * 2, r: Math.sqrt(rand()), s: rand() * 1.3 + 0.2, p: rand() * 6 }));
const loves = C.items.filter((x) => x.kind === 'love'), duaas = C.items.filter((x) => x.kind === 'duaa');
const stars = [
  ...loves.map((it, i) => ({ it, ring: 0, a: (i / loves.length) * Math.PI * 2, seen: false })),
  ...duaas.map((it, i) => ({ it, ring: 1, a: (i / duaas.length) * Math.PI * 2 + 0.3, seen: false })),
];
let fade = 0, rot = 0, seen = 0, finished = false, bright = 0;
const pos = (s) => { const m = Math.min(S.w, S.h), r = m * (s.ring ? 0.42 : 0.25), a = s.a + (s.ring ? -rot : rot); return [S.w / 2 + Math.cos(a) * r, S.h * 0.44 + Math.sin(a) * r * 0.62]; };
const card = R.$('#card');
async function show(s) {
  card.classList.remove('on', 'love', 'duaa');
  await R.wait(250);
  card.classList.add(s.it.kind);
  card.querySelector('.kind').textContent = s.it.kind === 'love' ? 'من قلبي' : 'دعاء';
  card.querySelector('p').textContent = s.it.text;
  card.classList.add('on');
  R.sound.bell(s.ring ? 523.25 : 392, { gain: 0.06 });
  if (!s.seen) { s.seen = true; seen++; if (seen >= 7 && !finished) setTimeout(finale, 5200); }
}
async function finale() {
  finished = true; card.classList.remove('on');
  R.sound.pad([196, 261.63, 329.63, 392], 9, 0.045);
  await R.reveal(R.$('#final p'), C.final, 'rise', { stagger: 80 });
  R.signoff(R.$('#final p'), C.signature);
}
S.canvas.addEventListener('pointerdown', (e) => {
  let best = null, bd = 50;
  for (const s of stars) { const [x, y] = pos(s); const d = Math.hypot(x - e.clientX, y - e.clientY); if (d < bd) { bd = d; best = s; } }
  if (best) show(best);
});
R.sound.toggle();
const P = R.pointer(S.canvas);
let ghostT = 0, toggle = 0;
R.loop((dt, t) => {
  rot += dt * 0.05;
  bright = R.lerp(bright, seen / stars.length, dt);
  const w = S.w, h = S.h;
  const g = ctx.createRadialGradient(w / 2, h * 0.44, 0, w / 2, h * 0.44, Math.max(w, h) * 0.8);
  g.addColorStop(0, R.mixHex('#0b1028', '#2a2a5a', bright)); g.addColorStop(1, '#03040a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  for (const f of field) { const r = f.r * Math.max(w, h) * 0.7, a = f.a + rot * 0.2; ctx.fillStyle = `rgba(240,236,228,${0.2 + 0.3 * Math.sin(t * 1.5 + f.p) ** 2})`; ctx.fillRect(w / 2 + Math.cos(a) * r, h * 0.44 + Math.sin(a) * r, f.s, f.s); }
  // the two orbits
  for (const ring of [0, 1]) { const m = Math.min(w, h), r = m * (ring ? 0.42 : 0.25); ctx.strokeStyle = ring ? 'rgba(207,216,255,.12)' : 'rgba(233,196,106,.14)'; ctx.beginPath(); ctx.ellipse(w / 2, h * 0.44, r, r * 0.62, 0, 0, 7); ctx.stroke(); }
  ctx.globalCompositeOperation = 'lighter';
  for (const s of stars) {
    const [x, y] = pos(s), col = s.ring ? '207,216,255' : '233,196,106', k = s.seen ? 0.6 : 0.85 + 0.15 * Math.sin(t * 2.4 + s.a * 3);
    const gg = ctx.createRadialGradient(x, y, 0, x, y, 26); gg.addColorStop(0, `rgba(${col},${k})`); gg.addColorStop(0.2, `rgba(${col},${k * 0.5})`); gg.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = gg; ctx.fillRect(x - 26, y - 26, 52, 52);
  }
  // the centre: a small steady light
  const cg = ctx.createRadialGradient(w / 2, h * 0.44, 0, w / 2, h * 0.44, 60 + bright * 60); cg.addColorStop(0, 'rgba(255,240,210,.55)'); cg.addColorStop(1, 'rgba(255,240,210,0)');
  ctx.fillStyle = cg; ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  fade = R.lerp(fade, finished ? 1 : 0, dt * 1.6);
  if (fade > 0.01) { ctx.fillStyle = `rgba(3,4,10,${fade * 0.8})`; ctx.fillRect(0, 0, w, h); }
  if (P.idle() > 8 && !finished && t - ghostT > 5.5) { ghostT = t; toggle ^= 1; const s = stars.filter((x) => !x.seen && x.ring === toggle)[0] || stars.find((x) => !x.seen); if (s) show(s); }
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('iris', { title: R.SITE.title.ar, min: QA ? 300 : 2000 }).then(() => {
  const h = R.hint(C.hint);
  S.canvas.addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { stars.slice(0, 6).forEach((s) => { s.seen = true; }); seen = 6; show(stars[7]); }
});
