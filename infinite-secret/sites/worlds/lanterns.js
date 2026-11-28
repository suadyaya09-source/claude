// Lanterns: every tap releases a paper lantern that carries one word upward.
export const config = { context: '2d' };
export default function (api) {
  const { ctx, pal, rand, P, R } = api;
  const L = [];
  let released = 0, auto = 0;
  const stars = Array.from({ length: 140 }, () => [rand(), rand() * 0.8, rand() * 1.2]);
  const words = () => api.message().split(/\s+/).filter(Boolean);
  const notes = R.scale(196, [0, 2, 4, 7, 9], 2);
  function release(x, y) {
    const ws = words();
    const word = ws[released % ws.length];
    L.push({ x, y, vx: rand.range(-8, 8), vy: rand.range(-38, -26), s: rand.range(0.8, 1.25), ph: rand() * 6, word, age: 0 });
    released++;
    api.sound.bell(notes[released % notes.length], { gain: 0.06 });
    api.progress(released / Math.min(ws.length, 9));
  }
  P.on('down', (p) => release(p.x, p.y));
  return {
    frame(dt, t) {
      const w = api.w, h = api.h;
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, pal.bg); g.addColorStop(1, R.mixHex(pal.bg, pal.soft, 0.6));
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      for (const [x, y, s] of stars) { ctx.fillStyle = R.rgba(pal.fg, 0.2 + 0.25 * Math.sin(t * s + x * 30)); ctx.fillRect(x * w, y * h, 1.2, 1.2); }
      if (P.ghost && t - auto > 1.6) { auto = t; release(P.x, h * 0.85); }
      for (let i = L.length - 1; i >= 0; i--) {
        const l = L[i]; l.age += dt;
        l.vy -= dt * 2; l.x += (l.vx + Math.sin(t * 0.8 + l.ph) * 10) * dt; l.y += l.vy * dt;
        if (l.y < -120) { L.splice(i, 1); continue; }
        const fl = 0.85 + 0.15 * Math.sin(t * 13 + l.ph) * Math.sin(t * 7.3);
        const s = l.s * 22;
        const glow = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, s * 4);
        glow.addColorStop(0, R.rgba(pal.accent, 0.35 * fl)); glow.addColorStop(1, R.rgba(pal.accent, 0));
        ctx.fillStyle = glow; ctx.fillRect(l.x - s * 4, l.y - s * 4, s * 8, s * 8);
        ctx.fillStyle = R.rgba(pal.accent, 0.92);
        ctx.beginPath(); ctx.moveTo(l.x - s * 0.55, l.y - s * 0.7); ctx.quadraticCurveTo(l.x - s * 0.78, l.y + s * 0.2, l.x - s * 0.42, l.y + s * 0.8);
        ctx.lineTo(l.x + s * 0.42, l.y + s * 0.8); ctx.quadraticCurveTo(l.x + s * 0.78, l.y + s * 0.2, l.x + s * 0.55, l.y - s * 0.7); ctx.closePath(); ctx.fill();
        ctx.fillStyle = R.rgba('#ffffff', 0.55 * fl); ctx.beginPath(); ctx.ellipse(l.x, l.y + s * 0.35, s * 0.16, s * 0.24, 0, 0, Math.PI * 2); ctx.fill();
        if (api.revealed) l.fade = Math.max(0, (l.fade ?? 1) - dt * 0.8);
        ctx.globalAlpha = l.fade ?? 1;
        if (l.word) {
          ctx.font = `${Math.round(15 + l.s * 4)}px ${getComputedStyle(document.body).getPropertyValue(api.lang() === 'ar' ? '--font-ar' : '--font-display')}`;
          ctx.textAlign = 'center'; ctx.fillStyle = R.rgba(pal.fg, Math.min(1, l.age) * 0.85);
          ctx.fillText(l.word, l.x, l.y + s * 2.1);
        }
        ctx.globalAlpha = 1;
      }
    },
  };
}
