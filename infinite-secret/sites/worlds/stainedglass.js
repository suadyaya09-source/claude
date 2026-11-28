// Stained Glass: a Voronoi window; each touched pane lights from within.
export const config = { context: '2d' };
export default function (api) {
  const { ctx, pal, rand, P, R } = api;
  let cells = [], litCount = 0, ghostT = 0;
  const tints = [pal.accent, R.mixHex(pal.accent, '#ffffff', 0.35), R.mixHex(pal.accent, pal.fg, 0.5), R.mixHex(pal.soft, pal.accent, 0.5), R.mixHex(pal.accent, '#000000', 0.25)];
  function clip(poly, a, b, c) { // keep a*x+b*y <= c
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const fp = a * p[0] + b * p[1] - c, fq = a * q[0] + b * q[1] - c;
      if (fp <= 0) out.push(p);
      if (fp * fq < 0) { const k = fp / (fp - fq); out.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]); }
    }
    return out;
  }
  function build() {
    const w = api.w, h = api.h, n = Math.round(Math.min(70, Math.max(26, w * h / 16000)));
    const sites = Array.from({ length: n }, () => [rand() * w, rand() * h]);
    cells = sites.map((s, i) => {
      let poly = [[0, 0], [w, 0], [w, h], [0, h]];
      for (let j = 0; j < n; j++) if (j !== i) {
        const o = sites[j], a = o[0] - s[0], b = o[1] - s[1], c = (o[0] * o[0] + o[1] * o[1] - s[0] * s[0] - s[1] * s[1]) / 2;
        poly = clip(poly, a, b, c);
      }
      return { s, poly, lit: 0, on: false, tint: tints[i % tints.length] };
    });
  }
  build(); api.stage.onResize(build);
  const notes = R.scale(293.66, [0, 3, 5, 7, 10], 2);
  function light(x, y) {
    let best = null, bd = 1e9;
    for (const c of cells) { const d = (c.s[0] - x) ** 2 + (c.s[1] - y) ** 2; if (d < bd) { bd = d; best = c; } }
    if (best && !best.on) { best.on = true; litCount++; api.sound.bell(notes[litCount % notes.length], { gain: 0.05 }); api.progress(litCount / Math.ceil(cells.length * 0.45)); }
  }
  P.on('down', (q) => light(q.x, q.y));
  P.on('move', (q) => { if (q.down) light(q.x, q.y); });
  return {
    frame(dt, t) {
      const w = api.w, h = api.h;
      if (P.ghost && t - ghostT > 0.9) { ghostT = t; light(P.x, P.y); }
      if (api.revealed) for (const c of cells) if (!c.on && rand() < 0.01) c.on = true;
      ctx.fillStyle = R.mixHex(pal.bg, '#000000', 0.3); ctx.fillRect(0, 0, w, h);
      for (const c of cells) {
        c.lit += ((c.on ? 1 : 0) - c.lit) * Math.min(1, dt * 2);
        if (c.poly.length < 3) continue;
        ctx.beginPath(); c.poly.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath();
        const g = ctx.createRadialGradient(c.s[0], c.s[1], 2, c.s[0], c.s[1], 160);
        const k = c.lit * (0.85 + 0.15 * Math.sin(t * 1.3 + c.s[0]));
        g.addColorStop(0, R.mixHex(pal.soft, c.tint, k)); g.addColorStop(1, R.mixHex(R.mixHex(pal.bg, '#000000', 0.2), c.tint, k * 0.6));
        ctx.fillStyle = g; ctx.fill();
        ctx.strokeStyle = R.mixHex(pal.bg, '#000000', 0.55); ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.stroke();
      }
      api.dim(0.3);
    },
  };
}
