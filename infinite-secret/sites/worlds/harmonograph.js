// Harmonograph: two damped pendulums steer a pen; the visitor nudges them.
export const config = { context: '2d' };
export default function (api) {
  const { ctx, pal, rand, P, R } = api;
  const ratios = rand.pick([[2, 3], [3, 4], [1, 2], [3, 5], [4, 5], [2, 5]]);
  const det = rand.range(0.002, 0.012);
  let f = [ratios[0], ratios[1] + det, ratios[1], ratios[0] - det];
  let p = [0, rand() * 6, rand() * 6, 0], d = [0.004, 0.006, 0.005, 0.003];
  let time = 0, ink = 0, lx = null, ly = null;
  const trail = document.createElement('canvas'), tx = trail.getContext('2d');
  const fit = () => { trail.width = Math.ceil(api.w * api.dpr); trail.height = Math.ceil(api.h * api.dpr); tx.setTransform(api.dpr, 0, 0, api.dpr, 0, 0); lx = null; };
  fit(); api.stage.onResize(fit);
  function nudge(px, py) {
    p[1] += (px / api.w - 0.5) * 0.6; p[2] += (py / api.h - 0.5) * 0.6; time = Math.max(0, time - 40);
    api.sound.tone(146.83 * f[1], 2.5, { gain: 0.04 }); api.sound.tone(146.83 * f[0], 2.5, { gain: 0.03, pan: 0.3 });
  }
  P.on('down', (q) => nudge(q.x, q.y));
  let ghostT = 0;
  return {
    frame(dt, t) {
      const w = api.w, h = api.h, s = Math.min(w, h) * 0.22;
      if (P.ghost && t - ghostT > 6) { ghostT = t; nudge(P.x, P.y); }
      if (P.down && P.active) { p[0] += P.vx * 0.0008; p[3] += P.vy * 0.0008; }
      tx.lineWidth = 0.7; tx.lineCap = 'round';
      for (let i = 0; i < 260; i++) {
        time += 0.035;
        const x = w / 2 + s * (Math.sin(f[0] * time + p[0]) * Math.exp(-d[0] * time) + Math.sin(f[1] * time + p[1]) * Math.exp(-d[1] * time));
        const y = h / 2 + s * (Math.sin(f[2] * time + p[2]) * Math.exp(-d[2] * time) + Math.sin(f[3] * time + p[3]) * Math.exp(-d[3] * time));
        if (lx != null) {
          tx.strokeStyle = R.rgba((time | 0) % 7 === 0 ? pal.accent : pal.fg, 0.35);
          tx.beginPath(); tx.moveTo(lx, ly); tx.lineTo(x, y); tx.stroke(); ink += Math.hypot(x - lx, y - ly);
        }
        lx = x; ly = y;
      }
      if (time > 900) { time = 0; lx = null; tx.fillStyle = R.rgba(pal.bg, 0.6); tx.fillRect(0, 0, w, h); }
      api.progress(ink / (Math.min(w, h) * 160));
      ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(trail, 0, 0, w, h);
      ctx.fillStyle = pal.accent; ctx.beginPath(); ctx.arc(lx || 0, ly || 0, 3, 0, Math.PI * 2); ctx.fill();
    },
  };
}
