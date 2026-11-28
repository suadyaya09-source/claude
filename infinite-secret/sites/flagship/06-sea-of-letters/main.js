// 06 — The Ocean of Everything (محيط كل شيء)
// A height-field wave simulation; ripples refract a hidden sea floor on which
// a message is written. Wherever the water has moved, the writing surfaces.
import * as R from './core.js';

const C = R.SITE.content;
const S = R.makeCanvas(document.body, { dpr: 1 });
const { ctx } = S;
let W = 0, H = 0, cell = 4, A, B, reveal, floor, floorPix, img, off, octx, energy = 0, phaseShown = -1, finished = false, moonUp = 0;
const rand = R.rng(606);
function setup() {
  cell = innerWidth < 700 ? 3 : 4;
  W = Math.ceil(S.w / cell); H = Math.ceil(S.h / cell);
  A = new Float32Array(W * H); B = new Float32Array(W * H); reveal = new Float32Array(W * H);
  off = document.createElement('canvas'); off.width = W; off.height = H; octx = off.getContext('2d'); img = octx.createImageData(W, H);
  // the sea floor: dark sand with caustic veins and the message written into it
  floor = document.createElement('canvas'); floor.width = W; floor.height = H;
  const f = floor.getContext('2d');
  const g = f.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#05223a'); g.addColorStop(1, '#020c17');
  f.fillStyle = g; f.fillRect(0, 0, W, H);
  for (let i = 0; i < W * H / 40; i++) { f.fillStyle = `rgba(120,190,230,${rand() * 0.07})`; f.fillRect(rand() * W, rand() * H, 1 + rand() * 2, 1); }
  const fam = getComputedStyle(document.body).getPropertyValue('--font-ar') || 'serif';
  f.direction = 'rtl'; f.textAlign = 'center'; f.textBaseline = 'middle';
  const fs = Math.max(12, Math.min(W / 17, 36));
  f.font = `${fs}px ${fam}`;
  const words = C.message.split(' '), lines = []; let line = '';
  for (const w of words) { const tl = line ? line + ' ' + w : w; if (f.measureText(tl).width > W * 0.78 && line) { lines.push(line); line = w; } else line = tl; }
  lines.push(line);
  f.fillStyle = 'rgba(170,225,255,.95)';
  lines.forEach((l, i) => f.fillText(l, W / 2, H * 0.5 + (i - (lines.length - 1) / 2) * fs * 1.6));
  f.font = `${fs * 1.6}px ${fam}`; f.fillStyle = 'rgba(200,240,255,1)';
  f.fillText(R.fmt(C.name), W / 2, H * 0.5 - (lines.length / 2 + 1.3) * fs * 1.6);
  floorPix = f.getImageData(0, 0, W, H).data;
}
setup(); S.onResize(setup);

function drop(x, y, r = 3, s = 120) {
  const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
  for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    const X = gx + i, Y = gy + j; if (X < 1 || Y < 1 || X >= W - 1 || Y >= H - 1) continue;
    const d = Math.hypot(i, j); if (d <= r) A[Y * W + X] += s * (1 - d / r);
  }
}
const P = R.pointer(S.canvas);
let lastDrop = 0, drops = 0;
const notes = R.scale(146.83, [0, 3, 5, 7, 10], 3);
let waveIdx = 0, lastWave = 0;
function waveMessage() {
  const now = performance.now();
  if (now - lastWave < 2600 || finished) return;
  lastWave = now;
  const el = R.$('#whisper'); el.classList.remove('on');
  setTimeout(() => { el.textContent = C.waves[waveIdx % C.waves.length]; waveIdx++; el.classList.add('on'); }, 350);
}
P.on('down', (p) => { waveMessage(); drop(p.x, p.y, 4, 260); drops += 2; R.sound.tone(notes[drops % notes.length], 3, { gain: 0.05 }); R.sound.noise(0.6, 0.02, 600); });
function whisper(i) { if (i <= phaseShown || finished) return; phaseShown = i; waveMessage(); }
async function finale() {
  finished = true; R.$('#whisper').classList.remove('on');
  R.sound.pad([110, 146.83, 220, 277.18], 9, 0.045);
  await R.wait(1200);
  await R.reveal(R.$('#final p'), C.final, 'rise', { stagger: 90, duration: 1200 });
  const sg = R.$('#final .sig'); sg.textContent = C.signature; sg.animate([{ opacity: 0 }, { opacity: 0.85 }], { duration: 1800, fill: 'forwards' });
}
R.sound.toggle();
R.loop((dt, t) => {
  if (P.down && t - lastDrop > 0.05) { lastDrop = t; drop(P.x, P.y, 3, 90); }
  if (P.idle() > 6 && !finished && t - lastDrop > 1.1) { lastDrop = t; drop(S.w * (0.2 + 0.6 * rand()), S.h * (0.3 + 0.55 * rand()), 4, 220); drops++; waveMessage(); }
  if (finished && rand() < 0.04) drop(rand() * S.w, rand() * S.h, 2, 60);
  // ambient swell
  if (rand() < 0.3) drop(rand() * S.w, rand() * S.h, 1, 18);
  for (let k = 0; k < 2; k++) {
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      B[i] = ((A[i - 1] + A[i + 1] + A[i - W] + A[i + W]) * 0.5 - B[i]) * 0.985;
    }
    const tmp = A; A = B; B = tmp;
  }
  const d = img.data; let e = 0;
  const night = R.smooth(0, 1, moonUp);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    const gx = A[i - 1] - A[i + 1], gy = A[i - W] - A[i + W];
    const amp = Math.abs(gx) + Math.abs(gy);
    e += amp;
    reveal[i] = Math.min(1, reveal[i] + Math.max(0, amp - 4) * 0.0012 + (finished ? 0.006 : 0));
    const sx = Math.min(W - 1, Math.max(0, x + (gx * 0.12) | 0)), sy = Math.min(H - 1, Math.max(0, y + (gy * 0.12) | 0));
    const o = (sy * W + sx) * 4;
    // text pixels of the floor are blue-white; show them in proportion to how much the water has moved here
    const fr = floorPix[o], fg = floorPix[o + 1], fb = floorPix[o + 2];
    const isText = fb > 150 ? 1 : 0;
    const yy = sy / H, base = isText ? [5 - 3 * yy + 10 * night, 34 - 22 * yy + 14 * night, 58 - 35 * yy + 18 * night] : [fr, fg, fb];
    const k = isText ? reveal[i] : 0;
    const light = Math.max(0, gx * 0.6 + gy * 0.9) * 1.4;
    const p = i * 4;
    d[p] = Math.min(255, base[0] + (fr - base[0]) * k + light * 0.6);
    d[p + 1] = Math.min(255, base[1] + (fg - base[1]) * k + light * 0.85);
    d[p + 2] = Math.min(255, base[2] + (fb - base[2]) * k + light);
    d[p + 3] = 255;
  }
  energy = drops;
  if (energy >= 4) whisper(0); if (energy >= 10) whisper(1); if (energy >= 16) whisper(2);
  if (energy >= 22 && !finished) finale();
  moonUp = R.lerp(moonUp, R.clamp(energy / 22), dt * 0.8);
  octx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true; ctx.drawImage(off, 0, 0, S.w, S.h);
  // moonlight path rising with the progression
  const mx = S.w * 0.5, my = S.h * (0.12 - 0.3 * (1 - moonUp));
  const glow = ctx.createRadialGradient(mx, my, 0, mx, my, S.h * 0.5);
  glow.addColorStop(0, `rgba(200,235,255,${0.22 * moonUp})`); glow.addColorStop(1, 'rgba(200,235,255,0)');
  ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = glow; ctx.fillRect(0, 0, S.w, S.h); ctx.globalCompositeOperation = 'source-over';
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('breath', { title: R.SITE.title.ar, min: QA ? 300 : 2200 }).then(() => {
  const h = R.hint(C.hint);
  S.canvas.addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { drops = 21; }
});
