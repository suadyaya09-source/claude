// Cipher: a field of restless glyphs. Where a finger passes, the true message
// (shaped properly, in either script) surfaces through the noise and stays.
export const config = { context: '2d', dprMax: 2, ownsText: true };
export default function (api) {
  const { ctx, pal, rand, P, R } = api;
  const latin = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#*+/<>=';
  const arabic = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي٠١٢٣٤٥٦٧٨٩';
  let revealAt = 0, whole = 0, cols = 0, rows = 0, size = 18, seen, glyph, txt, tctx, msgPix, total = 1, lit = 0;
  const radius = rand.range(60, 110);
  function setup() {
    size = Math.max(14, Math.min(22, Math.round(api.w / 60)));
    cols = Math.ceil(api.w / size); rows = Math.ceil(api.h / size);
    seen = new Float32Array(cols * rows); glyph = new Uint16Array(cols * rows).map(() => (rand() * 1000) | 0);
    txt = document.createElement('canvas'); txt.width = Math.ceil(api.w); txt.height = Math.ceil(api.h);
    tctx = txt.getContext('2d');
    const ar = api.lang() === 'ar';
    const heavy = document.body.classList.contains('type-heavy');
    const fam = getComputedStyle(document.body).getPropertyValue(ar ? (heavy ? '--font-ar-text' : '--font-ar') : '--font-display');
    // the whole message is shaped by the browser as real text (letters joined),
    // sized so every line fits above the signature
    let fs = Math.min(api.w / 11, 64), lines = [];
    const wrap = () => {
      tctx.font = `${fs}px ${fam}`;
      const words = api.message().replace(/\n/g, ' \n ').split(/ +/); lines = []; let cur = '';
      for (const wd of words) {
        if (wd === '\n') { if (cur) lines.push(cur); cur = ''; continue; }
        const tryL = cur ? cur + ' ' + wd : wd;
        if (tctx.measureText(tryL).width > api.w * 0.84 && cur) { lines.push(cur); cur = wd; } else cur = tryL;
      }
      if (cur) lines.push(cur);
    };
    wrap();
    while (lines.length * fs * (ar ? 1.6 : 1.25) > api.h * 0.56 && fs > 16) { fs -= 2; wrap(); }
    tctx.fillStyle = pal.fg; tctx.textAlign = 'center'; tctx.textBaseline = 'middle'; tctx.direction = ar ? 'rtl' : 'ltr';
    const lh = fs * (ar ? 1.6 : 1.25), y0 = api.h * 0.42 - (lines.length - 1) * lh / 2;
    lines.forEach((l, i) => tctx.fillText(l, api.w / 2, y0 + i * lh));
    const d = tctx.getImageData(0, 0, txt.width, txt.height).data;
    msgPix = new Uint8Array(cols * rows); total = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      let hit = 0;
      for (let k = 0; k < 4; k++) { const x = Math.min(txt.width - 1, c * size + (k & 1 ? size * 0.7 : size * 0.3)) | 0, y = Math.min(txt.height - 1, r * size + (k & 2 ? size * 0.7 : size * 0.3)) | 0; if (d[(y * txt.width + x) * 4 + 3] > 60) hit++; }
      if (hit) { msgPix[r * cols + c] = 1; total++; }
    }
    const core = msgPix.slice();
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!core[r * cols + c]) {
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { const rr = r + dr, cc = c + dc; if (rr >= 0 && cc >= 0 && rr < rows && cc < cols && core[rr * cols + cc]) msgPix[r * cols + c] = 2; }
    }
    lit = 0;
  }
  setup(); api.stage.onResize(setup); R.onLang(setup);
  if (document.fonts) document.fonts.ready.then(setup);
  return {
    frame(dt, t) {
      const w = api.w, h = api.h;
      ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, w, h);
      const set = api.lang() === 'ar' ? arabic : latin;
      ctx.font = `${size * 0.72}px ui-monospace, Menlo, monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      lit = 0;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const k = r * cols + c, x = c * size + size / 2, y = r * size + size / 2;
        const d = Math.hypot(x - P.x, y - P.y);
        if (P.active && d < radius) seen[k] = Math.min(1, seen[k] + dt * 3 * (1 - d / radius));
        if (api.revealed) seen[k] = Math.min(1, seen[k] + dt * 0.6);
        if (msgPix[k] === 1 && seen[k] > 0.6) lit++;
        if (rand() < 0.04) glyph[k] = (rand() * 1000) | 0;
        const show = msgPix[k] ? seen[k] : 0;
        ctx.fillStyle = R.rgba(pal.fg, 0.16 + 0.2 * Math.max(0, 1 - d / (radius * 2.5)) - show * 0.16);
        ctx.fillText(set[glyph[k] % set.length], x, y);
      }
      // the real text shows through cells that have been read
      ctx.save(); ctx.beginPath();
      for (let k = 0; k < cols * rows; k++) if (msgPix[k] && seen[k] > 0.05) { ctx.rect((k % cols) * size, ((k / cols) | 0) * size, size, size); }
      ctx.clip(); ctx.globalAlpha = 0.95; ctx.drawImage(txt, 0, 0, w, h); ctx.restore();
      // after the reveal the message is drawn whole, so no letter is ever left cut
      // timed by the clock, not by frames, so a slow device still ends on the full text
      if (api.revealed && !revealAt) revealAt = performance.now();
      whole = revealAt ? Math.min(1, (performance.now() - revealAt) / 1400) : 0;
      if (whole > 0.01) { ctx.fillStyle = R.rgba(pal.bg, whole * 0.55); ctx.fillRect(0, 0, w, h); ctx.globalAlpha = whole; ctx.drawImage(txt, 0, 0, w, h); ctx.globalAlpha = 1; }
      api.progress(lit / Math.max(1, total) * 1.25);
    },
  };
}
