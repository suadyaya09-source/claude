// 28 — اللحظة التي توقفتِ عندها: the exact frame of the film that led here,
// held still; touching it lets the black and white dissolve into a message.
import * as R from './core.js';

const C = R.SITE.content;
const S = R.makeCanvas(document.body);
const { ctx } = S;
const img = new Image();
let ready = false, parts = null, dissolve = 0, started = false, done = false;
img.onload = () => { ready = true; sample(); };
// without the still (it should always ship) the words still arrive
img.onerror = () => { ready = true; parts = []; started = false; release(); };
img.src = './frame.jpg';
let rect = { x: 0, y: 0, w: 1, h: 1 };
function layout() { // the frame sits like a photograph: full width on a phone, centred
  const ar = img.naturalWidth / img.naturalHeight || 16 / 9;
  const w = Math.min(S.w * 0.94, S.h * 0.62 * ar), h = w / ar;
  rect = { x: (S.w - w) / 2, y: S.h * 0.36 - h / 2, w, h };
}
function sample() {
  layout();
  // read the frame back in a coarse grid: every dark cell becomes a particle
  const cols = Math.round(Math.min(220, rect.w / 2.2)), rows = Math.round(cols * rect.h / rect.w);
  const c = document.createElement('canvas'); c.width = cols; c.height = rows;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, cols, rows);
  const d = x.getImageData(0, 0, cols, rows).data, out = [];
  const rand = R.rng(2828);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const v = d[(j * cols + i) * 4];
    if (v > 128) out.push({ x0: rect.x + (i + 0.5) / cols * rect.w, y0: rect.y + (j + 0.5) / rows * rect.h, a: rand() * 6.283, s: 0.4 + rand() * 1.6, dl: rand() * 0.6, sz: rect.w / cols });
  }
  parts = out;
}
S.onResize(() => { if (ready) sample(); });
async function release() {
  if (started || !ready) return;
  started = true;
  R.sound.noise(2.2, 0.03, 2400); R.sound.pad([220, 277.18, 329.63, 440], 9, 0.04);
  await R.wait(2300);
  R.$('#text').classList.add('on');
  await R.reveal(R.$('#message'), C.message, 'rise', { stagger: 70 });
  for (const line of C.more) { await R.wait(900); const p = R.el('p'); R.$('#more').append(p); await R.reveal(p, line, 'rise', { stagger: 55 }); }
  const s = R.el('p', { class: 'signoff' }); s.textContent = C.signature; R.$('#more').append(s);
  s.animate([{ opacity: 0 }, { opacity: 0.9 }], { duration: 1400, fill: 'forwards' });
  done = true;
}
S.canvas.addEventListener('pointerdown', release);
R.sound.toggle();
const P = R.pointer(S.canvas);
R.loop((dt, t) => {
  const w = S.w, h = S.h;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
  if (!ready) return;
  if (started) dissolve = Math.min(1, dissolve + dt / 5);
  if (!started) {
    // the still frame, breathing very slightly, with a thin white edge
    const s = 1 + Math.sin(t * 1.3) * 0.004;
    ctx.save(); ctx.translate(rect.x + rect.w / 2, rect.y + rect.h / 2); ctx.scale(s, s);
    ctx.drawImage(img, -rect.w / 2, -rect.h / 2, rect.w, rect.h);
    ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 1; ctx.strokeRect(-rect.w / 2 - 6, -rect.h / 2 - 6, rect.w + 12, rect.h + 12);
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,.45)'; ctx.font = `13px ${getComputedStyle(document.body).getPropertyValue('--font-ar-text')}`; ctx.textAlign = 'center';
    ctx.fillText(`${R.arNum(R.SITE.index)} / ${R.arNum(600)}`, w / 2, rect.y + rect.h + 34);
  } else if (parts) {
    // the frame comes apart from the edges inward, drifting up like ash of light
    ctx.fillStyle = '#fff';
    const e = dissolve;
    for (const p of parts) {
      const k = R.clamp((e - p.dl * 0.5) / 0.7);
      const kk = k * k;
      const x = p.x0 + Math.cos(p.a) * kk * 60 * p.s + Math.sin(t + p.a) * kk * 6;
      const y = p.y0 - kk * h * 0.35 * p.s + Math.sin(p.a) * kk * 30;
      ctx.globalAlpha = (1 - kk) * 0.95 + 0.05 * (1 - e);
      const z = p.sz * (1 - kk * 0.6);
      ctx.fillRect(x - z / 2, y - z / 2, z, z);
    }
    ctx.globalAlpha = 1;
  }
  if (!started && P.idle() > 6) release();
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('line', { title: R.SITE.title.ar, min: QA ? 300 : 2000 }).then(async () => {
  await R.reveal(R.$('#intro'), C.intro, 'rise', { stagger: 60 });
  const h = R.hint(C.hint);
  S.canvas.addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) setTimeout(release, 400);
});
