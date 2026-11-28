// Golden Bloom: Vogel's model of a sunflower head grows while held.
export const config = { context: '2d' };
export default function (api) {
  const { ctx, pal, rand, P, R } = api;
  const golden = 137.50776 + rand.range(-0.35, 0.35) * (rand() < 0.3 ? 1 : 0);
  const maxN = rand.int(900, 1500), shape = rand.pick(['dot', 'petal', 'ring']);
  // where the bloom grows: centred, rising from the lower edge, or leaning in from a corner
  const comp = rand.pick(['center', 'rise', 'corner']), side = rand() < 0.5 ? 0 : 1;
  let n = 0, rate = 0, spin = 0, lastTone = 0;
  const notes = R.scale(261.63, [0, 4, 7, 11, 14], 2);
  return {
    frame(dt, t) {
      const w = api.w, h = api.h, m = Math.min(w, h);
      const cx = comp === 'center' ? w / 2 : comp === 'rise' ? w / 2 : (side ? w * 0.92 : w * 0.08);
      const cy = comp === 'center' ? h / 2 : comp === 'rise' ? h * 1.02 : h * 0.12;
      const R0 = comp === 'center' ? m * 0.42 : comp === 'rise' ? Math.max(w * 0.62, m * 0.7) : m * 0.78;
      const target = P.down || P.ghost || api.revealed ? 260 : 6;
      rate += (target - rate) * Math.min(1, dt * 2.5);
      n = Math.min(maxN, n + rate * dt);
      spin += dt * 0.04;
      api.progress(n / maxN);
      ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, w, h);
      const c = R0 / Math.sqrt(maxN);
      const count = Math.floor(n);
      for (let i = count; i >= 1; i--) {
        const a = i * golden * Math.PI / 180 + spin, r = c * Math.sqrt(i);
        const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
        const grow = Math.min(1, (n - i) / 40);
        const s = (1.2 + Math.sqrt(i) * 0.12) * grow * c * 0.5;
        const k = i / maxN;
        ctx.fillStyle = k < 0.35 ? R.mixHex(pal.accent, pal.fg, k * 1.5) : R.rgba(i % 8 === 0 ? pal.accent : pal.fg, 0.55 + 0.4 * (1 - k));
        ctx.beginPath();
        if (shape === 'petal') ctx.ellipse(x, y, s * 1.5, s * 0.7, a, 0, Math.PI * 2);
        else if (shape === 'ring') { ctx.lineWidth = s * 0.4; ctx.strokeStyle = ctx.fillStyle; ctx.arc(x, y, s, 0, Math.PI * 2); ctx.stroke(); continue; }
        else ctx.arc(x, y, s, 0, Math.PI * 2);
        ctx.fill();
      }
      if (count > lastTone + maxN / 10) { lastTone = count; api.sound.bell(notes[(count / maxN * 10) | 0], { gain: 0.05 }); }
    },
  };
}
