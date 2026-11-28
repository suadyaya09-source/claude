// Falling Sand: pour grains; they settle into banded dunes of colour.
export const config = { context: '2d', dprMax: 1 };
export default function (api) {
  const { ctx, pal, rand, P, R } = api;
  const cell = 4;
  let W = 0, H = 0, grid, col, img, filled = 0, tint = 0;
  const palette = [pal.accent, pal.fg, pal.soft, R.mixHex(pal.accent, pal.bg, 0.4), R.mixHex(pal.fg, pal.accent, 0.5)].map(R.hexRgb ? (c) => c : (c) => c);
  const toRGB = (c) => c.startsWith('#') ? R.hexRgb(c) : c.match(/\d+/g).map(Number);
  const rgbs = palette.map(toRGB), bg = R.hexRgb(pal.bg);
  const off = document.createElement('canvas'), octx = off.getContext('2d');
  function setup() {
    W = Math.ceil(api.w / cell); H = Math.ceil(api.h / cell);
    grid = new Uint8Array(W * H); col = new Uint8Array(W * H * 3);
    off.width = W; off.height = H; img = octx.createImageData(W, H); filled = 0;
  }
  setup(); api.stage.onResize(setup);
  function pour(x, y, n) {
    const gx = (x / cell) | 0, gy = (y / cell) | 0;
    const band = rgbs[((tint / 90) | 0) % rgbs.length];
    for (let i = 0; i < n; i++) {
      const px = gx + ((rand() - 0.5) * 7) | 0, py = gy + ((rand() - 0.5) * 4) | 0;
      if (px < 0 || px >= W || py < 0 || py >= H) continue;
      const k = py * W + px;
      if (grid[k]) continue;
      grid[k] = 1; filled++;
      const j = 0.88 + rand() * 0.2;
      col[k * 3] = Math.min(255, band[0] * j); col[k * 3 + 1] = Math.min(255, band[1] * j); col[k * 3 + 2] = Math.min(255, band[2] * j);
    }
    tint++;
  }
  return {
    frame(dt, t) {
      if (P.down || P.ghost) pour(P.x, P.y, P.ghost ? 6 : 10);
      if (api.revealed && rand() < 0.5) pour(api.w * (0.5 + 0.4 * Math.sin(t * 0.7)), 10, 3);
      for (let y = H - 2; y >= 0; y--) {
        const dir = (y + ((t * 60) | 0)) & 1 ? 1 : -1;
        for (let xi = 0; xi < W; xi++) {
          const x = dir > 0 ? xi : W - 1 - xi, k = y * W + x;
          if (!grid[k]) continue;
          const below = k + W;
          let to = -1;
          if (!grid[below]) to = below;
          else {
            const a = x + dir, b = x - dir;
            if (a >= 0 && a < W && !grid[below + dir]) to = below + dir;
            else if (b >= 0 && b < W && !grid[below - dir]) to = below - dir;
          }
          if (to >= 0) { grid[to] = 1; grid[k] = 0; col[to * 3] = col[k * 3]; col[to * 3 + 1] = col[k * 3 + 1]; col[to * 3 + 2] = col[k * 3 + 2]; }
        }
      }
      const d = img.data;
      for (let k = 0, n = W * H; k < n; k++) {
        const o = k * 4;
        if (grid[k]) { d[o] = col[k * 3]; d[o + 1] = col[k * 3 + 1]; d[o + 2] = col[k * 3 + 2]; } else { d[o] = bg[0]; d[o + 1] = bg[1]; d[o + 2] = bg[2]; }
        d[o + 3] = 255;
      }
      octx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(off, 0, 0, W * cell, H * cell);
      api.progress(filled / (W * H * 0.16));
    },
  };
}
