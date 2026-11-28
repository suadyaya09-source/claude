// Living Pattern: Gray-Scott reaction-diffusion; touch seeds new growth.
export const config = { context: '2d', dprMax: 1 };
export default function (api) {
  const { ctx, pal, rand, P, R } = api;
  const presets = [[0.0545, 0.062], [0.029, 0.057], [0.037, 0.06], [0.039, 0.058], [0.026, 0.055], [0.042, 0.063]];
  const [F, K] = rand.pick(presets);
  let W = 0, H = 0, A, B, A2, B2, img, seeded = 0, grown = 0;
  const off = document.createElement('canvas'), octx = off.getContext('2d');
  const c0 = R.hexRgb(pal.bg), c1 = R.hexRgb(pal.accent), c2 = R.hexRgb(pal.fg);
  function setup() {
    const s = Math.sqrt((api.w * api.h) / 26000);
    W = Math.max(80, Math.round(api.w / s)); H = Math.max(60, Math.round(api.h / s));
    A = new Float32Array(W * H).fill(1); B = new Float32Array(W * H);
    off.width = W; off.height = H; img = octx.createImageData(W, H);
    for (let i = 0; i < 6; i++) seed(rand() * W, rand() * H, 6);
    A2 = A.slice(); B2 = B.slice();
  }
  function seed(gx, gy, r) {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      const X = Math.round(gx + x), Y = Math.round(gy + y);
      if (X > 0 && Y > 0 && X < W - 1 && Y < H - 1 && x * x + y * y <= r * r) { B[Y * W + X] = 1; A[Y * W + X] = 0.5; }
    }
  }
  setup(); api.stage.onResize(setup);
  let lastSeed = 0;
  return {
    frame(dt, t) {
      if ((P.down || P.ghost) && t - lastSeed > (P.ghost ? 0.7 : 0.05)) {
        lastSeed = t; seed(P.x / api.w * W, P.y / api.h * H, 5); seeded++;
        if (seeded % 6 === 1) api.sound.tone(110 + (seeded % 7) * 30, 2.4, { gain: 0.03 });
      }
      for (let it = 0; it < 10; it++) {
        for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
          const i = y * W + x, a = A[i], b = B[i];
          const la = A[i - 1] * 0.2 + A[i + 1] * 0.2 + A[i - W] * 0.2 + A[i + W] * 0.2 + A[i - W - 1] * 0.05 + A[i - W + 1] * 0.05 + A[i + W - 1] * 0.05 + A[i + W + 1] * 0.05 - a;
          const lb = B[i - 1] * 0.2 + B[i + 1] * 0.2 + B[i - W] * 0.2 + B[i + W] * 0.2 + B[i - W - 1] * 0.05 + B[i - W + 1] * 0.05 + B[i + W - 1] * 0.05 + B[i + W + 1] * 0.05 - b;
          const abb = a * b * b;
          A2[i] = a + (1.0 * la - abb + F * (1 - a));
          B2[i] = b + (0.5 * lb + abb - (K + F) * b);
        }
        [A, A2] = [A2, A]; [B, B2] = [B2, B];
      }
      const d = img.data; let mass = 0;
      for (let i = 0; i < W * H; i++) {
        const v = Math.min(1, Math.max(0, (A[i] - B[i]))), k = 1 - v;
        mass += B[i];
        const m = k < 0.5 ? k * 2 : 1, n = k < 0.5 ? 0 : (k - 0.5) * 2;
        d[i * 4] = c0[0] + (c1[0] - c0[0]) * m + (c2[0] - c1[0]) * n;
        d[i * 4 + 1] = c0[1] + (c1[1] - c0[1]) * m + (c2[1] - c1[1]) * n;
        d[i * 4 + 2] = c0[2] + (c1[2] - c0[2]) * m + (c2[2] - c1[2]) * n;
        d[i * 4 + 3] = 255;
      }
      grown = mass / (W * H);
      octx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(off, 0, 0, api.w, api.h);
      api.progress(Math.max(grown / 0.16, seeded / 40));
    },
  };
}
