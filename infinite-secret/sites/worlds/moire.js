// Interference: two families of rings; where they cross, moire figures bloom.
export const config = { context: '2d' };
export default function (api) {
  const { ctx, pal, rand, P, R } = api;
  const gap = rand.range(9, 15), sets = rand.pick([2, 2, 3]);
  const lineMode = rand() < 0.4;
  let travel = 0, ox = 0, oy = 0;
  return {
    frame(dt, t) {
      const w = api.w, h = api.h, cx = w / 2, cy = h / 2, R0 = Math.hypot(w, h) * 0.6;
      ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, w, h);
      if (P.active) { travel += Math.hypot(P.vx, P.vy); api.progress(travel / (Math.min(w, h) * 6)); }
      const tx = api.revealed ? cx + Math.cos(t * 0.3) * 30 : P.x, ty = api.revealed ? cy + Math.sin(t * 0.3) * 30 : P.y;
      ox += (tx - ox) * Math.min(1, dt * 3); oy += (ty - oy) * Math.min(1, dt * 3);
      const centers = [[cx, cy], [ox, oy], [cx + (cx - ox) * 0.5, cy + (cy - oy) * 0.5]].slice(0, sets);
      ctx.lineWidth = gap * 0.42;
      centers.forEach(([x, y], s) => {
        ctx.strokeStyle = R.rgba(s === 1 ? pal.accent : pal.fg, s === 1 ? 0.75 : 0.85);
        if (lineMode && s === 0) {
          ctx.save(); ctx.translate(x, y); ctx.rotate(t * 0.02);
          for (let i = -R0; i < R0; i += gap) { ctx.beginPath(); ctx.moveTo(i, -R0); ctx.lineTo(i, R0); ctx.stroke(); }
          ctx.restore();
          return;
        }
        for (let r = gap * 0.5; r < R0; r += gap) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); }
      });
    },
  };
}
