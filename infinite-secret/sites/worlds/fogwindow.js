// Fogged Window: wipe the condensation; city lights wait behind the glass.
export const config = { context: '2d', dprMax: 1.5 };
export default function (api) {
  const { ctx, pal, rand, P, R } = api;
  const fog = document.createElement('canvas'), fx = fog.getContext('2d');
  const bokeh = Array.from({ length: 70 }, () => ({ x: rand(), y: rand(), r: rand.range(10, 60), c: rand() < 0.5 ? pal.accent : pal.fg, a: rand.range(0.15, 0.6), s: rand() }));
  const drops = [];
  let wiped = 0, total = 1, regrow = 0;
  function fit() {
    fog.width = Math.ceil(api.w); fog.height = Math.ceil(api.h);
    fx.fillStyle = R.rgba(R.mixHex(pal.soft, '#ffffff', 0.4), 0.88); fx.fillRect(0, 0, fog.width, fog.height);
    total = fog.width * fog.height; wiped = 0;
  }
  fit(); api.stage.onResize(fit);
  function wipe(x, y, r) {
    fx.save(); fx.globalCompositeOperation = 'destination-out';
    const g = fx.createRadialGradient(x, y, r * 0.3, x, y, r); g.addColorStop(0, 'rgba(0,0,0,0.9)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    fx.fillStyle = g; fx.beginPath(); fx.arc(x, y, r, 0, Math.PI * 2); fx.fill(); fx.restore();
    wiped += Math.PI * r * r * 0.35;
  }
  let lastSq = 0;
  return {
    frame(dt, t) {
      const w = api.w, h = api.h;
      ctx.fillStyle = R.mixHex(pal.bg, '#000000', 0.25); ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      for (const b of bokeh) {
        const x = b.x * w + Math.sin(t * 0.2 + b.s * 9) * 6, y = b.y * h;
        const g = ctx.createRadialGradient(x, y, 0, x, y, b.r);
        g.addColorStop(0, R.rgba(b.c, b.a * 0.6)); g.addColorStop(0.7, R.rgba(b.c, b.a * 0.25)); g.addColorStop(1, R.rgba(b.c, 0));
        ctx.fillStyle = g; ctx.fillRect(x - b.r, y - b.r, b.r * 2, b.r * 2);
      }
      ctx.globalCompositeOperation = 'source-over';
      if ((P.down || P.ghost || (P.active && P.moved > 0 && !('ontouchstart' in window))) && P.active) {
        const steps = Math.ceil(Math.hypot(P.vx, P.vy) / 8) || 1;
        for (let i = 0; i < steps; i++) wipe(P.x - P.vx * i / steps, P.y - P.vy * i / steps, P.ghost ? 46 : 38);
        if (t - lastSq > 0.35 && Math.hypot(P.vx, P.vy) > 4) { lastSq = t; api.sound.noise(0.25, 0.015, 2400); }
      }
      if (rand() < 0.08) drops.push({ x: rand() * w, y: -10, v: rand.range(40, 120), r: rand.range(2, 4) });
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i]; d.y += d.v * dt; d.x += Math.sin(d.y * 0.05) * 0.3;
        wipe(d.x, d.y, d.r * 2.2); wiped -= Math.PI * d.r * d.r * 1.6;
        ctx.fillStyle = R.rgba('#ffffff', 0.5); ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2); ctx.fill();
        if (d.y > h + 10) drops.splice(i, 1);
      }
      regrow += dt;
      if (regrow > 0.25 && !api.revealed) { regrow = 0; fx.fillStyle = R.rgba(R.mixHex(pal.soft, '#ffffff', 0.4), 0.018); fx.fillRect(0, 0, fog.width, fog.height); wiped *= 0.985; }
      ctx.drawImage(fog, 0, 0, w, h);
      api.progress(wiped / (total * 0.45));
      if (api.revealed) { fx.save(); fx.globalCompositeOperation = 'destination-out'; fx.fillStyle = 'rgba(0,0,0,0.03)'; fx.fillRect(0, 0, fog.width, fog.height); fx.restore(); }
    },
  };
}
