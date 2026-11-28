// Fireflies: wander freely; hold still and they gather into her name.
export const config = { context: '2d' };
export default function (api) {
  const { ctx, pal, rand, noise, P, R } = api;
  const N = 420;
  const fl = Array.from({ length: N }, () => ({ x: rand() * api.w, y: rand() * api.h, vx: 0, vy: 0, ph: rand() * 6, tx: 0, ty: 0 }));
  let gather = 0, held = 0, targets = [];
  function makeTargets() {
    const ar = api.lang() === 'ar';
    const fam = getComputedStyle(document.body).getPropertyValue(ar ? '--font-ar' : '--font-display') || 'serif';
    const pts = R.textPoints(R.nameOf(), { font: `400 260px ${fam}`, step: 5, width: 1400, height: 420, dir: ar ? 'rtl' : 'ltr' });
    targets = [];
    for (let i = 0; i < N; i++) targets.push(pts[Math.floor((i / N) * pts.length)] || [0, 0]);
  }
  makeTargets(); R.onLang(makeTargets);
  let still = 0;
  return {
    frame(dt, t) {
      const w = api.w, h = api.h, sc = Math.min(w * 0.85, h * 1.6);
      const quiet = P.active && Math.hypot(P.vx, P.vy) < 1.2;
      still = quiet || P.down ? still + dt : 0;
      const want = api.revealed || still > 0.6 || (P.ghost && Math.sin(t * 0.35) > 0) ? 1 : 0;
      gather += (want - gather) * Math.min(1, dt * (want ? 0.9 : 1.6));
      if (gather > 0.85) held += dt;
      api.progress(held / 4);
      ctx.fillStyle = R.rgba(pal.bg, 0.3); ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < N; i++) {
        const f = fl[i];
        const n = noise(f.x * 0.004, f.y * 0.004, t * 0.1 + i * 0.001) * Math.PI * 2;
        f.vx += Math.cos(n) * 18 * dt; f.vy += Math.sin(n) * 18 * dt;
        const tx = w / 2 + targets[i][0] * sc, ty = h / 2 + targets[i][1] * sc;
        f.vx += (tx - f.x) * gather * 2.4 * dt; f.vy += (ty - f.y) * gather * 2.4 * dt;
        f.vx *= 1 - dt * (1.2 + gather * 2); f.vy *= 1 - dt * (1.2 + gather * 2);
        f.x += f.vx * dt * 2; f.y += f.vy * dt * 2;
        if (f.x < -20) f.x = w + 20; if (f.x > w + 20) f.x = -20; if (f.y < -20) f.y = h + 20; if (f.y > h + 20) f.y = -20;
        const b = 0.45 + 0.55 * Math.max(0, Math.sin(t * 2.2 + f.ph));
        const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, 7);
        g.addColorStop(0, R.rgba(pal.accent, 0.8 * b)); g.addColorStop(1, R.rgba(pal.accent, 0));
        ctx.fillStyle = g; ctx.fillRect(f.x - 7, f.y - 7, 14, 14);
      }
      ctx.globalCompositeOperation = 'source-over';
      if (api.revealed) api.dim(0.2);
    },
  };
}
