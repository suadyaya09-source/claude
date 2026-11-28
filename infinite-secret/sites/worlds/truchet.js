// Unbroken Path: quarter-arc tiles. Turning one sends a ripple of order to its
// neighbours until the arcs join into one continuous design.
export const config = { context: '2d' };
export default function (api) {
  const { ctx, pal, rand, P, R } = api;
  let cols = 0, rows = 0, size = 64, tiles = [], goal = [], ghostT = 0;
  const motif = rand.int(0, 3);
  function goalOf(c, r) {
    if (motif === 0) return (c + r) & 1;
    if (motif === 1) return ((c >> 1) + (r >> 1)) & 1 ^ (c & 1);
    if (motif === 2) return (c * r) % 3 === 0 ? 1 : 0;
    return (Math.floor(Math.hypot(c - cols / 2, r - rows / 2)) & 1);
  }
  function setup() {
    size = Math.max(46, Math.min(84, Math.round(Math.min(api.w, api.h) / 8)));
    cols = Math.ceil(api.w / size) + 1; rows = Math.ceil(api.h / size) + 1;
    tiles = []; goal = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const g = goalOf(c, r); goal.push(g); tiles.push({ s: rand() < 0.5 ? g : 1 - g, a: 0, glow: 0 }); }
  }
  setup(); api.stage.onResize(setup);
  const notes = R.scale(220, [0, 2, 4, 7, 9], 3);
  function turn(c, r, spread) {
    if (c < 0 || r < 0 || c >= cols || r >= rows) return;
    const k = r * cols + c, T = tiles[k];
    if (T.s === goal[k]) return;
    T.s = goal[k]; T.a = Math.PI / 2; T.glow = 1;
    if (spread > 0) setTimeout(() => { [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => { if (rand() < 0.62) turn(c + dx, r + dy, spread - 1); }); }, 110);
  }
  function tap(x, y) {
    const c = Math.floor(x / size), r = Math.floor(y / size);
    turn(c, r, 3);
    api.sound.tone(notes[(((c + r * 3) % notes.length) + notes.length) % notes.length], 1.2, { gain: 0.05, type: 'triangle' });
  }
  P.on('down', (q) => tap(q.x, q.y));
  return {
    frame(dt, t) {
      if (P.ghost && t - ghostT > 0.8) { ghostT = t; tap(P.x, P.y); }
      if (api.revealed && rand() < 0.3) turn((rand() * cols) | 0, (rand() * rows) | 0, 1);
      ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, api.w, api.h);
      let ok = 0;
      ctx.lineCap = 'round';
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const k = r * cols + c, T = tiles[k];
        if (T.s === goal[k]) ok++;
        T.a *= 1 - Math.min(1, dt * 9); T.glow *= 1 - Math.min(1, dt * 1.2);
        const x = c * size + size / 2, y = r * size + size / 2, good = T.s === goal[k];
        ctx.save(); ctx.translate(x, y); ctx.rotate((T.s ? Math.PI / 2 : 0) - T.a);
        ctx.strokeStyle = good ? R.mixHex(pal.fg, pal.accent, T.glow) : R.rgba(pal.fg, 0.28);
        ctx.lineWidth = size * (good ? 0.16 : 0.1);
        const h = size / 2;
        ctx.beginPath(); ctx.arc(-h, -h, h, 0, Math.PI / 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(h, h, h, Math.PI, Math.PI * 1.5); ctx.stroke();
        ctx.restore();
      }
      api.progress((ok / tiles.length - 0.5) / 0.38);
    },
  };
}
