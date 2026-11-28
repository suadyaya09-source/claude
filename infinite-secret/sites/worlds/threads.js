// Woven Threads: string art on a ring of nails; the times-table weaves itself
// where the visitor draws across the circle.
export const config = { context: '2d' };
export default function (api) {
  const { ctx, pal, rand, P, R } = api;
  const nails = rand.pick([180, 200, 240, 300]);
  let k = rand.range(2, 7.5), woven = 0, budget = 0;
  const drift = rand.range(0.004, 0.012) * rand.sign();
  const target = nails * 1.0;
  let lastNote = 0;
  return {
    frame(dt, t) {
      const w = api.w, h = api.h, cx = w / 2, cy = h / 2, r = Math.min(w, h) * 0.38;
      ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, w, h);
      const d = Math.hypot(P.x - cx, P.y - cy);
      if (P.active && d < r * 1.1) budget += Math.hypot(P.vx, P.vy) * 0.35;
      if (api.revealed) budget += dt * 40;
      woven = Math.min(target, woven + Math.min(budget, 260 * dt)); budget = Math.max(0, budget - 260 * dt);
      api.progress(woven / target * 1.05);
      k += drift * dt * (api.revealed ? 3 : 1);
      ctx.lineWidth = 0.6;
      const n = Math.floor(woven);
      for (let i = 0; i < n; i++) {
        const a1 = (i / nails) * Math.PI * 2 - Math.PI / 2, a2 = ((i * k) / nails) * Math.PI * 2 - Math.PI / 2;
        ctx.strokeStyle = R.rgba(i % 3 === 0 ? pal.accent : pal.fg, 0.32 + 0.4 * (i / nails));
        ctx.beginPath(); ctx.moveTo(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r); ctx.lineTo(cx + Math.cos(a2) * r, cy + Math.sin(a2) * r); ctx.stroke();
      }
      ctx.fillStyle = R.rgba(pal.fg, 0.7);
      for (let i = 0; i < nails; i += 1) {
        const a = (i / nails) * Math.PI * 2 - Math.PI / 2;
        ctx.fillRect(cx + Math.cos(a) * (r + 6) - 0.8, cy + Math.sin(a) * (r + 6) - 0.8, 1.6, 1.6);
      }
      if (n > lastNote + nails / 12) { lastNote = n; api.sound.tone(220 * Math.pow(2, ((n / nails * 12) | 0) % 12 / 12), 2, { gain: 0.035 }); }
    },
  };
}
