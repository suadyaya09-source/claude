// 17 — The Butterfly Effect (أثر الفراشة)
// A grey, orderly field. One wing-beat sends a wave; every point it touches
// blooms into colour and, now and then, sends a smaller wave of its own.
import * as R from './core.js';

const C = R.SITE.content;
const S = R.makeCanvas(document.body);
const { ctx } = S;
const rand = R.rng(1717);
let pts = [], waves = [], bloomed = 0, stage = 0, finished = false;
const colours = ['#e2577a', '#f29e4c', '#f6d55c', '#3caea3', '#5b8def', '#9b6fe0', '#f28cb1'];
function setup() {
  pts = [];
  const gap = Math.max(18, Math.min(S.w, S.h) / 34);
  for (let y = gap / 2; y < S.h; y += gap) for (let x = gap / 2; x < S.w; x += gap) {
    pts.push({ x: x + (rand() - 0.5) * gap * 0.3, y: y + (rand() - 0.5) * gap * 0.3, a: rand() * 6.28, on: 0, c: colours[Math.floor(rand() * colours.length)], petals: 4 + Math.floor(rand() * 4), size: gap * (0.28 + rand() * 0.2), t: 0, emits: rand() < 0.06 });
  }
  bloomed = 0;
}
setup(); S.onResize(setup);
const fly = { x: 0, y: 0, tx: 0, ty: 0, flap: 0, beat: 0 };
fly.x = fly.tx = innerWidth * 0.5; fly.y = fly.ty = innerHeight * 0.55;
const P = R.pointer(S.canvas);
function flap(x, y, strength = 1) {
  waves.push({ x, y, r: 0, speed: 260 * strength, life: 1, strength });
  fly.beat = 1;
  R.sound.noise(0.35, 0.03 * strength, 900); R.sound.tone(392 + rand() * 200, 1.6, { gain: 0.03 * strength });
  if (stage === 0) { stage = 1; whisper(C.first); }
}
S.canvas.addEventListener('pointerdown', (e) => { fly.tx = e.clientX; fly.ty = e.clientY; flap(e.clientX, e.clientY, 1.4); });
function whisper(text) { const el = R.$('#whisper'); el.classList.remove('on'); setTimeout(() => { el.textContent = text; el.classList.add('on'); }, 400); }
async function finale() {
  finished = true; R.$('#whisper').classList.remove('on');
  R.sound.pad([261.63, 329.63, 392, 523.25], 10, 0.04);
  await R.wait(1200);
  await R.reveal(R.$('#final p'), C.final, 'rise', { stagger: 85, duration: 1200 });
  R.signoff(R.$('#final p'), C.signature);
}
R.sound.toggle();
R.loop((dt, t) => {
  const w = S.w, h = S.h;
  ctx.fillStyle = '#ecebe6'; ctx.fillRect(0, 0, w, h);
  if (P.active && !P.down) { fly.tx = P.x; fly.ty = P.y - 30; }
  if (P.idle() > 7 && !finished) { fly.tx = w * (0.5 + 0.3 * Math.sin(t * 0.4)); fly.ty = h * (0.5 + 0.25 * Math.sin(t * 0.53)); if (Math.floor(t * 0.4) !== Math.floor((t - dt) * 0.4)) flap(fly.x, fly.y, 1.2); }
  fly.x = R.lerp(fly.x, fly.tx + Math.sin(t * 2.3) * 14, dt * 1.8); fly.y = R.lerp(fly.y, fly.ty + Math.sin(t * 3.1) * 10, dt * 1.8);
  fly.beat *= 1 - dt * 3;
  // waves
  for (let i = waves.length - 1; i >= 0; i--) { const v = waves[i]; v.r += v.speed * dt; v.life -= dt * 0.35; if (v.life <= 0) { waves.splice(i, 1); continue; } ctx.strokeStyle = `rgba(37,36,33,${v.life * 0.15})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(v.x, v.y, v.r, 0, Math.PI * 2); ctx.stroke(); }
  bloomed = 0;
  for (const p of pts) {
    if (!p.on) for (const v of waves) { const d = Math.hypot(p.x - v.x, p.y - v.y); if (Math.abs(d - v.r) < 14 && rand() < 0.85 * v.life) { p.on = 0.001; if (p.emits && waves.length < 40) waves.push({ x: p.x, y: p.y, r: 0, speed: 150, life: 0.75, strength: 0.6 }); break; } }
    if (p.on) { p.on = Math.min(1, p.on + dt * 1.2); bloomed++; }
    p.a += dt * (0.2 + p.on * 0.6);
    if (!p.on) { ctx.strokeStyle = 'rgba(80,78,72,.35)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(p.x - Math.cos(p.a) * 4, p.y - Math.sin(p.a) * 4); ctx.lineTo(p.x + Math.cos(p.a) * 4, p.y + Math.sin(p.a) * 4); ctx.stroke(); continue; }
    const k = R.ease.outBack(p.on), s = p.size * k;
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a);
    ctx.fillStyle = p.c; ctx.globalAlpha = 0.85;
    for (let i = 0; i < p.petals; i++) { ctx.rotate(Math.PI * 2 / p.petals); ctx.beginPath(); ctx.ellipse(s * 0.55, 0, s * 0.55, s * 0.22, 0, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1; ctx.fillStyle = '#fff6dc'; ctx.beginPath(); ctx.arc(0, 0, s * 0.16, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  const frac = bloomed / pts.length;
  if (frac > 0.45 && stage === 1) { stage = 2; whisper(C.middle); }
  if (frac > 0.93 && !finished) finale();
  if (frac > 0.3 && frac < 0.93 && rand() < 0.02) { const p = pts[Math.floor(rand() * pts.length)]; if (p.on) waves.push({ x: p.x, y: p.y, r: 0, speed: 180, life: 0.8, strength: 0.6 }); }
  // the butterfly
  const open = 0.25 + 0.75 * Math.abs(Math.sin(t * (6 + fly.beat * 14)));
  ctx.save(); ctx.translate(fly.x, fly.y); ctx.rotate(Math.sin(t * 1.3) * 0.15);
  for (const side of [-1, 1]) {
    ctx.save(); ctx.scale(side * open, 1);
    const g = ctx.createLinearGradient(0, -30, 34, 20); g.addColorStop(0, finished ? '#e2577a' : '#2b2a27'); g.addColorStop(1, finished ? '#f6d55c' : '#6b6860');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(0, -2); ctx.bezierCurveTo(14, -34, 40, -30, 32, -6); ctx.bezierCurveTo(28, 4, 10, 2, 0, 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, 2); ctx.bezierCurveTo(20, 6, 26, 26, 12, 26); ctx.bezierCurveTo(4, 26, 2, 12, 0, 4); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = '#1f1e1b'; ctx.beginPath(); ctx.ellipse(0, 4, 2.2, 13, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#1f1e1b'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, -8); ctx.quadraticCurveTo(-6, -20, -9, -22); ctx.moveTo(0, -8); ctx.quadraticCurveTo(6, -20, 9, -22); ctx.stroke();
  ctx.restore();
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('dot', { title: R.SITE.title.ar, min: QA ? 300 : 2000 }).then(() => {
  const h = R.hint(C.hint);
  S.canvas.addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { pts.forEach((p) => { if (rand() < 0.95) p.on = 1; }); stage = 2; }
});
