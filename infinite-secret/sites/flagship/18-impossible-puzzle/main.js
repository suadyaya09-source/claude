// 18 — The Impossible Puzzle: rotate mirrors to guide a beam of light.
import * as R from './core.js';

const C = R.SITE.content;
const S = R.makeCanvas(document.body);
const { ctx } = S;
const DIR = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
const turn = (m, d) => m === '/' ? ({ E: 'N', N: 'E', W: 'S', S: 'W' })[d] : ({ E: 'S', S: 'E', W: 'N', N: 'W' })[d];
let L = 0, grid = null, solved = false, finished = false, glow = 0, path = [];
function load(i) {
  const lv = C.levels[i];
  grid = { lv, cells: new Map() };
  for (const [x, y, want] of lv.mirrors) grid.cells.set(`${x},${y}`, { x, y, want, cur: want === '/' ? '\\' : '/', anim: 0 });
  for (const [x, y] of lv.decoys) grid.cells.set(`${x},${y}`, { x, y, want: null, cur: (x + y) % 2 ? '/' : '\\', anim: 0 });
  solved = false; glow = 0;
  R.$('#level').textContent = `${R.arNum(i + 1)} / ${R.arNum(C.levels.length)}`;
  trace();
}
function trace() {
  const { lv, cells } = grid;
  let [x, y, d] = lv.src; path = [[x, y]];
  for (let k = 0; k < 200; k++) {
    x += DIR[d][0]; y += DIR[d][1];
    if (x < 0 || y < 0 || x >= lv.cols || y >= lv.rows) { path.push([x, y]); return false; }
    path.push([x, y]);
    if (x === lv.target[0] && y === lv.target[1]) return true;
    const m = cells.get(`${x},${y}`); if (m) d = turn(m.cur, d);
  }
  return false;
}
function geo() {
  const { lv } = grid, cell = Math.min((S.w * 0.84) / lv.cols, (S.h * 0.66) / lv.rows);
  return { cell, ox: (S.w - cell * lv.cols) / 2, oy: (S.h - cell * lv.rows) / 2 - S.h * 0.03 };
}
function click(px, py) {
  if (solved || finished) return;
  const { cell, ox, oy } = geo();
  const x = Math.floor((px - ox) / cell), y = Math.floor((py - oy) / cell);
  const m = grid.cells.get(`${x},${y}`);
  if (!m) return;
  m.cur = m.cur === '/' ? '\\' : '/'; m.anim = 1;
  R.sound.tone(330 + (x + y) * 30, 0.6, { gain: 0.04, type: 'triangle' });
  if (trace()) win();
}
S.canvas.addEventListener('pointerdown', (e) => click(e.clientX, e.clientY));
async function win() {
  solved = true;
  R.sound.bell([523.25, 659.25, 783.99][L], { gain: 0.08 });
  const lineEl = R.$('#line');
  if (L < C.levels.length - 1) {
    lineEl.textContent = C.levels[L].line; lineEl.classList.add('on');
    await R.wait(3800); lineEl.classList.remove('on'); await R.wait(700);
    L++; load(L);
  } else {
    finished = true;
    R.sound.pad([261.63, 329.63, 392, 493.88], 9, 0.045);
    await R.wait(1500);
    R.$('#final').classList.add('on');
    await R.reveal(R.$('#final p'), C.final, 'rise', { stagger: 80, duration: 1100 });
    R.signoff(R.$('#final p'), C.signature);
  }
}
R.sound.toggle();
const P = R.pointer(S.canvas);
let ghostT = 0;
load(0);
R.loop((dt, t) => {
  const w = S.w, h = S.h;
  ctx.fillStyle = '#0b0d13'; ctx.fillRect(0, 0, w, h);
  if (!grid) return;
  const { lv } = grid, { cell, ox, oy } = geo();
  glow = R.lerp(glow, solved ? 1 : 0, dt * 2);
  // grid
  ctx.strokeStyle = 'rgba(242,239,232,.07)'; ctx.lineWidth = 1;
  for (let i = 0; i <= lv.cols; i++) { ctx.beginPath(); ctx.moveTo(ox + i * cell, oy); ctx.lineTo(ox + i * cell, oy + lv.rows * cell); ctx.stroke(); }
  for (let j = 0; j <= lv.rows; j++) { ctx.beginPath(); ctx.moveTo(ox, oy + j * cell); ctx.lineTo(ox + lv.cols * cell, oy + j * cell); ctx.stroke(); }
  const c = (x, y) => [ox + (x + 0.5) * cell, oy + (y + 0.5) * cell];
  // beam
  const pts = path.map(([x, y]) => c(x, y));
  const [sx, sy] = c(lv.src[0], lv.src[1]);
  ctx.globalCompositeOperation = 'lighter';
  for (const [wd, a] of [[10, 0.08], [4, 0.25], [1.6, 0.95]]) {
    ctx.strokeStyle = `rgba(255,207,90,${a * (0.8 + 0.2 * Math.sin(t * 8))})`; ctx.lineWidth = wd + glow * wd; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(sx, sy); pts.slice(1).forEach(([x, y]) => ctx.lineTo(x, y)); ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
  // source
  ctx.fillStyle = '#ffcf5a'; ctx.beginPath(); ctx.arc(sx, sy, cell * 0.12, 0, Math.PI * 2); ctx.fill();
  // target crystal
  const [tx, ty] = c(lv.target[0], lv.target[1]), cr = cell * 0.2 * (1 + glow * 0.3);
  ctx.save(); ctx.translate(tx, ty); ctx.rotate(t * 0.5);
  ctx.strokeStyle = solved ? '#ffcf5a' : 'rgba(242,239,232,.7)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; ctx.lineTo(Math.cos(a) * cr, Math.sin(a) * cr); } ctx.closePath(); ctx.stroke();
  if (solved) { const g = ctx.createRadialGradient(0, 0, 0, 0, 0, cell); g.addColorStop(0, 'rgba(255,207,90,.6)'); g.addColorStop(1, 'rgba(255,207,90,0)'); ctx.fillStyle = g; ctx.fillRect(-cell, -cell, cell * 2, cell * 2); }
  ctx.restore();
  // mirrors
  for (const m of grid.cells.values()) {
    m.anim *= 1 - Math.min(1, dt * 8);
    const [mx, my] = c(m.x, m.y), a = (m.cur === '/' ? -Math.PI / 4 : Math.PI / 4) + m.anim * Math.PI / 2;
    ctx.save(); ctx.translate(mx, my); ctx.rotate(a);
    ctx.fillStyle = 'rgba(242,239,232,.05)'; ctx.beginPath(); ctx.arc(0, 0, cell * 0.4, 0, Math.PI * 2); ctx.fill();
    const g = ctx.createLinearGradient(-cell * 0.36, 0, cell * 0.36, 0); g.addColorStop(0, 'rgba(200,220,255,.3)'); g.addColorStop(0.5, 'rgba(240,248,255,.95)'); g.addColorStop(1, 'rgba(200,220,255,.3)');
    ctx.strokeStyle = g; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-cell * 0.36, 0); ctx.lineTo(cell * 0.36, 0); ctx.stroke();
    ctx.restore();
  }
  // passive visitors: one wrong mirror corrects itself every few seconds
  if (P.idle() > 8 && !solved && t - ghostT > 2.6) { ghostT = t; const m = [...grid.cells.values()].find((x) => x.want && x.cur !== x.want); if (m) { const [mx, my] = c(m.x, m.y); click(mx, my); } }
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('line', { title: R.SITE.title.ar, min: QA ? 300 : 2000 }).then(() => {
  const h = R.hint(C.hint);
  S.canvas.addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { L = C.levels.length - 1; load(L); for (const m of grid.cells.values()) if (m.want) m.cur = m.want; const m = [...grid.cells.values()].find((x) => x.want); m.cur = m.cur === '/' ? '\\' : '/'; trace(); const { cell, ox, oy } = geo(); click(ox + (m.x + 0.5) * cell, oy + (m.y + 0.5) * cell); }
});
