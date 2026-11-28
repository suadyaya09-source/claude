// 03 — A Thousand Things I Could Say
import * as R from './core.js';

const C = R.SITE.content;
const cloud = R.$('#cloud'), sentence = R.$('#sentence'), shelf = R.$('#shelf'), tally = R.$('#tally');
const rand = R.rng(3003);
let fit = Math.min(1, Math.max(0.36, innerWidth / 1150));
addEventListener('resize', () => { fit = Math.min(1, Math.max(0.36, innerWidth / 1150)); });
const words = C.pairs.map((p, i) => {
  // distribute on a loose sphere shell so the field has depth in every direction
  const u = rand() * 2 - 1, th = rand() * Math.PI * 2, r = 360 + rand() * 260, s = Math.sqrt(1 - u * u);
  const el = R.el('span', { class: 'word', role: 'button', tabindex: '0' });
  cloud.appendChild(el);
  const w = { p, el, x: Math.cos(th) * s * r * 1.35, y: u * r * 0.62, z: Math.sin(th) * s * r, open: false, i, scale: 0.75 + rand() * 0.6 };
  el.addEventListener('click', (e) => { e.stopPropagation(); openWord(w); });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter') openWord(w); });
  return w;
});
const paint = () => {
  words.forEach((w) => { w.el.textContent = R.t(w.p.w); w.el.lang = R.lang; });
  tally.textContent = `${R.arNum(opened.length)} / ${R.arNum(words.length)} ${C.opened}`;
  shelf.querySelectorAll('span').forEach((s) => { s.textContent = R.t(C.pairs[Number(s.dataset.i)].w); });
  if (current) sentence.textContent = current === 'final' ? R.t(C.final) : R.t(current.p.s);
};
const opened = [];
let current = null, rotY = 0, rotX = 0, vy = 0.0009, targetX = 0, finished = false;
const notes = R.scale(220, [0, 2, 4, 7, 9], 3);
async function openWord(w) {
  if (finished) return;
  current = w;
  R.sound.bell(notes[w.i % notes.length], { gain: 0.06 });
  if (!w.open) {
    w.open = true; w.el.classList.add('open'); opened.push(w);
    const s = R.el('span', { 'data-i': String(w.i) }, R.t(w.p.w)); shelf.appendChild(s);
  }
  tally.textContent = `${R.arNum(opened.length)} / ${R.arNum(words.length)} ${C.opened}`;
  await R.reveal(sentence, R.t(w.p.s), 'rise', { stagger: 45, duration: 800 });
  if (opened.length >= 8 && !finished) { finished = true; setTimeout(finale, 4200); }
}
async function finale() {
  current = 'final';
  sentence.classList.add('final');
  R.sound.pad([220, 277.18, 329.63, 440], 7, 0.04);
  words.forEach((w) => w.el.animate([{ opacity: 1 }, { opacity: w.open ? 1 : 0.18 }], { duration: 2400, fill: 'forwards' }));
  await R.reveal(sentence, C.final, 'blur', { stagger: 90, duration: 1300 });
  const sg = R.el('div', { class: 'sig' }, C.signature); sentence.after(sg); sg.animate([{ opacity: 0 }, { opacity: 0.85 }], { duration: 1600, fill: 'forwards' });
}
addEventListener('pointermove', (e) => { targetX = (e.clientY / innerHeight - 0.5) * 0.5; vy = (e.clientX / innerWidth - 0.5) * 0.006; });
R.sound.toggle();
R.onLang(paint);
paint();
const P = R.pointer(window);
let ghostT = 0;
R.loop((dt, t) => {
  rotY += vy; rotX += (targetX - rotX) * 0.03;
  const cy = Math.cos(rotY), sy = Math.sin(rotY), cx = Math.cos(rotX), sx = Math.sin(rotX);
  for (const w of words) {
    const x1 = w.x * cy - w.z * sy, z1 = w.x * sy + w.z * cy;
    const y1 = w.y * cx - z1 * sx, z2 = w.y * sx + z1 * cx;
    const depth = (z2 + 620) / 1240;
    w.el.style.transform = `translate3d(${x1 * fit}px, ${(y1 + Math.sin(t * 0.6 + w.i) * 6) * (fit < 1 ? 2.1 * fit : 1)}px, ${z2 * fit}px) translate(-50%, -50%) scale(${w.scale * (0.55 + 0.45 * fit)})`;
    w.el.style.opacity = String(R.clamp(0.15 + depth * 0.95));
    w.el.style.zIndex = String(Math.round(depth * 1000));
    w.el.style.filter = depth < 0.35 ? `blur(${(0.35 - depth) * 6}px)` : 'none';
  }
  if (!finished && P.idle() > 9 && t - ghostT > 6) {
    ghostT = t;
    const front = words.filter((w) => !w.open).sort((a, b) => parseFloat(b.el.style.zIndex) - parseFloat(a.el.style.zIndex))[0];
    if (front) openWord(front);
  }
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('count', { title: R.SITE.title.ar, min: QA ? 300 : 2200 }).then(() => {
  const h = R.hint(R.t(C.hint));
  addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { words.slice(0, 7).forEach((w) => { w.open = true; w.el.classList.add('open'); opened.push(w); }); openWord(words[8]); }
});
