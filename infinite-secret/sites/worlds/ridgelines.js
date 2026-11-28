// Ridgelines: a stacked landscape of lines that rises where it is traced.
export const config = { context: '2d' };
export default function (api) {
  const { ctx, pal, rand, noise, P, R } = api;
  const L = rand.int(36, 54), S = 160;
  const lift = Array.from({ length: L }, () => new Float32Array(S));
  let raised = 0, quiet = 1;
  const rough = rand.range(2, 5);
  return {
    frame(dt, t) {
      const w = api.w, h = api.h, top = h * 0.2, bot = h * 0.88, gap = (bot - top) / L, x0 = w * 0.1, x1 = w * 0.9;
      if (P.active) {
        const li = Math.round((P.y - top) / gap), si = Math.round((P.x - x0) / (x1 - x0) * (S - 1));
        for (let l = li - 3; l <= li + 3; l++) if (l >= 0 && l < L) for (let s = si - 12; s <= si + 12; s++) if (s >= 0 && s < S) {
          const k = Math.exp(-((s - si) ** 2) / 40 - ((l - li) ** 2) / 3) * dt * 90 * (P.down || P.ghost ? 1.6 : 0.6);
          lift[l][s] = Math.min(gap * 7, lift[l][s] + k); raised += k;
        }
      }
      api.progress(raised / (L * S * gap * 0.12));
      // once the words arrive the landscape steps back so it never competes with them
      quiet = R.lerp(quiet, api.revealed ? 0.32 : 1, Math.min(1, dt * 0.8));
      ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, w, h);
      for (let l = 0; l < L; l++) {
        const y = top + l * gap;
        ctx.beginPath(); ctx.moveTo(x0, y);
        for (let s = 0; s < S; s++) {
          const u = s / (S - 1), x = x0 + (x1 - x0) * u;
          const edge = Math.sin(Math.PI * u) ** 2;
          const n = (noise(u * rough, l * 0.17, t * 0.08) * 0.5 + 0.5) * gap * 2.2 * edge;
          ctx.lineTo(x, y - n - lift[l][s] * edge - (api.revealed ? Math.sin(t + u * 6 + l * 0.3) * 3 * edge : 0));
        }
        ctx.lineTo(x1, y + 2); ctx.lineTo(x0, y + 2); ctx.closePath();
        ctx.fillStyle = pal.bg; ctx.fill();
        ctx.strokeStyle = R.rgba(l % 9 === 4 ? pal.accent : pal.fg, 0.9 * quiet); ctx.lineWidth = 1.2; ctx.stroke();
      }
    },
  };
}
