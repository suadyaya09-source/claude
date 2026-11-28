// Geometry: an eight-pointed star pattern (khatam) in scattered pieces.
// Every touch draws the nearby pieces home until the whole pattern is whole.
export const config = { context: '2d' };
export default function (api) {
  const { ctx, pal, rand, P, R } = api;
  let segs = [], placed = 0, ghostT = 0;
  const fold = rand.pick([8, 8, 12]);
  function build() {
    segs = [];
    const s = Math.max(90, Math.min(api.w, api.h) / 3.4);
    const cols = Math.ceil(api.w / s) + 2, rows = Math.ceil(api.h / s) + 2;
    for (let j = -1; j < rows; j++) for (let i = -1; i < cols; i++) {
      const cx = i * s + (j % 2 ? s / 2 : 0), cy = j * s * 0.92;
      const Ro = s * 0.46, Ri = s * 0.46 * (fold === 8 ? 0.414 / Math.cos(Math.PI / 8) * 1.0 : 0.55);
      const pts = [];
      for (let k = 0; k < fold * 2; k++) { const a = (k / (fold * 2)) * Math.PI * 2 + Math.PI / fold; const r = k % 2 ? Ri : Ro; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
      for (let k = 0; k < pts.length; k++) {
        const a = pts[k], b = pts[(k + 1) % pts.length];
        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        segs.push({ a, b, mx, my, off: [(rand() - 0.5) * s * 1.6, (rand() - 0.5) * s * 1.6], rot: (rand() - 0.5) * 3, k: 0, home: false, glow: 0 });
      }
    }
  }
  build(); api.stage.onResize(build);
  const notes = R.scale(196, [0, 3, 5, 7, 10], 3);
  let n = 0;
  function touch(x, y) {
    const r = Math.min(api.w, api.h) * 0.22;
    let any = false;
    for (const sg of segs) if (!sg.home && Math.hypot(sg.mx + sg.off[0] * (1 - sg.k) - x, sg.my + sg.off[1] * (1 - sg.k) - y) < r) { sg.home = true; any = true; }
    if (any) { n++; api.sound.bell(notes[n % notes.length], { gain: 0.045 }); }
  }
  P.on('down', (p) => touch(p.x, p.y));
  P.on('move', (p) => { if (p.down) touch(p.x, p.y); });
  return {
    frame(dt, t) {
      const w = api.w, h = api.h;
      if (P.ghost && t - ghostT > 0.9) { ghostT = t; touch(P.x, P.y); }
      if (api.revealed) for (const sg of segs) sg.home = true;
      ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, w, h);
      placed = 0;
      ctx.lineCap = 'round';
      for (const sg of segs) {
        if (sg.home) sg.k = Math.min(1, sg.k + dt * 1.4);
        if (sg.k >= 1) { placed++; sg.glow = Math.max(0, sg.glow - dt * 0.6); } else if (sg.home) sg.glow = 1;
        const e = R.ease.out(sg.k), ox = sg.off[0] * (1 - e), oy = sg.off[1] * (1 - e), rot = sg.rot * (1 - e);
        const ax = sg.a[0] - sg.mx, ay = sg.a[1] - sg.my, c = Math.cos(rot), s2 = Math.sin(rot);
        const x1 = sg.mx + ox + ax * c - ay * s2, y1 = sg.my + oy + ax * s2 + ay * c;
        const x2 = sg.mx + ox - ax * c + ay * s2, y2 = sg.my + oy - ax * s2 - ay * c;
        ctx.strokeStyle = sg.k >= 1 ? R.mixHex(pal.fg, pal.accent, 0.35 + 0.65 * sg.glow) : R.rgba(pal.fg, 0.25 + 0.5 * e);
        ctx.lineWidth = sg.k >= 1 ? 2.2 : 1.4;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      }
      const frac = placed / segs.length;
      api.progress((frac - 0.05) / 0.6);
      if (frac > 0.6) { const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.6); g.addColorStop(0, R.rgba(pal.accent, 0.12 * frac)); g.addColorStop(1, R.rgba(pal.accent, 0)); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); }
    },
  };
}
