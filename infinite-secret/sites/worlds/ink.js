// Ink in Water: drops of ink bloom and drift on a curl-noise current.
export const config = { context: '2d' };
export default function (api) {
  const { ctx, pal, rand, noise, P, R } = api;
  const N = 2600;
  const xs = new Float32Array(N), ys = new Float32Array(N), life = new Float32Array(N), hue = new Uint8Array(N);
  let head = 0, drops = 0, lastDrop = 0;
  const scale = rand.range(0.0016, 0.0032), swirl = rand.range(0.6, 1.4), speed = rand.range(28, 52);
  const inks = [pal.accent, pal.fg, R.mixHex(pal.accent, pal.fg, 0.5)];
  ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, api.w, api.h);
  function drop(x, y, n) {
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * 22;
      xs[head] = x + Math.cos(a) * r; ys[head] = y + Math.sin(a) * r; life[head] = 1; hue[head] = drops % 3;
      head = (head + 1) % N;
    }
    drops++;
    api.sound.tone(180 + (drops % 5) * 45, 1.8, { type: 'sine', gain: 0.05 });
    api.progress(drops / 14);
  }
  P.on('down', (p) => drop(p.x, p.y, 160));
  for (let i = 0; i < 3; i++) drop(api.w * rand.range(0.3, 0.7), api.h * rand.range(0.3, 0.7), 120);
  drops = 0;
  return {
    frame(dt, t) {
      ctx.fillStyle = R.rgba(pal.bg, api.revealed ? 0.05 : 0.035);
      ctx.fillRect(0, 0, api.w, api.h);
      if (P.down || P.ghost) {
        if (t - lastDrop > (P.ghost ? 1.4 : 0.09)) { lastDrop = t; drop(P.x, P.y, P.ghost ? 140 : 26); }
      }
      const calm = api.revealed ? 0.45 : 1;
      for (let i = 0; i < N; i++) {
        if (life[i] <= 0) continue;
        const x = xs[i], y = ys[i], e = 1;
        const n1 = noise(x * scale, (y + e) * scale, t * 0.05), n2 = noise(x * scale, (y - e) * scale, t * 0.05);
        const n3 = noise((x + e) * scale, y * scale, t * 0.05), n4 = noise((x - e) * scale, y * scale, t * 0.05);
        const vx = (n1 - n2) * swirl, vy = -(n3 - n4) * swirl;
        xs[i] += vx * speed * 40 * dt * calm; ys[i] += (vy * speed * 40 + 3) * dt * calm;
        life[i] -= dt * 0.045;
        ctx.fillStyle = R.rgba(inks[hue[i]], 0.3 * life[i]);
        ctx.fillRect(xs[i], ys[i], 2.2, 2.2);
      }
    },
  };
}
