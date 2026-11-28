// 09 — The Secret Garden (الحديقة السرية)
// Every touch plants a stem that grows along a curved path, unfurls leaves and
// opens a procedurally drawn flower. Each flower keeps one message.
import * as R from './core.js';

const C = R.SITE.content;
const S = R.makeCanvas(document.body);
const { ctx } = S;
const rand = R.rng(909);
const palettes = [['#f4b8c8', '#e57c9c'], ['#f7d7a0', '#e6a85a'], ['#cfc2f5', '#9a86e6'], ['#f5f0e6', '#d8cdbb'], ['#ffb8a1', '#e9785f'], ['#b9e3d6', '#6cbfa6'], ['#f9c6e8', '#d987c4']];
const plants = [], flies = Array.from({ length: 40 }, () => ({ x: rand(), y: rand() * 0.8, ph: rand() * 6 }));
let opened = 0, msgIdx = 0, finished = false, grand = null;
const W = () => S.w, H = () => S.h;

function plant(x, big = false) {
  const h = H() * (big ? 0.4 : 0.2 + rand() * 0.28);
  const lean = (rand() - 0.5) * 0.5;
  const [c1, c2] = big ? ['#fff1f4', '#f4b8c8'] : palettes[plants.length % palettes.length];
  const p = { x, h, lean, grow: 0, bloom: 0, petals: big ? 21 : 5 + Math.floor(rand() * 8), shape: rand() < 0.5 ? 'round' : 'pointed', c1, c2, size: big ? 70 : 16 + rand() * 16, leaves: Array.from({ length: 2 + Math.floor(rand() * 3) }, () => ({ at: 0.25 + rand() * 0.55, side: rand() < 0.5 ? -1 : 1, len: 14 + rand() * 20 })), big, msg: big ? null : C.flowers[msgIdx++ % C.flowers.length], read: false, rot: rand() * 6 };
  plants.push(p);
  R.sound.tone(196 + plants.length * 22, 2.4, { gain: 0.04 });
  return p;
}
function stemPoint(p, k) {
  const base = H() * 0.94, y = base - p.h * k;
  const x = p.x + Math.sin(k * Math.PI * 0.9) * p.lean * p.h * 0.35 + p.lean * p.h * 0.2 * k;
  return [x, y];
}
function flowerAt(p) { return stemPoint(p, p.grow); }
const whisper = R.$('#whisper');
function read(p) {
  if (!p.msg || p.bloom < 0.9) return;
  const [x, y] = flowerAt(p);
  whisper.style.left = `${R.clamp(x, 160, W() - 160)}px`; whisper.style.top = `${Math.max(90, y - p.size * 1.6)}px`;
  whisper.querySelector('p').textContent = p.msg; whisper.classList.remove('on'); void whisper.offsetWidth; whisper.classList.add('on');
  clearTimeout(whisper.t); whisper.t = setTimeout(() => whisper.classList.remove('on'), 6500);
  R.sound.bell(523.25 + (opened % 5) * 60, { gain: 0.05 });
  if (!p.read) { p.read = true; opened++; if (opened >= 7 && !finished) setTimeout(finale, 3000); }
}
async function finale() {
  finished = true; whisper.classList.remove('on');
  grand = plant(W() / 2, true);
  R.sound.pad([196, 261.63, 329.63, 392], 10, 0.04);
  await R.wait(5200);
  const f = R.$('#final .for'); f.textContent = R.fmt(C.for); f.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1600, fill: 'forwards' });
  await R.reveal(R.$('#final p'), C.final, 'rise', { stagger: 90, duration: 1200 });
}
S.canvas.addEventListener('pointerdown', (e) => {
  // a flower nearby? read it. Otherwise plant.
  for (const p of plants) { const [x, y] = flowerAt(p); if (Math.hypot(x - e.clientX, y - e.clientY) < p.size * 1.8) { read(p); return; } }
  if (!finished && plants.length < 14) plant(e.clientX);
});
function drawFlower(x, y, p, t) {
  const open = R.ease.outBack(R.clamp(p.bloom)) * p.size;
  ctx.save(); ctx.translate(x, y); ctx.rotate(p.rot + t * (p.big ? 0.05 : 0.02));
  const layers = p.big ? 3 : 1;
  for (let L = layers; L >= 1; L--) {
    const n = p.big ? p.petals - L * 4 : p.petals;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + L * 0.3;
      ctx.save(); ctx.rotate(a);
      const len = open * (0.6 + L * 0.35), wid = len * (p.shape === 'round' ? 0.42 : 0.3);
      const g = ctx.createLinearGradient(0, 0, len, 0); g.addColorStop(0, p.c2); g.addColorStop(1, p.c1);
      ctx.fillStyle = g; ctx.globalAlpha = 0.92;
      ctx.beginPath(); ctx.moveTo(0, 0);
      ctx.bezierCurveTo(len * 0.3, -wid, len * (p.shape === 'round' ? 0.95 : 0.8), -wid * 0.8, len, 0);
      ctx.bezierCurveTo(len * (p.shape === 'round' ? 0.95 : 0.8), wid * 0.8, len * 0.3, wid, 0, 0);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(len * 0.15, 0); ctx.lineTo(len * 0.8, 0); ctx.stroke();
      ctx.restore();
    }
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#ffe9a8'; ctx.beginPath(); ctx.arc(0, 0, open * 0.18, 0, Math.PI * 2); ctx.fill();
  for (let i = 0; i < 10; i++) { const a = i * 2.4; ctx.fillStyle = '#e0a84f'; ctx.fillRect(Math.cos(a) * open * 0.12 - 1, Math.sin(a) * open * 0.12 - 1, 2, 2); }
  ctx.restore();
}
R.sound.toggle();
const P = R.pointer(S.canvas);
let ghostT = 0;
R.loop((dt, t) => {
  const w = W(), h = H();
  const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#060b09'); g.addColorStop(1, R.mixHex('#0c1712', '#1d3326', R.clamp(opened / 7)));
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  // ground
  ctx.fillStyle = '#060a08'; ctx.beginPath(); ctx.moveTo(0, h); for (let x = 0; x <= w; x += 20) ctx.lineTo(x, h * 0.94 + Math.sin(x * 0.01) * 6); ctx.lineTo(w, h); ctx.fill();
  // fireflies
  ctx.globalCompositeOperation = 'lighter';
  for (const f of flies) { const x = (f.x + Math.sin(t * 0.2 + f.ph) * 0.03) * w, y = (f.y + Math.cos(t * 0.17 + f.ph) * 0.03) * h; const b = 0.4 + 0.6 * Math.max(0, Math.sin(t * 1.8 + f.ph * 3)); const gg = ctx.createRadialGradient(x, y, 0, x, y, 6); gg.addColorStop(0, `rgba(230,255,170,${0.6 * b})`); gg.addColorStop(1, 'rgba(230,255,170,0)'); ctx.fillStyle = gg; ctx.fillRect(x - 6, y - 6, 12, 12); }
  ctx.globalCompositeOperation = 'source-over';
  for (const p of plants) {
    p.grow = Math.min(1, p.grow + dt * (p.big ? 0.22 : 0.45));
    if (p.grow >= 1) p.bloom = Math.min(1.2, p.bloom + dt * 0.7);
    // stem
    ctx.strokeStyle = '#3f6b4c'; ctx.lineWidth = p.big ? 5 : 2.2; ctx.lineCap = 'round';
    ctx.beginPath(); for (let k = 0; k <= p.grow; k += 0.02) { const [x, y] = stemPoint(p, k); if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); } ctx.stroke();
    for (const lf of p.leaves) {
      if (p.grow < lf.at) continue;
      const [x, y] = stemPoint(p, lf.at), grow = R.clamp((p.grow - lf.at) * 4) * lf.len * (p.big ? 2 : 1);
      ctx.fillStyle = '#4f8a5e'; ctx.save(); ctx.translate(x, y); ctx.rotate(lf.side * 0.9 - Math.PI / 2 * 0.2);
      ctx.beginPath(); ctx.ellipse(lf.side * grow * 0.5, -grow * 0.2, grow * 0.55, grow * 0.2, lf.side * -0.5, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
    if (p.grow >= 1) { const [x, y] = flowerAt(p); drawFlower(x, y, p, t); if (p.msg && !p.read && p.bloom > 0.9) { ctx.strokeStyle = `rgba(255,240,220,${0.25 + 0.25 * Math.sin(t * 3)})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, p.size * 1.6, 0, Math.PI * 2); ctx.stroke(); } }
  }
  if (P.idle() > 8 && !finished && t - ghostT > 3) {
    ghostT = t;
    const unread = plants.find((p) => !p.read && p.bloom > 0.9 && !p.big);
    if (unread) read(unread); else if (plants.length < 9) plant(w * (0.15 + rand() * 0.7));
  }
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('breath', { title: R.SITE.title.ar, min: QA ? 300 : 2200 }).then(() => {
  const h = R.hint(C.hint);
  S.canvas.addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { for (let i = 0; i < 6; i++) { const p = plant(S.w * (0.12 + i * 0.15)); p.grow = 1; p.bloom = 1; p.read = true; } opened = 7; finale(); }
});
