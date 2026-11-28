// Constellation: touch stars one after another; each touch draws a line of
// light from the last star, until the sky holds a figure of your own making.
export const config = { context: '2d' };
export default function (api) {
  const { ctx, pal, rand, P, R } = api;
  let stars = [], links = [], last = null, ghostT = 0;
  const need = rand.int(7, 10);
  function build() {
    stars = Array.from({ length: Math.round(api.w * api.h / 2600) }, () => ({ x: rand() * api.w, y: rand() * api.h, r: Math.pow(rand(), 3) * 1.6 + 0.4, ph: rand() * 6, big: false }));
    for (let i = 0; i < 26; i++) stars.push({ x: api.w * rand.range(0.08, 0.92), y: api.h * rand.range(0.12, 0.85), r: rand.range(2.2, 3.4), ph: rand() * 6, big: true, on: 0 });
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
      g.addColorStop(0, pal.dark ? pal.bg : R.mixHex(pal.bg, '#0b1024', 0.85)); g.addColorStop(1, pal.dark ? R.mixHex(pal.bg, pal.soft, 0.5) : R.mixHex(pal.bg, '#1d2347', 0.75));
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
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
      if (api.revealed) api.dim(0.25);
    },
  };
}
