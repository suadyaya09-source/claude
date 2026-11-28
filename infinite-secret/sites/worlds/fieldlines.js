// Field Lines: place charges; lines of force weave between them and flow.
export const config = { context: '2d' };
export default function (api) {
  const { ctx, pal, rand, P, R } = api;
  const charges = [];
  let lines = [], dirty = true, placed = 0, ghostT = 0;
  const perCharge = rand.int(14, 22);
  function init() {
    charges.length = 0;
    charges.push({ x: api.w * 0.36, y: api.h * 0.5, q: 1 }, { x: api.w * 0.64, y: api.h * 0.5, q: -1 });
    dirty = true;
  }
  init(); api.stage.onResize(init);
  function field(x, y) {
    let ex = 0, ey = 0;
    for (const c of charges) { const dx = x - c.x, dy = y - c.y, r2 = dx * dx + dy * dy + 30, r3 = r2 * Math.sqrt(r2); ex += c.q * dx / r3; ey += c.q * dy / r3; }
    return [ex, ey];
  }
  function trace() {
    lines = [];
    for (const c of charges) {
      if (c.q < 0 && charges.some((o) => o.q > 0)) continue;
      for (let i = 0; i < perCharge; i++) {
        const a = (i / perCharge) * Math.PI * 2 + 0.1;
        let x = c.x + Math.cos(a) * 9, y = c.y + Math.sin(a) * 9;
        const pts = [[x, y]], dir = c.q > 0 ? 1 : -1;
        for (let s = 0; s < 520; s++) {
          const [ex, ey] = field(x, y), m = Math.hypot(ex, ey) || 1;
          const mx = x + dir * ex / m * 2.5, my = y + dir * ey / m * 2.5;
          const [fx, fy] = field(mx, my), fm = Math.hypot(fx, fy) || 1;
          x += dir * fx / fm * 5; y += dir * fy / fm * 5;
          pts.push([x, y]);
          if (x < -50 || y < -50 || x > api.w + 50 || y > api.h + 50) break;
          if (charges.some((o) => o !== c && Math.hypot(o.x - x, o.y - y) < 8)) break;
        }
        lines.push(pts);
      }
    }
    dirty = false;
  }
  const notes = R.scale(174.61, [0, 3, 7, 10], 3);
  function place(x, y) {
    charges.push({ x, y, q: placed % 2 ? 1 : -1 }); placed++; dirty = true;
    if (charges.length > 9) charges.splice(2, 1);
    api.sound.tone(notes[placed % notes.length], 2, { gain: 0.05 });
    api.progress(placed / 5);
  }
  P.on('down', (q) => place(q.x, q.y));
  return {
    frame(dt, t) {
      if (P.ghost && t - ghostT > 2.2) { ghostT = t; place(P.x, P.y); }
      charges.forEach((c, i) => { if (i > 1) { c.x += Math.sin(t * 0.3 + i) * 0.15; c.y += Math.cos(t * 0.27 + i) * 0.15; dirty = dirty || (Math.floor(t * 10) % 3 === 0); } });
      if (dirty) trace();
      ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, api.w, api.h);
      ctx.lineWidth = 1;
      lines.forEach((pts, li) => {
        ctx.strokeStyle = R.rgba(li % 5 === 0 ? pal.accent : pal.fg, 0.55);
        ctx.setLineDash([10, 7]); ctx.lineDashOffset = -t * 30;
        ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.stroke();
      });
      ctx.setLineDash([]);
      for (const c of charges) {
        ctx.fillStyle = c.q > 0 ? pal.accent : pal.fg;
        ctx.beginPath(); ctx.arc(c.x, c.y, 6 + Math.sin(t * 3) * 1, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = R.rgba(ctx.fillStyle.startsWith('#') ? ctx.fillStyle : pal.fg, 0.3);
        ctx.beginPath(); ctx.arc(c.x, c.y, 14 + (t * 20 % 20), 0, Math.PI * 2); ctx.stroke();
      }
    },
  };
}
