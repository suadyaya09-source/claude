// 19 — The World Inside a Drop
import * as R from './core.js';

const C = R.SITE.content;
const S = R.makeCanvas(document.body);
const { ctx } = S;
const rand = R.rng(1919);
// camera: zoom 1 = outside the drop; zoom ~6 = inside; ~40 = inside a world
let cam = { x: 0, y: 0, z: 1 }, target = { x: 0, y: 0, z: 1 }, mode = 'outside', active = -1, finished = false;
const visited = new Set();
const worlds = C.worlds.map((w, i) => ({ ...w, a: i / C.worlds.length * Math.PI * 2 + 0.4, d: 0.5, seed: rand() * 100 }));
const motes = Array.from({ length: 160 }, () => ({ a: rand() * 6.28, r: Math.sqrt(rand()) * 0.95, s: 0.002 + rand() * 0.006, sp: (rand() - 0.5) * 0.2 }));
const geo = () => { const R0 = Math.min(S.w, S.h) * 0.22; return { cx: S.w / 2, cy: S.h * 0.52, R0 }; };
const worldPos = (w) => { const { R0 } = geo(); return [Math.cos(w.a) * R0 * w.d, Math.sin(w.a) * R0 * w.d]; };
function toScreen(x, y) { const { cx, cy } = geo(); return [cx + (x - cam.x) * cam.z, cy + (y - cam.y) * cam.z]; }
const caption = R.$('#caption');
function say(text) { caption.classList.remove('on'); setTimeout(() => { caption.textContent = text; caption.classList.add('on'); }, 350); }
S.canvas.addEventListener('pointerdown', (e) => {
  if (finished && mode === 'outside') return;
  if (mode === 'outside') { mode = 'inside'; target = { x: 0, y: 0, z: 4.2 }; R.sound.noise(1.2, 0.03, 500); R.sound.tone(196, 3, { gain: 0.05 }); say(R.t(C.hint).split('·')[1]?.trim() || ''); return; }
  if (mode === 'inside') {
    let best = -1, bd = 1e9;
    worlds.forEach((w, i) => { const [sx, sy] = toScreen(...worldPos(w)); const d = Math.hypot(sx - e.clientX, sy - e.clientY); if (d < bd) { bd = d; best = i; } });
    if (best >= 0 && bd < 90) enter(best);
    return;
  }
  if (mode === 'world') { mode = 'inside'; target = { x: 0, y: 0, z: 4.2 }; caption.classList.remove('on'); if (visited.size === worlds.length && !finished) finale(); }
});
function enter(i) {
  active = i; mode = 'world';
  const [x, y] = worldPos(worlds[i]); target = { x, y, z: 30 };
  visited.add(i);
  R.sound.bell([392, 440, 523.25, 587.33][i], { gain: 0.07 });
  say(R.t({ en: worlds[i].en, ar: worlds[i].ar }));
}
async function finale() {
  finished = true; mode = 'outside'; target = { x: 0, y: 0, z: 1 };
  R.sound.pad([196, 261.63, 329.63, 392], 9, 0.045);
  await R.wait(2400);
  await R.reveal(R.$('#final p'), R.t(C.final), 'blur', { stagger: 70, duration: 1200 });
}
function drawWorld(w, sx, sy, scale, t) {
  const s = 14 * scale;
  if (s < 1) return;
  ctx.save(); ctx.translate(sx, sy);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, s * 2.2);
  glow.addColorStop(0, 'rgba(160,255,240,.35)'); glow.addColorStop(1, 'rgba(160,255,240,0)');
  ctx.fillStyle = glow; ctx.fillRect(-s * 2.2, -s * 2.2, s * 4.4, s * 4.4);
  ctx.strokeStyle = 'rgba(225,255,250,.85)'; ctx.fillStyle = 'rgba(225,255,250,.12)'; ctx.lineWidth = Math.max(0.6, s * 0.03);
  if (w.kind === 'diatom') {
    ctx.rotate(t * 0.1);
    for (let k = 3; k >= 1; k--) { ctx.beginPath(); ctx.arc(0, 0, s * k / 3, 0, 7); ctx.stroke(); }
    for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2; ctx.beginPath(); ctx.moveTo(Math.cos(a) * s * 0.25, Math.sin(a) * s * 0.25); ctx.lineTo(Math.cos(a) * s, Math.sin(a) * s); ctx.stroke(); }
    for (let i = 0; i < 72; i++) { const a = i / 72 * Math.PI * 2; ctx.beginPath(); ctx.arc(Math.cos(a) * s * 0.84, Math.sin(a) * s * 0.84, s * 0.035, 0, 7); ctx.fill(); }
  } else if (w.kind === 'bubbles') {
    for (let i = 0; i < 26; i++) { const r = R.rng(w.seed * 1000 + i); const bx = (r() - 0.5) * s * 1.8, by = ((r() - 0.5) * s * 1.8 - t * s * 0.2 * (0.5 + r())) % (s * 1.2), br = s * (0.06 + r() * 0.22); ctx.beginPath(); ctx.arc(bx, by, br, 0, 7); ctx.stroke(); ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.beginPath(); ctx.arc(bx - br * 0.35, by - br * 0.35, br * 0.18, 0, 7); ctx.fill(); }
  } else if (w.kind === 'crystal') {
    ctx.rotate(Math.PI / 6 + t * 0.05);
    const branch = (len, depth) => { if (depth > 3) return; for (let i = 0; i < 6; i++) { ctx.save(); ctx.rotate(i * Math.PI / 3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, 0); ctx.stroke(); for (let k = 1; k <= 3; k++) { ctx.save(); ctx.translate(len * k / 4, 0); ctx.rotate(Math.PI / 3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len * 0.3 / k, 0); ctx.stroke(); ctx.rotate(-Math.PI * 2 / 3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len * 0.3 / k, 0); ctx.stroke(); ctx.restore(); } ctx.restore(); } };
    branch(s, 0);
  } else {
    for (let i = 0; i < 9; i++) { const r = R.rng(w.seed * 500 + i); const px = Math.cos(t * 0.3 * (r() + 0.3) + i) * s * 0.7 * r(), py = Math.sin(t * 0.25 * (r() + 0.3) + i * 2) * s * 0.7 * r(); ctx.save(); ctx.translate(px, py); ctx.rotate(t * (r() - 0.5));
      ctx.beginPath(); ctx.ellipse(0, 0, s * 0.12, s * 0.05, 0, 0, 7); ctx.fill(); ctx.stroke();
      ctx.beginPath(); for (let k = 0; k < 12; k++) ctx.lineTo(-s * 0.12 - k * s * 0.025, Math.sin(t * 8 + k * 0.8 + i) * s * 0.02); ctx.stroke(); ctx.restore(); }
  }
  ctx.restore();
}
R.langSwitch(); document.body.classList.add('has-lang'); R.sound.toggle();
R.onLang(() => { if (mode === 'world' && active >= 0) caption.textContent = R.t({ en: worlds[active].en, ar: worlds[active].ar }); if (finished) R.$('#final p').textContent = R.t(C.final); });
const P = R.pointer(S.canvas);
let ghostT = 0;
R.loop((dt, t) => {
  const k = Math.min(1, dt * 1.6);
  cam.x = R.lerp(cam.x, target.x, k); cam.y = R.lerp(cam.y, target.y, k); cam.z = Math.exp(R.lerp(Math.log(cam.z), Math.log(target.z), k));
  const w = S.w, h = S.h, { R0 } = geo();
  const inside = R.smooth(1.4, 3.6, cam.z);
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, R.mixHex('#eef6f7', '#0b3a44', inside)); bg.addColorStop(1, R.mixHex('#cfe3e7', '#05222a', inside));
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  const [dx, dy] = toScreen(0, 0), dr = R0 * cam.z;
  if (inside < 0.98) {
    // the hanging drop: a thread, refraction, caustic on the "table"
    ctx.globalAlpha = 1 - inside;
    ctx.strokeStyle = 'rgba(15,43,51,.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(dx, 0); ctx.lineTo(dx, dy - dr * 1.05); ctx.stroke();
    const caus = ctx.createRadialGradient(dx, h * 0.93, 0, dx, h * 0.93, dr * 1.3); caus.addColorStop(0, 'rgba(35,169,182,.35)'); caus.addColorStop(1, 'rgba(35,169,182,0)');
    ctx.fillStyle = caus; ctx.beginPath(); ctx.ellipse(dx, h * 0.93, dr * 1.3, dr * 0.25, 0, 0, 7); ctx.fill();
    ctx.globalAlpha = 1;
  }
  // body of the drop (teardrop silhouette)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(dx, dy - dr * 1.35);
  ctx.bezierCurveTo(dx + dr * 0.25, dy - dr * 0.95, dx + dr, dy - dr * 0.45, dx + dr, dy + dr * 0.1);
  ctx.arc(dx, dy + dr * 0.1, dr, 0, Math.PI, false);
  ctx.bezierCurveTo(dx - dr, dy - dr * 0.45, dx - dr * 0.25, dy - dr * 0.95, dx, dy - dr * 1.35);
  const body = ctx.createRadialGradient(dx - dr * 0.3, dy - dr * 0.2, dr * 0.1, dx, dy, dr * 1.2);
  body.addColorStop(0, 'rgba(255,255,255,.55)'); body.addColorStop(0.5, 'rgba(120,205,215,.35)'); body.addColorStop(1, 'rgba(20,110,125,.75)');
  ctx.fillStyle = body; ctx.fill();
  ctx.clip();
  // the microscopic universe inside
  for (const m of motes) { m.a += m.sp * dt; const [mx, my] = toScreen(Math.cos(m.a) * m.r * R0, Math.sin(m.a) * m.r * R0 + R0 * 0.1); ctx.fillStyle = 'rgba(220,255,250,.45)'; ctx.beginPath(); ctx.arc(mx, my, Math.max(0.6, m.s * R0 * cam.z * 0.4), 0, 7); ctx.fill(); }
  worlds.forEach((wd, i) => { const [x, y] = worldPos(wd); const [sx, sy] = toScreen(x, y + R0 * 0.1); drawWorld(wd, sx, sy, cam.z * (R0 / 220), t); if (mode === 'inside' && !visited.has(i)) { ctx.strokeStyle = `rgba(200,255,245,${0.3 + 0.3 * Math.sin(t * 3 + i)})`; ctx.beginPath(); ctx.arc(sx, sy, 34 + Math.sin(t * 2 + i) * 4, 0, 7); ctx.stroke(); } });
  ctx.restore();
  // specular highlights
  ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.beginPath(); ctx.ellipse(dx - dr * 0.42, dy - dr * 0.28, dr * 0.12, dr * 0.2, -0.5, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.arc(dx + dr * 0.5, dy + dr * 0.55, dr * 0.05, 0, 7); ctx.fill();
  if (P.idle() > 8 && t - ghostT > 5 && !finished) {
    ghostT = t;
    if (mode === 'outside') S.canvas.dispatchEvent(new PointerEvent('pointerdown', { clientX: dx, clientY: dy }));
    else if (mode === 'world') S.canvas.dispatchEvent(new PointerEvent('pointerdown', { clientX: 10, clientY: 10 }));
    else { const i = worlds.findIndex((_, j) => !visited.has(j)); if (i >= 0) enter(i); }
  }
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('iris', { title: R.t(R.SITE.title), min: QA ? 300 : 2000 }).then(() => {
  const h = R.hint(R.t(C.hint));
  S.canvas.addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { [0, 1, 2, 3].forEach((i) => visited.add(i)); finale(); }
});
