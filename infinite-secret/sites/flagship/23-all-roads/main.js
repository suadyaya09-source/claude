// 23 — كل الطرق تؤدي إليكِ: a maze with no wrong turns
import * as R from './core.js';

const C = R.SITE.content;
const S = R.makeCanvas(document.body);
const { ctx } = S;
const rand = R.rng(2323);
let cols = 0, rows = 0, cell = 0, ox = 0, oy = 0, walls = [], visited, marks = [], pos = [0, 0], path = [], trail = [], center = [0, 0], shown = 0, finished = false;
function build() {
  const portrait = S.h > S.w;
  cols = portrait ? 9 : 15; rows = portrait ? 13 : 9;
  cell = Math.floor(Math.min((S.w * 0.92) / cols, (S.h * 0.7) / rows));
  ox = (S.w - cell * cols) / 2; oy = (S.h - cell * rows) / 2 + S.h * 0.06;
  // recursive backtracker: walls[y][x] = [top, right, bottom, left]
  walls = Array.from({ length: rows }, () => Array.from({ length: cols }, () => [1, 1, 1, 1]));
  const seen = Array.from({ length: rows }, () => Array(cols).fill(false));
  const stack = [[0, 0]]; seen[0][0] = true;
  const D = [[0, -1, 0, 2], [1, 0, 1, 3], [0, 1, 2, 0], [-1, 0, 3, 1]];
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const opts = D.filter(([dx, dy]) => { const nx = x + dx, ny = y + dy; return nx >= 0 && ny >= 0 && nx < cols && ny < rows && !seen[ny][nx]; });
    if (!opts.length) { stack.pop(); continue; }
    const [dx, dy, w1, w2] = opts[Math.floor(rand() * opts.length)];
    walls[y][x][w1] = 0; walls[y + dy][x + dx][w2] = 0; seen[y + dy][x + dx] = true; stack.push([x + dx, y + dy]);
  }
  // open a few extra passages: many roads, all good
  for (let k = 0; k < cols * rows * 0.12; k++) { const x = 1 + Math.floor(rand() * (cols - 2)), y = 1 + Math.floor(rand() * (rows - 2)), d = Math.floor(rand() * 4); const [dx, dy, w1, w2] = D[d]; walls[y][x][w1] = 0; walls[y + dy][x + dx][w2] = 0; }
  center = [Math.floor(cols / 2), Math.floor(rows / 2)];
  // messages wait in dead ends and crossings spread across the maze
  const cand = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { const open = 4 - walls[y][x].reduce((a, b) => a + b, 0); if ((open === 1 || open >= 3) && !(x === center[0] && y === center[1]) && (x + y) > 1) cand.push([x, y]); }
  marks = [];
  while (marks.length < C.paths.length && cand.length) { const i = Math.floor(rand() * cand.length); const c = cand.splice(i, 1)[0]; if (marks.every((m) => Math.abs(m.x - c[0]) + Math.abs(m.y - c[1]) > 2)) marks.push({ x: c[0], y: c[1], seen: false }); }
  visited = Array.from({ length: rows }, () => Array(cols).fill(0));
  pos = [0, 0]; visited[0][0] = 1; trail = [[0, 0]]; path = [];
}
build(); S.onResize(build);
function route(tx, ty) { // BFS through open walls
  const D = [[0, -1, 0], [1, 0, 1], [0, 1, 2], [-1, 0, 3]];
  const prev = new Map(), q = [pos], key = (a) => a[0] + ',' + a[1];
  prev.set(key(pos), null);
  while (q.length) {
    const c = q.shift();
    if (c[0] === tx && c[1] === ty) break;
    for (const [dx, dy, w] of D) { if (walls[c[1]][c[0]][w]) continue; const n = [c[0] + dx, c[1] + dy]; if (!prev.has(key(n))) { prev.set(key(n), c); q.push(n); } }
  }
  const out = []; let c = [tx, ty];
  while (c && prev.has(key(c))) { out.unshift(c); c = prev.get(key(c)); }
  return out.slice(1);
}
const notes = R.scale(196, [0, 2, 4, 7, 9], 3);
S.canvas.addEventListener('pointerdown', (e) => {
  const x = Math.floor((e.clientX - ox) / cell), y = Math.floor((e.clientY - oy) / cell);
  if (x < 0 || y < 0 || x >= cols || y >= rows || finished) return;
  path = route(x, y);
});
function say(text) { const m = R.$('#msg'); m.classList.remove('on'); setTimeout(() => { m.textContent = text; m.classList.add('on'); }, 300); }
async function finale() {
  finished = true; R.$('#msg').classList.remove('on'); R.$('#final').classList.add('on');
  R.sound.pad([196, 246.94, 293.66, 392], 8, 0.045);
  await R.reveal(R.$('#final p'), C.center, 'rise', { stagger: 60 });
  R.signoff(R.$('#final p'), C.signature);
}
R.sound.toggle();
const P = R.pointer(S.canvas);
let moveT = 0, ghostT = 0, glow = 0;
R.loop((dt, t) => {
  if (P.idle() > 7 && !finished && !path.length && t - ghostT > 1.5) {
    ghostT = t;
    const next = marks.find((m) => !m.seen);
    path = next ? route(next.x, next.y) : route(center[0], center[1]);
  }
  if (path.length && t - moveT > 0.11) {
    moveT = t; pos = path.shift(); visited[pos[1]][pos[0]] = 1; trail.push(pos); if (trail.length > 40) trail.shift();
    R.sound.tone(notes[(pos[0] + pos[1]) % notes.length], 0.4, { gain: 0.015, wet: false });
    const m = marks.find((mm) => mm.x === pos[0] && mm.y === pos[1] && !mm.seen);
    if (m) { m.seen = true; say(C.paths[shown % C.paths.length]); shown++; R.sound.bell(notes[shown % notes.length], { gain: 0.05 }); }
    if (pos[0] === center[0] && pos[1] === center[1] && shown >= Math.min(5, marks.length) && !finished) finale();
  }
  glow = R.lerp(glow, finished ? 1 : 0, dt);
  const w = S.w, h = S.h;
  ctx.fillStyle = '#0d1512'; ctx.fillRect(0, 0, w, h);
  // lit cells
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (visited[y][x] || glow > 0.01) { ctx.fillStyle = `rgba(232,196,106,${0.05 + glow * 0.12})`; ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell); }
  ctx.globalAlpha = 1 - glow * 0.72;
  ctx.strokeStyle = `rgba(238,242,232,${0.32 + glow * 0.3})`; ctx.lineWidth = Math.max(1.5, cell * 0.07); ctx.lineCap = 'round';
  ctx.beginPath();
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const X = ox + x * cell, Y = oy + y * cell, wl = walls[y][x];
    if (wl[0]) { ctx.moveTo(X, Y); ctx.lineTo(X + cell, Y); }
    if (wl[3]) { ctx.moveTo(X, Y); ctx.lineTo(X, Y + cell); }
    if (y === rows - 1 && wl[2]) { ctx.moveTo(X, Y + cell); ctx.lineTo(X + cell, Y + cell); }
    if (x === cols - 1 && wl[1]) { ctx.moveTo(X + cell, Y); ctx.lineTo(X + cell, Y + cell); }
  }
  ctx.stroke();
  for (const m of marks) { const X = ox + (m.x + 0.5) * cell, Y = oy + (m.y + 0.5) * cell; ctx.fillStyle = m.seen ? 'rgba(232,196,106,.35)' : `rgba(232,196,106,${0.55 + 0.35 * Math.sin(t * 3 + m.x)})`; ctx.beginPath(); ctx.arc(X, Y, cell * (m.seen ? 0.12 : 0.18), 0, 7); ctx.fill(); }
  // the heart of the maze
  const cx = ox + (center[0] + 0.5) * cell, cy = oy + (center[1] + 0.5) * cell;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, cell * (1.4 + glow * 4)); g.addColorStop(0, `rgba(255,220,140,${0.45 + glow * 0.4})`); g.addColorStop(1, 'rgba(255,220,140,0)');
  ctx.fillStyle = g; ctx.fillRect(cx - cell * 6, cy - cell * 6, cell * 12, cell * 12);
  ctx.fillStyle = '#e8c46a'; ctx.font = `${cell * 0.42}px ${getComputedStyle(document.body).getPropertyValue('--font-ar')}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(R.nameOf(), cx, cy);
  ctx.globalAlpha = 1;
  // the traveller: a small light with a fading trail
  trail.forEach((p, i) => { ctx.fillStyle = `rgba(255,236,190,${(i / trail.length) * 0.35})`; ctx.beginPath(); ctx.arc(ox + (p[0] + 0.5) * cell, oy + (p[1] + 0.5) * cell, cell * 0.12, 0, 7); ctx.fill(); });
  const lx = ox + (pos[0] + 0.5) * cell, ly = oy + (pos[1] + 0.5) * cell;
  const lg = ctx.createRadialGradient(lx, ly, 0, lx, ly, cell * 0.9); lg.addColorStop(0, 'rgba(255,245,220,1)'); lg.addColorStop(0.25, 'rgba(255,220,150,.7)'); lg.addColorStop(1, 'rgba(255,220,150,0)');
  ctx.fillStyle = lg; ctx.fillRect(lx - cell, ly - cell, cell * 2, cell * 2);
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('line', { title: R.SITE.title.ar, min: QA ? 300 : 2000 }).then(() => {
  const h = R.hint(C.hint);
  S.canvas.addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { marks.forEach((m) => { m.seen = true; }); shown = marks.length; path = route(center[0], center[1]); }
});
