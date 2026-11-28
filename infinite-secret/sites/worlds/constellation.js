// Constellation: touch stars one after another; each touch draws a line of
// light from the last star, until the sky holds a figure of your own making.
export const config = { context: '2d' };
export default function (api) {
  const { ctx, pal, rand, P, R } = api;
  let stars = [], links = [], last = null, ghostT = 0;
  const need = rand.int(7, 10);
  // each sky is its own: deep night, early dawn, or a band of the Milky Way; a
  // horizon (dunes, hills, sea or none) and sometimes a thin moon
  const mood = rand.pick(['night', 'dawn', 'band']), horizon = rand.pick(['dunes', 'hills', 'sea', 'none']);
  const moon = rand() < 0.55 ? { x: rand.range(0.15, 0.85), y: rand.range(0.1, 0.3), r: rand.range(14, 26), ph: rand.range(0.25, 0.6) } : null;
  const bandA = rand.range(-0.9, 0.9), ridge = Array.from({ length: 9 }, () => rand());
  function build() {
    stars = Array.from({ length: Math.round(api.w * api.h / 2600) }, () => ({ x: rand() * api.w, y: rand() * api.h, r: Math.pow(rand(), 3) * 1.6 + 0.4, ph: rand() * 6, big: false }));
    if (mood === 'band') for (let i = 0; i < 700; i++) { const u = rand(), off = (rand() + rand() + rand() - 1.5) * api.h * 0.09; stars.push({ x: u * api.w, y: api.h * 0.45 + (u - 0.5) * api.w * bandA + off, r: Math.pow(rand(), 4) * 1.1 + 0.3, ph: rand() * 6, big: false }); }
    for (let i = 0; i < 26; i++) stars.push({ x: api.w * rand.range(0.08, 0.92), y: api.h * rand.range(0.12, horizon === 'none' ? 0.85 : 0.66), r: rand.range(2.2, 3.4), ph: rand() * 6, big: true, on: 0 });
    links = []; last = null;
  }
  build(); api.stage.onResize(build);
  const notes = R.scale(261.63, [0, 2, 4, 7, 9], 3);
  function touch(x, y) {
    let best = null, bd = 70;
    for (const s of stars) if (s.big) { const d = Math.hypot(s.x - x, s.y - y); if (d < bd) { bd = d; best = s; } }
    if (!best || best === last) return;
    if (last) links.push({ a: last, b: best, k: 0 });
    best.on = 1; last = best;
    api.sound.bell(notes[links.length % notes.length], { gain: 0.05 });
    api.progress(links.length / need);
  }
  P.on('down', (p) => touch(p.x, p.y));
  return {
    frame(dt, t) {
      const w = api.w, h = api.h;
      if (P.ghost && t - ghostT > 1.4) { ghostT = t; const c = stars.filter((s) => s.big && s !== last); const s = c[Math.floor(rand() * c.length)]; touch(s.x, s.y); }
      const g = ctx.createLinearGradient(0, 0, 0, h);
      const top = pal.dark ? pal.bg : R.mixHex(pal.bg, '#0b1024', 0.85), low = pal.dark ? R.mixHex(pal.bg, pal.soft, 0.5) : R.mixHex(pal.bg, '#1d2347', 0.75);
      g.addColorStop(0, top);
      if (mood === 'dawn') { g.addColorStop(0.62, low); g.addColorStop(1, R.mixHex(low, pal.accent, 0.45)); } else g.addColorStop(1, low);
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      if (mood === 'band') { ctx.save(); ctx.translate(w / 2, h * 0.45); ctx.rotate(Math.atan(bandA * w / w)); const bg2 = ctx.createLinearGradient(0, -h * 0.14, 0, h * 0.14); bg2.addColorStop(0, 'rgba(255,255,255,0)'); bg2.addColorStop(0.5, R.rgba(pal.dark ? pal.fg : '#dfe4ff', 0.09)); bg2.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = bg2; ctx.fillRect(-w, -h * 0.14, w * 2, h * 0.28); ctx.restore(); }
      if (moon) { const mx = moon.x * w, my = moon.y * h; ctx.fillStyle = R.rgba('#fff6e0', 0.9); ctx.beginPath(); ctx.arc(mx, my, moon.r, 0, 7); ctx.fill(); ctx.fillStyle = top; ctx.beginPath(); ctx.arc(mx + moon.r * moon.ph * 1.6, my - moon.r * 0.2, moon.r * 0.95, 0, 7); ctx.fill(); }
      const ink = pal.dark ? pal.fg : '#f4f1ff';
      for (const s of stars) {
        const tw = 0.55 + 0.45 * Math.sin(t * (s.big ? 1.6 : 2.3) + s.ph);
        ctx.fillStyle = R.rgba(s.big && s.on ? pal.accent : ink, s.big ? 0.75 + 0.25 * tw : 0.25 + 0.5 * tw);
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r * (s.big ? 1 + 0.25 * tw : 1), 0, 7); ctx.fill();
        if (s.big) { ctx.strokeStyle = R.rgba(ink, 0.12 + 0.2 * tw); ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 4 + tw * 3, 0, 7); ctx.stroke(); }
      }
      ctx.lineWidth = 1.4;
      for (const l of links) {
        l.k = Math.min(1, l.k + dt * 2);
        const x = l.a.x + (l.b.x - l.a.x) * l.k, y = l.a.y + (l.b.y - l.a.y) * l.k;
        ctx.strokeStyle = R.rgba(pal.accent, 0.75); ctx.beginPath(); ctx.moveTo(l.a.x, l.a.y); ctx.lineTo(x, y); ctx.stroke();
        ctx.strokeStyle = R.rgba(pal.accent, 0.18); ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(l.a.x, l.a.y); ctx.lineTo(x, y); ctx.stroke(); ctx.lineWidth = 1.4;
      }
      if (horizon !== 'none') {
        ctx.fillStyle = R.mixHex(top, '#000000', 0.45); ctx.beginPath(); ctx.moveTo(0, h);
        for (let i = 0; i <= 60; i++) { const u = i / 60, k = u * 8, a = ridge[Math.floor(k)], b = ridge[Math.min(8, Math.floor(k) + 1)], f = k - Math.floor(k), v = a + (b - a) * (f * f * (3 - 2 * f));
          const y = horizon === 'sea' ? h * 0.9 + Math.sin(u * 30 + t) * 1.5 : horizon === 'dunes' ? h * (0.86 - 0.06 * v) - Math.sin(u * 3.1) * h * 0.02 : h * (0.8 - 0.1 * v); ctx.lineTo(u * w, y); }
        ctx.lineTo(w, h); ctx.closePath(); ctx.fill();
        if (horizon === 'sea') { ctx.strokeStyle = R.rgba(ink, 0.12); for (let k = 0; k < 6; k++) { ctx.beginPath(); ctx.moveTo(0, h * 0.92 + k * 9); ctx.lineTo(w, h * 0.92 + k * 9 + Math.sin(t + k) * 2); ctx.stroke(); } }
      }
      if (api.revealed) api.dim(0.25);
    },
  };
}
