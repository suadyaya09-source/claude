// Kaleidoscope: draw with a finger; every stroke is mirrored into a rosette
// of light. A few strokes become an ornament.
export const config = { context: '2d' };
export default function (api) {
  const { ctx, pal, rand, P, R } = api;
  const folds = rand.pick([6, 8, 10, 12]);
  const layer = document.createElement('canvas'), lx = layer.getContext('2d');
  let ink = 0, last = null, hue = 0, ghostT = 0;
  const cols = [pal.accent, pal.fg, R.mixHex(pal.accent, pal.fg, 0.5), R.mixHex(pal.accent, '#ffffff', 0.4)];
  const fit = () => { layer.width = Math.ceil(api.w * api.dpr); layer.height = Math.ceil(api.h * api.dpr); lx.setTransform(api.dpr, 0, 0, api.dpr, 0, 0); };
  fit(); api.stage.onResize(fit);
  function stroke(x0, y0, x1, y1) {
    const cx = api.w / 2, cy = api.h / 2;
    const col = cols[Math.floor(hue) % cols.length];
    lx.lineCap = 'round'; lx.lineWidth = 2.2; lx.strokeStyle = R.rgba(col, 0.75);
    for (let k = 0; k < folds; k++) {
      const a = (k / folds) * Math.PI * 2;
      for (const m of [1, -1]) {
        lx.save(); lx.translate(cx, cy); lx.rotate(a); lx.scale(1, m);
        lx.beginPath(); lx.moveTo(x0 - cx, y0 - cy); lx.lineTo(x1 - cx, y1 - cy); lx.stroke(); lx.restore();
      }
    }
    ink += Math.hypot(x1 - x0, y1 - y0);
    hue += 0.02;
    api.progress(ink / (Math.min(api.w, api.h) * 3.2));
  }
  P.on('down', (p) => { last = [p.x, p.y]; api.sound.tone(330 + rand() * 200, 1.4, { gain: 0.03 }); });
  P.on('move', (p) => { if (p.down && last) { stroke(last[0], last[1], p.x, p.y); last = [p.x, p.y]; } });
  P.on('up', () => { last = null; });
  return {
    frame(dt, t) {
      const w = api.w, h = api.h;
      if (P.ghost) { const r = Math.min(w, h) * (0.12 + 0.26 * (0.5 + 0.5 * Math.sin(t * 0.37))); const a = t * 0.9; const x = w / 2 + Math.cos(a) * r, y = h / 2 + Math.sin(a * 1.3) * r; if (ghostT) stroke(ghostT[0], ghostT[1], x, y); ghostT = [x, y]; } else ghostT = 0;
      ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, w, h);
      // slow turning of the whole ornament
      ctx.save(); ctx.translate(w / 2, h / 2); ctx.rotate(t * 0.04); ctx.translate(-w / 2, -h / 2);
      ctx.drawImage(layer, 0, 0, w, h); ctx.restore();
      ctx.strokeStyle = R.rgba(pal.fg, 0.08); ctx.beginPath(); ctx.arc(w / 2, h / 2, Math.min(w, h) * 0.45, 0, 7); ctx.stroke();
      if (api.revealed) api.dim(0.35);
    },
  };
}
