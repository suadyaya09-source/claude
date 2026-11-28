// Candles: a dark room and a row of unlit candles. Each touch lights one; the
// light spreads and the room warms. Flames lean away from a moving finger.
export const config = { context: '2d' };
export default function (api) {
  const { ctx, pal, rand, P, R } = api;
  const n = rand.int(5, 9);
  // how the candles stand: a row, an arc, a cluster to one side, or two tiers
  const arr = rand.pick(['row', 'arc', 'cluster', 'tiers']), side = rand() < 0.5 ? -1 : 1;
  let candles = [], lit = 0, ghostT = 0, wind = 0;
  function build() {
    candles = [];
    const w = api.w, h = api.h, span = Math.min(w * 0.86, 760);
    for (let i = 0; i < n; i++) {
      const u = n === 1 ? 0.5 : i / (n - 1);
      let x = w / 2 - span / 2 + u * span + (rand() - 0.5) * 18, base = h * (0.78 + 0.08 * Math.sin(u * Math.PI)), hgt = h * rand.range(0.1, 0.22);
      if (arr === 'arc') { const a = Math.PI * (0.15 + 0.7 * u); x = w / 2 - Math.cos(a) * span * 0.5; base = h * 0.6 + Math.sin(a) * h * 0.22; hgt = h * rand.range(0.07, 0.13); }
      else if (arr === 'cluster') { x = w / 2 + side * (w * 0.22 + (rand() - 0.5) * w * 0.36); base = h * rand.range(0.74, 0.9); hgt = h * rand.range(0.06, 0.26); }
      else if (arr === 'tiers') { const back = i % 2 === 0; x = w / 2 - span * 0.42 + u * span * 0.84; base = h * (back ? 0.72 : 0.86); hgt = h * (back ? rand.range(0.14, 0.24) : rand.range(0.06, 0.12)); }
      candles.push({ x, base, hgt, wd: rand.range(16, 26), on: 0, lit: false, ph: rand() * 6 });
    }
  }
  build(); api.stage.onResize(build);
  candles.sort((a, b) => a.base - b.base);
  const notes = R.scale(220, [0, 2, 4, 7, 9], 2);
  function light(x) {
    let best = null, bd = 1e9;
    for (const c of candles) if (!c.lit) { const d = Math.abs(c.x - x); if (d < bd) { bd = d; best = c; } }
    if (!best) return;
    best.lit = true; lit++;
    api.sound.noise(0.18, 0.03, 3200); api.sound.bell(notes[lit % notes.length], { gain: 0.05 });
    api.progress(lit / n);
  }
  P.on('down', (p) => light(p.x));
  return {
    frame(dt, t) {
      const w = api.w, h = api.h;
      if (P.ghost && t - ghostT > 1.6) { ghostT = t; light(P.x); }
      if (api.revealed) for (const c of candles) if (!c.lit) { c.lit = true; break; }
      wind = R.lerp(wind, R.clamp(P.vx * 0.05, -1, 1), dt * 3);
      const warm = candles.reduce((s, c) => s + c.on, 0) / n;
      const dark = pal.dark ? pal.bg : R.mixHex(pal.bg, '#120c08', 0.86);
      ctx.fillStyle = R.mixHex(dark, R.mixHex(pal.bg, '#3a2414', 0.5), warm * 0.55); ctx.fillRect(0, 0, w, h);
      // table
      ctx.fillStyle = R.rgba('#000000', 0.25); ctx.fillRect(0, h * 0.86, w, h * 0.14);
      ctx.globalCompositeOperation = 'lighter';
      for (const c of candles) {
        c.on = R.lerp(c.on, c.lit ? 1 : 0, dt * 2.2);
        if (c.on < 0.01) continue;
        const fy = c.base - c.hgt - 14, fl = 1 + Math.sin(t * 13 + c.ph) * 0.05 + Math.sin(t * 7.1 + c.ph) * 0.06;
        const g = ctx.createRadialGradient(c.x, fy, 0, c.x, fy, 220 * c.on * fl);
        g.addColorStop(0, `rgba(255,190,110,${0.32 * c.on})`); g.addColorStop(1, 'rgba(255,190,110,0)');
        ctx.fillStyle = g; ctx.fillRect(c.x - 230, fy - 230, 460, 460);
      }
      ctx.globalCompositeOperation = 'source-over';
      for (const c of candles) {
        const top = c.base - c.hgt;
        const body = ctx.createLinearGradient(c.x - c.wd / 2, 0, c.x + c.wd / 2, 0);
        const wax = R.mixHex('#efe4cf', pal.soft, 0.2);
        body.addColorStop(0, R.mixHex(wax, '#000000', 0.25 - c.on * 0.15)); body.addColorStop(0.5, R.mixHex(wax, '#fff3d6', c.on * 0.4)); body.addColorStop(1, R.mixHex(wax, '#000000', 0.35 - c.on * 0.15));
        ctx.fillStyle = body; ctx.fillRect(c.x - c.wd / 2, top, c.wd, c.hgt);
        ctx.fillStyle = R.mixHex(wax, '#ffffff', 0.2); ctx.beginPath(); ctx.ellipse(c.x, top, c.wd / 2, 4, 0, 0, 7); ctx.fill();
        ctx.strokeStyle = '#2a2018'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(c.x, top); ctx.lineTo(c.x, top - 9); ctx.stroke();
        if (c.on > 0.02) {
          const lean = wind * 10 + Math.sin(t * 3 + c.ph) * 1.5, fh = 26 * c.on * (1 + Math.sin(t * 11 + c.ph) * 0.08);
          const fg = ctx.createRadialGradient(c.x + lean * 0.4, top - 12, 1, c.x + lean * 0.3, top - 14, fh);
          fg.addColorStop(0, 'rgba(255,255,235,1)'); fg.addColorStop(0.35, 'rgba(255,210,120,.95)'); fg.addColorStop(1, 'rgba(255,120,40,0)');
          ctx.fillStyle = fg;
          ctx.beginPath(); ctx.moveTo(c.x - 6, top - 8); ctx.quadraticCurveTo(c.x - 8 + lean * 0.3, top - fh * 0.6, c.x + lean, top - 8 - fh); ctx.quadraticCurveTo(c.x + 8 + lean * 0.3, top - fh * 0.6, c.x + 6, top - 8); ctx.closePath(); ctx.fill();
        }
      }
      if (warm > 0.6) api.dim(0.15);
    },
  };
}
