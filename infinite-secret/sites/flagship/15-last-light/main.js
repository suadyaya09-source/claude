// 15 — The Last Light
import * as R from './core.js';

const C = R.SITE.content;
const S = R.makeCanvas(document.body);
const { ctx } = S;
let room = null, lit = 0, finished = false, lampOn = 0;
const found = new Array(C.notes.length).fill(0), done = new Array(C.notes.length).fill(false);
// the room is drawn once, in warm line-work, and only revealed by light
function drawRoom(w, h) {
  const c = document.createElement('canvas'); c.width = Math.ceil(w * S.dpr); c.height = Math.ceil(h * S.dpr);
  const x = c.getContext('2d'); x.scale(S.dpr, S.dpr);
  const wall = x.createLinearGradient(0, 0, 0, h); wall.addColorStop(0, '#3a2a1c'); wall.addColorStop(1, '#2a1d13');
  x.fillStyle = wall; x.fillRect(0, 0, w, h);
  x.fillStyle = '#20160e'; x.fillRect(0, h * 0.8, w, h * 0.2);
  x.strokeStyle = '#f2dcb4'; x.lineWidth = 2; x.lineCap = 'round'; x.lineJoin = 'round';
  const L = (pts) => { x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a * w, b * h) : x.moveTo(a * w, b * h))); x.stroke(); };
  // window with moon
  x.strokeRect(w * 0.08, h * 0.12, w * 0.2, h * 0.38); L([[0.18, 0.12], [0.18, 0.5]]); L([[0.08, 0.31], [0.28, 0.31]]);
  x.beginPath(); x.arc(w * 0.23, h * 0.2, Math.min(w, h) * 0.03, 0, 7); x.stroke();
  // bookshelf
  x.strokeRect(w * 0.7, h * 0.14, w * 0.2, h * 0.5);
  for (let s = 0; s < 4; s++) { L([[0.7, 0.14 + s * 0.125], [0.9, 0.14 + s * 0.125]]); for (let b = 0; b < 9; b++) { const bx = 0.71 + b * 0.02, bh = 0.07 + (b * 7 % 5) * 0.008; L([[bx, 0.14 + (s + 1) * 0.125], [bx, 0.14 + (s + 1) * 0.125 - bh]]); } }
  // empty frame
  x.strokeRect(w * 0.42, h * 0.18, w * 0.13, h * 0.17); x.strokeRect(w * 0.43, h * 0.195, w * 0.11, h * 0.14);
  // table, cup, lamp
  L([[0.4, 0.62], [0.7, 0.62]]); L([[0.43, 0.62], [0.43, 0.8]]); L([[0.67, 0.62], [0.67, 0.8]]);
  x.strokeRect(w * 0.53, h * 0.575, w * 0.03, h * 0.045); x.beginPath(); x.arc(w * 0.565, h * 0.597, h * 0.012, -1.2, 1.2); x.stroke();
  L([[0.46, 0.62], [0.47, 0.5]]); L([[0.43, 0.5], [0.51, 0.5], [0.49, 0.44], [0.45, 0.44], [0.43, 0.5]]);
  // plant
  L([[0.12, 0.8], [0.14, 0.7], [0.18, 0.7], [0.2, 0.8]]);
  for (let i = 0; i < 7; i++) { const a = -Math.PI / 2 + (i - 3) * 0.32; x.beginPath(); x.moveTo(w * 0.16, h * 0.7); x.quadraticCurveTo(w * (0.16 + Math.cos(a) * 0.03), h * (0.7 + Math.sin(a) * 0.08), w * (0.16 + Math.cos(a) * 0.07), h * (0.7 + Math.sin(a) * 0.14)); x.stroke(); }
  // chair
  L([[0.28, 0.8], [0.3, 0.62], [0.36, 0.62], [0.36, 0.8]]); L([[0.3, 0.62], [0.29, 0.46]]);
  // floorboards
  x.globalAlpha = 0.35; for (let i = 0; i < 14; i++) L([[i / 14, 0.8], [i / 14 - 0.05, 1]]); x.globalAlpha = 1;
  // the notes, written on the wall by hand
  x.fillStyle = '#ffe2b2'; x.textAlign = 'center'; x.direction = 'rtl';
  const fam = getComputedStyle(document.body).getPropertyValue('--font-ar') || 'serif';
  C.notes.forEach((n) => {
    const fs = Math.max(14, Math.min(20, w / 58)); x.font = `${fs}px ${fam}`;
    const words = n.text.split(' '), lines = []; let line = '';
    for (const wd of words) { const tl = line ? line + ' ' + wd : wd; if (x.measureText(tl).width > Math.max(150, w * 0.2) && line) { lines.push(line); line = wd; } else line = tl; }
    lines.push(line);
    lines.forEach((l, i) => x.fillText(l, n.at[0] * w, n.at[1] * h + 60 + i * fs * 1.7));
  });
  return c;
}
const P = R.pointer(S.canvas);
let lx = 0, ly = 0;
S.onResize((w, h) => { room = drawRoom(w, h); });
room = drawRoom(S.w, S.h);
async function finale() {
  finished = true;
  R.sound.pad([196, 246.94, 293.66, 392], 10, 0.045);
  await R.wait(2200);
  await R.reveal(R.$('#final p'), C.final, 'rise', { stagger: 80, duration: 1100 });
  R.signoff(R.$('#final p'), C.signature);
}
R.sound.toggle();
R.loop((dt, t) => {
  const w = S.w, h = S.h;
  if (P.idle() > 7 && !finished) {
    const next = C.notes.findIndex((n, i) => !done[i]);
    if (next >= 0) { const n = C.notes[next]; P.x = R.lerp(P.x, n.at[0] * w, dt * 0.8); P.y = R.lerp(P.y, n.at[1] * h + 70, dt * 0.8); P.active = true; }
  }
  lx = R.lerp(lx || P.x, P.x, Math.min(1, dt * 8)); ly = R.lerp(ly || P.y, P.y, Math.min(1, dt * 8));
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
  const flicker = 1 + Math.sin(t * 17) * 0.02 + Math.sin(t * 7.3) * 0.03;
  const rad = Math.min(w, h) * 0.2 * flicker;
  // ambient candles at found notes, and finally the lamp fills the room
  lampOn = R.lerp(lampOn, finished ? 1 : 0, dt * 0.5);
  ctx.save();
  ctx.beginPath(); ctx.arc(lx, ly, rad, 0, Math.PI * 2);
  C.notes.forEach((n, i) => { if (done[i]) { ctx.moveTo(n.at[0] * w + 140, n.at[1] * h + 70); ctx.arc(n.at[0] * w, n.at[1] * h + 70, 140, 0, Math.PI * 2); } });
  if (lampOn > 0.01) { ctx.moveTo(w * 0.47 + w * 2 * lampOn, h * 0.5); ctx.arc(w * 0.47, h * 0.5, w * 2 * lampOn, 0, Math.PI * 2); }
  ctx.clip();
  ctx.drawImage(room, 0, 0, w, h);
  ctx.restore();
  // warm falloff: the light's glow over the drawing
  ctx.globalCompositeOperation = 'multiply';
  const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, rad);
  g.addColorStop(0, '#fff4de'); g.addColorStop(0.7, '#b98652'); g.addColorStop(1, '#000');
  ctx.fillStyle = lampOn > 0.5 ? '#f6e3c6' : g; ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'lighter';
  const halo = ctx.createRadialGradient(lx, ly, 0, lx, ly, rad * 1.3);
  halo.addColorStop(0, 'rgba(255,180,94,.18)'); halo.addColorStop(1, 'rgba(255,180,94,0)');
  ctx.fillStyle = halo; ctx.fillRect(0, 0, w, h);
  C.notes.forEach((n, i) => {
    const nx = n.at[0] * w, ny = n.at[1] * h + 70;
    if (!done[i] && Math.hypot(nx - lx, ny - ly) < rad * 0.6) { found[i] += dt; if (found[i] > 1.1) { done[i] = true; lit++; R.sound.bell([392, 440, 493.88, 587.33, 659.25][i], { gain: 0.06 }); if (lit === C.notes.length) finale(); } }
    if (done[i]) { const cg = ctx.createRadialGradient(nx, ny - 60, 0, nx, ny - 60, 30); cg.addColorStop(0, `rgba(255,190,110,${0.5 + 0.2 * Math.sin(t * 9 + i)})`); cg.addColorStop(1, 'rgba(255,190,110,0)'); ctx.fillStyle = cg; ctx.fillRect(nx - 30, ny - 90, 60, 60); }
  });
  ctx.globalCompositeOperation = 'source-over';
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('dot', { title: R.SITE.title.ar, min: QA ? 300 : 2200 }).then(() => {
  const h = R.hint(C.hint);
  S.canvas.addEventListener('pointermove', () => h.hide(), { once: true });
  if (QA) { for (let i = 0; i < 4; i++) { done[i] = true; lit++; } }
});
