// Envelope: a wax-sealed letter. Break the seal (stamped with Saud's initial),
// the flap opens and the letter rises, unfolds and waits to be read.
export const config = { context: '2d', forceLayout: 'center', ink: '#2b1d12' };
export default function (api) {
  const { ctx, pal, rand, P, R } = api;
  let state = 0, t0 = 0, crumbs = [], pressed = 0;
  const paperTint = R.mixHex('#f7efdf', pal.soft, 0.25), env = R.mixHex('#efe2c9', pal.soft, 0.35), wax = pal.accent;
  const initial = (R.sender ? R.sender() : 'سعود').charAt(0);
  const tilt = rand.range(-0.06, 0.06);
  function open() {
    if (state) return;
    state = 1; t0 = performance.now() / 1000;
    api.sound.noise(0.25, 0.08, 1400); api.sound.tone(220, 2, { gain: 0.05 });
    for (let i = 0; i < 26; i++) crumbs.push({ x: 0, y: 0, vx: (rand() - 0.5) * 260, vy: -rand() * 220, r: rand.range(2, 6), a: rand() * 6 });
  }
  const geo = () => { const w = Math.min(api.w * 0.86, api.h * 0.9 * 1.45, 640), h = w / 1.45; return { w, h, cx: api.w / 2, cy: api.h * 0.55 }; };
  api.P.on('down', (p) => { const g = geo(); if (Math.hypot(p.x - g.cx, p.y - (g.cy - g.h * 0.02)) < g.w * 0.25 || state === 0) open(); });
  return {
    frame(dt, t) {
      const w = api.w, h = api.h, g = geo();
      const bgr = ctx.createRadialGradient(w / 2, h * 0.5, 0, w / 2, h * 0.5, Math.max(w, h) * 0.7);
      bgr.addColorStop(0, R.mixHex(pal.bg, '#ffffff', pal.dark ? 0.08 : 0.25)); bgr.addColorStop(1, pal.bg);
      ctx.fillStyle = bgr; ctx.fillRect(0, 0, w, h);
      if (P.ghost && !state && (pressed += dt) > 3) open();
      const k = state ? Math.min(1, performance.now() / 1000 - t0) : 0;
      const flap = R.ease.inOut(R.clamp((k - 0.15) / 0.5));
      const lift = state ? R.ease.out(R.clamp((performance.now() / 1000 - t0 - 0.7) / 1.4)) : 0;
      if (lift >= 1 && state === 1) { state = 2; api.progress(1); }
      ctx.save(); ctx.translate(g.cx, g.cy + Math.sin(t * 1.2) * 4 * (1 - lift)); ctx.rotate(tilt * (1 - lift));
      ctx.shadowColor = 'rgba(0,0,0,.28)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 18;
      // back of the envelope
      ctx.fillStyle = R.mixHex(env, '#000000', 0.08); ctx.fillRect(-g.w / 2, -g.h / 2, g.w, g.h);
      ctx.shadowColor = 'transparent';
      // the letter rising out, then growing to become the page the message sits on
      if (state) {
        const lw = g.w * (0.92 + lift * 0.28), lh = g.h * (0.86 + lift * 1.0);
        const ly = -g.h * 0.1 - lift * g.h * 0.28;
        ctx.save();
        if (lift < 1) { ctx.beginPath(); ctx.rect(-g.w, -h, g.w * 2, h + g.h * 0.2 + lift * h); ctx.clip(); }
        ctx.fillStyle = paperTint; ctx.shadowColor = 'rgba(0,0,0,.18)'; ctx.shadowBlur = 24;
        ctx.fillRect(-lw / 2, ly - lh / 2, lw, lh);
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(120,90,60,.12)'; ctx.lineWidth = 1;
        for (let y = ly - lh / 2 + 40; y < ly + lh / 2 - 20; y += 34) { ctx.beginPath(); ctx.moveTo(-lw / 2 + 28, y); ctx.lineTo(lw / 2 - 28, y); ctx.stroke(); }
        ctx.restore();
      }
      // front pocket of the envelope (fades away once the letter is out)
      ctx.globalAlpha = 1 - lift;
      ctx.fillStyle = env;
      ctx.beginPath(); ctx.moveTo(-g.w / 2, -g.h / 2); ctx.lineTo(0, g.h * 0.08); ctx.lineTo(g.w / 2, -g.h / 2); ctx.lineTo(g.w / 2, g.h / 2); ctx.lineTo(-g.w / 2, g.h / 2); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(90,60,30,.15)'; ctx.stroke();
      // flap
      ctx.save(); ctx.scale(1, 1 - flap * 2);
      ctx.fillStyle = R.mixHex(env, '#ffffff', 0.12);
      ctx.beginPath(); ctx.moveTo(-g.w / 2, -g.h / 2); ctx.lineTo(0, g.h * 0.12); ctx.lineTo(g.w / 2, -g.h / 2); ctx.closePath(); ctx.fill(); ctx.strokeStyle = 'rgba(90,60,30,.18)'; ctx.stroke();
      ctx.restore();
      // the wax seal, stamped with an initial
      if (!state) {
        const sr = g.w * 0.075 * (1 + Math.sin(t * 2.4) * 0.03);
        ctx.fillStyle = wax; ctx.beginPath();
        for (let i = 0; i <= 24; i++) { const a = i / 24 * Math.PI * 2, rr = sr * (1 + 0.08 * Math.sin(i * 3.7)); ctx.lineTo(Math.cos(a) * rr, g.h * 0.08 + Math.sin(a) * rr); }
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.beginPath(); ctx.arc(-sr * 0.25, g.h * 0.08 - sr * 0.3, sr * 0.45, 0, 7); ctx.fill();
        ctx.fillStyle = R.mixHex(wax, '#000000', 0.35); ctx.font = `${sr * 1.05}px ${getComputedStyle(document.body).getPropertyValue('--font-ar')}`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(initial, 0, g.h * 0.08 + sr * 0.05);
      }
      ctx.globalAlpha = 1;
      for (const c of crumbs) { c.vy += 600 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.a += dt * 6; ctx.fillStyle = wax; ctx.save(); ctx.translate(c.x, g.h * 0.08 + c.y); ctx.rotate(c.a); ctx.fillRect(-c.r, -c.r / 2, c.r * 2, c.r); ctx.restore(); }
      ctx.restore();
    },
  };
}
