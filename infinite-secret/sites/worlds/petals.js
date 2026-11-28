// Petals: they drift down in a slow wind. Catch them, and each one you catch
// joins a flower that opens at the centre of the screen.
export const config = { context: '2d' };
export default function (api) {
  const { ctx, pal, rand, noise, P, R } = api;
  const need = rand.int(10, 15);
  const falling = [], caught = [];
  let ghostT = 0;
  const tones = [pal.accent, R.mixHex(pal.accent, '#ffffff', 0.35), R.mixHex(pal.accent, pal.soft, 0.5)];
  const spawn = () => falling.push({ x: rand() * api.w, y: -20, r: rand.range(9, 15), a: rand() * 6, va: rand.range(-1.2, 1.2), c: tones[Math.floor(rand() * tones.length)], ph: rand() * 6 });
  for (let i = 0; i < 14; i++) { spawn(); falling[i].y = rand() * api.h; }
  const notes = R.scale(293.66, [0, 2, 4, 7, 9], 2);
  function grab(x, y) {
    let best = -1, bd = 60;
    falling.forEach((p, i) => { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = i; } });
    if (best < 0) return;
    const p = falling.splice(best, 1)[0];
    caught.push({ ...p, k: 0, slot: caught.length });
    api.sound.bell(notes[caught.length % notes.length], { gain: 0.05 });
    api.progress(caught.length / need);
  }
  P.on('down', (p) => grab(p.x, p.y));
  P.on('move', (p) => { if (p.down) grab(p.x, p.y); });
  return {
    frame(dt, t) {
      const w = api.w, h = api.h;
      if (falling.length < 22 && rand() < 0.08) spawn();
      if (P.ghost && t - ghostT > 1.1 && falling.length) { ghostT = t; const p = falling[Math.floor(rand() * falling.length)]; grab(p.x, p.y); }
      ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, w, h);
      const draw = (x, y, r, a, c, alpha) => { ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.fillStyle = R.rgba(c, alpha); ctx.beginPath(); ctx.moveTo(0, -r); ctx.bezierCurveTo(r * 0.9, -r * 0.6, r * 0.7, r * 0.8, 0, r); ctx.bezierCurveTo(-r * 0.7, r * 0.8, -r * 0.9, -r * 0.6, 0, -r); ctx.fill(); ctx.restore(); };
      for (let i = falling.length - 1; i >= 0; i--) {
        const p = falling[i];
        const n = noise(p.x * 0.003, p.y * 0.003, t * 0.15);
        p.x += (Math.sin(t * 0.8 + p.ph) * 18 + n * 40) * dt; p.y += (34 + p.r * 2) * dt; p.a += p.va * dt;
        if (p.y > h + 30) falling.splice(i, 1);
        else draw(p.x, p.y, p.r, p.a, p.c, 0.85);
      }
      // the flower: caught petals settle into rings around the centre
      const cx = w / 2, cy = h * 0.5, R0 = Math.min(w, h) * 0.08;
      caught.forEach((p, i) => {
        p.k = Math.min(1, p.k + dt * 1.3);
        const ring = i < 8 ? 0 : 1, per = ring ? 12 : 8, idx = ring ? i - 8 : i;
        const ang = (idx / per) * Math.PI * 2 + ring * 0.26 + t * 0.05;
        const tx = cx + Math.cos(ang) * R0 * (1.2 + ring * 0.9), ty = cy + Math.sin(ang) * R0 * (1.2 + ring * 0.9);
        const e = R.ease.out(p.k);
        draw(p.x + (tx - p.x) * e, p.y + (ty - p.y) * e, p.r * (1 + e * (1.4 + ring * 0.4)), p.a + (ang + Math.PI / 2 - p.a) * e, p.c, 0.9);
      });
      if (caught.length) { ctx.fillStyle = R.rgba(R.mixHex(pal.accent, '#ffe9a8', 0.6), 0.9); ctx.beginPath(); ctx.arc(cx, cy, R0 * 0.45 * Math.min(1, caught.length / 4), 0, 7); ctx.fill(); }
      if (api.revealed) api.dim(0.3);
    },
  };
}
