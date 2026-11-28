// Aurora: curtains of light that lean toward the visitor's hand.
export const config = { context: '2d', dprMax: 1.5 };
export default function (api) {
  const { ctx, pal, rand, noise, P, R } = api;
  const curtains = rand.int(3, 4), base = rand.range(0.18, 0.34);
  const stars = Array.from({ length: 220 }, () => [rand(), rand(), rand()]);
  let travel = 0, lean = 0;
  const cols = [pal.accent, R.mixHex(pal.accent, pal.fg, 0.5), pal.fg];
  return {
    frame(dt, t) {
      const w = api.w, h = api.h;
      ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, w, h);
      for (const [x, y, s] of stars) { ctx.fillStyle = R.rgba(pal.fg, 0.15 + 0.35 * s * (0.6 + 0.4 * Math.sin(t * 2 * s + x * 50))); ctx.fillRect(x * w, y * h * 0.8, 1.1, 1.1); }
      if (P.active) travel += Math.hypot(P.vx, P.vy);
      api.progress(travel / (w * 5));
      lean += ((P.x / w - 0.5) - lean) * Math.min(1, dt * 1.5);
      ctx.globalCompositeOperation = pal.dark ? 'lighter' : 'multiply';
      const step = 3;
      for (let c = 0; c < curtains; c++) {
        const off = c * 13.7, color = cols[c % cols.length], amp = api.revealed ? 1.25 : 1;
        for (let x = 0; x < w; x += step) {
          const u = x / w;
          const top = h * (base + 0.08 * c + 0.12 * noise(u * 2 + off, t * 0.07, c));
          const len = h * (0.22 + 0.18 * noise(u * 3.1 + off, t * 0.11 + 5, c)) * amp;
          const sway = lean * 80 * (1 - u * 0.4) + 30 * noise(u * 1.4, t * 0.13, off);
          const bright = Math.max(0, noise(u * 6 + off, t * 0.25, c * 3)) * (0.5 + 0.5 * Math.exp(-Math.pow((x - P.x) / (w * 0.25), 2)));
          if (bright < 0.02) continue;
          const g = ctx.createLinearGradient(0, top, 0, top + len);
          g.addColorStop(0, R.rgba(color, 0)); g.addColorStop(0.15, R.rgba(color, 0.55 * bright)); g.addColorStop(1, R.rgba(color, 0));
          ctx.strokeStyle = g; ctx.lineWidth = step + 0.6;
          ctx.beginPath(); ctx.moveTo(x + sway, top); ctx.lineTo(x + sway * 0.6, top + len); ctx.stroke();
        }
      }
      ctx.globalCompositeOperation = 'source-over';
      const hz = ctx.createLinearGradient(0, h * 0.82, 0, h);
      hz.addColorStop(0, R.rgba(pal.bg, 0)); hz.addColorStop(1, R.rgba(R.mixHex(pal.bg, '#000000', 0.4), 1));
      ctx.fillStyle = hz; ctx.fillRect(0, h * 0.82, w, h * 0.18);
    },
  };
}
