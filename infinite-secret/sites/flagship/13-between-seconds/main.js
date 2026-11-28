// 13 — The Room Between Seconds
import * as R from './core.js';

const C = R.SITE.content;
const S = R.makeCanvas(document.body);
const { ctx } = S;
const rand = R.rng(1313);
// suspended matter: drops, dust, petals and a few paper scraps, each with depth and a velocity frozen in time
const things = Array.from({ length: 520 }, () => {
  const kind = rand() < 0.55 ? 'drop' : rand() < 0.7 ? 'dust' : rand() < 0.85 ? 'petal' : 'paper';
  return { kind, x: rand(), y: rand(), z: 0.2 + rand() * 1.6, vx: (rand() - 0.5) * 0.02, vy: kind === 'drop' ? 0.08 + rand() * 0.06 : (rand() - 0.5) * 0.02, rot: rand() * 6, vr: (rand() - 0.5) * 2, s: 0.6 + rand() };
});
const N = C.reasons.length;
let time = 0.0, target = 0.0, seen = new Set(), current = -1, finished = false;
const tl = R.$('#timeline'), head = R.$('.head', tl), marks = R.$('.marks', tl);
for (let i = 0; i < N; i++) { const m = R.el('i'); m.style.left = `${((i + 0.5) / N) * 100}%`; marks.append(m); }
let drag = false;
const fromX = (cx) => { const r = tl.getBoundingClientRect(); return R.clamp((cx - r.left) / r.width); };
tl.addEventListener('pointerdown', (e) => { drag = true; target = fromX(e.clientX); tl.setPointerCapture(e.pointerId); });
tl.addEventListener('pointermove', (e) => { if (drag) target = fromX(e.clientX); });
tl.addEventListener('pointerup', () => { drag = false; });
addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') target = R.clamp(target + 1 / N); if (e.key === 'ArrowLeft') target = R.clamp(target - 1 / N); });
const reason = R.$('#reason');
function show(i) {
  if (i === current) return;
  current = i; reason.classList.add('off');
  setTimeout(() => { reason.querySelector('.no').textContent = `السبب ${R.arNum(i + 1)}`; reason.querySelector('p').textContent = C.reasons[i]; reason.classList.remove('off'); }, 380);
  if (!seen.has(i)) { seen.add(i); marks.children[i].classList.add('seen'); R.sound.tone(440 * Math.pow(2, [0, 2, 4, 7, 9, 12][i % 6] / 12), 1.8, { gain: 0.05, type: 'triangle' }); }
  if (seen.size >= 8 && !finished) setTimeout(finale, 3500);
}
async function finale() {
  finished = true; reason.classList.add('off'); tl.style.opacity = 0.25;
  R.sound.pad([220, 261.63, 329.63, 392], 9, 0.04);
  await R.reveal(R.$('#final p'), C.final, 'blur', { stagger: 80, duration: 1300 });
  R.signoff(R.$('#final p'), C.signature);
}
R.sound.toggle();
const P = R.pointer(window);
let tickT = 0;
R.loop((dt, t) => {
  if (!drag && P.idle() > 7 && !finished) target = R.clamp(target + dt * 0.03 > 1 ? 0 : target + dt * 0.03);
  const prev = time;
  time = R.lerp(time, target, Math.min(1, dt * 6));
  const speed = Math.abs(time - prev) / Math.max(dt, 1e-3);
  head.style.left = `${time * 100}%`;
  head.querySelector('span').textContent = `${R.arNum((time * 0.999).toFixed(3))} ث`;
  const near = Math.round(time * N - 0.5);
  if (Math.abs(time * N - 0.5 - near) < 0.32 && near >= 0 && near < N) show(near);
  if (speed > 0.05 && t - tickT > 0.12) { tickT = t; R.sound.tone(1800, 0.05, { gain: 0.01, type: 'square', wet: false }); }
  const w = S.w, h = S.h, scrub = time * 6;
  const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#141a26'); g.addColorStop(1, '#0a0c12'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  // the window's light, frozen mid-afternoon
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const beam = ctx.createLinearGradient(w * 0.15, 0, w * 0.65, h); beam.addColorStop(0, 'rgba(233,196,106,.16)'); beam.addColorStop(1, 'rgba(233,196,106,0)');
  ctx.fillStyle = beam; ctx.beginPath(); ctx.moveTo(w * 0.08, 0); ctx.lineTo(w * 0.3, 0); ctx.lineTo(w * 0.78, h); ctx.lineTo(w * 0.42, h); ctx.fill(); ctx.restore();
  // a stopped clock
  const cx = w * 0.78, cy = h * 0.3, cr = Math.min(w, h) * 0.17;
  ctx.strokeStyle = 'rgba(236,232,223,.12)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(cx, cy, cr, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = 'rgba(236,232,223,.16)'; ctx.font = `${cr * 0.13}px ${getComputedStyle(document.body).getPropertyValue('--font-ar')}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ['١٢', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩', '١٠', '١١'].forEach((n, i) => { const a = i / 12 * Math.PI * 2 - Math.PI / 2; ctx.fillText(n, cx + Math.cos(a) * cr * 0.82, cy + Math.sin(a) * cr * 0.82); });
  const sec = (time * 0.999) * Math.PI * 2 / 60 - Math.PI / 2 + 0.6;
  ctx.strokeStyle = 'rgba(233,196,106,.5)'; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(sec) * cr * 0.9, cy + Math.sin(sec) * cr * 0.9); ctx.stroke();
  ctx.strokeStyle = 'rgba(236,232,223,.3)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(-0.9) * cr * 0.5, cy + Math.sin(-0.9) * cr * 0.5); ctx.stroke();
  // suspended matter, sorted far to near, moved only by scrubbing
  things.sort((a, b) => a.z - b.z);
  for (const o of things) {
    const px = ((o.x + o.vx * scrub) % 1 + 1) % 1 * w, py = ((o.y + o.vy * scrub) % 1 + 1) % 1 * h;
    const k = 1 / o.z, a = R.clamp(0.15 + 0.6 * k);
    ctx.save(); ctx.translate(px, py); ctx.rotate(o.rot + o.vr * scrub);
    if (o.kind === 'drop') { ctx.fillStyle = `rgba(200,225,255,${a * 0.7})`; ctx.beginPath(); ctx.ellipse(0, 0, 1.2 * k * o.s, 3.2 * k * o.s, 0, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.fillRect(-0.4, -1.5 * k, 0.8, 0.8); }
    else if (o.kind === 'dust') { ctx.fillStyle = `rgba(233,196,106,${a * 0.6})`; ctx.fillRect(0, 0, 1.4 * k, 1.4 * k); }
    else if (o.kind === 'petal') { ctx.fillStyle = `rgba(242,170,180,${a * 0.75})`; ctx.beginPath(); ctx.ellipse(0, 0, 5 * k * o.s, 2.6 * k * o.s, 0, 0, Math.PI * 2); ctx.fill(); }
    else { ctx.fillStyle = `rgba(236,232,223,${a * 0.5})`; ctx.fillRect(-8 * k, -5 * k, 16 * k, 10 * k); ctx.strokeStyle = `rgba(80,80,90,${a * 0.4})`; ctx.lineWidth = 0.5; for (let l = -2; l <= 2; l++) { ctx.beginPath(); ctx.moveTo(-6 * k, l * 1.8 * k); ctx.lineTo(6 * k, l * 1.8 * k); ctx.stroke(); } }
    ctx.restore();
  }
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('count', { title: R.SITE.title.ar, min: QA ? 300 : 2000 }).then(() => {
  const h = R.hint(C.hint);
  tl.addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { for (let i = 0; i < 7; i++) { seen.add(i); marks.children[i].classList.add('seen'); } target = 7.5 / N; }
});
