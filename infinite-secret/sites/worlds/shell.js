// The shell every generated destination shares. The world (world.js) owns the
// canvas and the interaction; the shell owns arrival, the reveal of Saud's
// message, its signature, layout and the "ghost hand" that plays the piece for
// visitors who simply watch.
import * as R from './core.js';
import world, { config as worldConfig } from './world.js';

const S = R.SITE;
const pal = S.palette;
const cfg = Object.assign({ context: '2d', dprMax: 2 }, worldConfig || {});
if (cfg.ownsText) document.body.classList.add('owns-text');
if (cfg.forceLayout) { document.body.className = document.body.className.replace(/layout-\S+/, `layout-${cfg.forceLayout}`); S.layout = cfg.forceLayout; }
if (cfg.ink) document.documentElement.style.setProperty('--msg-ink', cfg.ink);
if (cfg.ink) document.body.classList.add('inked');
document.body.classList.add(`cat-${S.category}`);
const text = S.message;
const len = text.replace(/\s+/g, ' ').length;
document.body.classList.add(len <= 70 ? 'len-s' : len <= 150 ? 'len-m' : len <= 250 ? 'len-l' : 'len-xl');
if (text.includes('\n')) document.body.classList.add('verse');
// very heavy display faces are for titles only: messages and signatures use the text face
if (['badeen', 'lalezar', 'rakkas', 'vibes'].includes(S.typeId)) document.body.classList.add('type-heavy');
// geometric and rounded display faces read well in a line or two, not in a paragraph
if (['kufi', 'kufam', 'ruwudu', 'marhey', 'lemonada', 'baloo'].includes(S.typeId)) document.body.classList.add('type-titling');

const stage = R.makeCanvas(document.body, { ctx: cfg.context, dpr: Math.min(cfg.dprMax, window.devicePixelRatio || 1), alpha: false, glOptions: cfg.glOptions });
const veil = R.el('div', { class: 'veil' });
{ const bg = (S.palette && S.palette.bg) || '#000000'; const st = document.documentElement.style;
  st.setProperty('--veil-a', R.rgba(bg, 0.9)); st.setProperty('--veil-b', R.rgba(bg, 0.66)); st.setProperty('--veil-c', R.rgba(bg, 0.3)); }
const title = R.el('header', { class: 'title display' }, S.title);
const frameNo = R.el('div', { class: 'frame-no' }, `${R.arNum(S.index)} / ${R.arNum(600)}`);
const box = R.el('div', { class: 'msgbox' });
const kicker = R.el('div', { class: 'kicker' }, S.kicker || '');
const msg = R.el('p', { class: 'message display' });
const sig = R.el('div', { class: 'sig' }, S.signature || '');
box.append(kicker, msg, sig);
document.body.append(veil, title, frameNo, box);
R.sound.toggle();

const P = R.pointer(window);
const rand = R.rng(S.seed);
let progress = 0, revealed = false, dim = 0;
const revealHooks = [];
const api = {
  stage, canvas: stage.canvas, ctx: stage.ctx, get w() { return stage.w; }, get h() { return stage.h; }, dpr: stage.dpr,
  pal, rand, noise: R.makeNoise(S.seed % 100000), P, sound: R.sound, R,
  progress(v) { if (!revealed) progress = Math.max(progress, R.clamp(v)); },
  get value() { return progress; },
  get revealed() { return revealed; },
  onReveal(f) { revealHooks.push(f); },
  dim(k) { dim = k; },
  message: () => text,
  lang: () => 'ar',
  seed: S.seed, category: S.category, frame: S.index,
};
const W = world(api) || {};

let hintCtl = null;
const firstTouch = () => { if (hintCtl) hintCtl.hide(); window.removeEventListener('pointerdown', firstTouch); };
window.addEventListener('pointerdown', firstTouch);

async function doReveal() {
  revealed = true;
  revealHooks.forEach((f) => f());
  if (W.onReveal) W.onReveal();
  document.body.classList.add('revealed');
  if (hintCtl) hintCtl.hide();
  const base = [196, 246.94, 293.66, 369.99].map((f) => f * (0.8 + (S.seed % 5) * 0.07));
  R.sound.pad(base, 6, 0.03);
  kicker.animate([{ opacity: 0 }, { opacity: 0.7 }], { duration: 1200, fill: 'forwards' });
  await R.reveal(msg, text, S.reveal, { duration: 1100, delay: 300 });
  if (S.layout === 'scatter' && !text.includes('\n')) scatter();
  sig.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 0.85, transform: 'none' }], { duration: 1600, delay: 400, fill: 'forwards' });
}
function scatter() {
  msg.querySelectorAll('.u').forEach((u) => {
    // a hand-placed feel only: small enough that lines never interleave and the
    // reading order of the sentence stays obvious
    u.animate([{ transform: 'none' }, { transform: `translate(${(rand() - 0.5) * 6}px, ${(rand() - 0.5) * 5}px) rotate(${(rand() - 0.5) * 2.4}deg)` }],
      { duration: 2400, easing: 'cubic-bezier(.2,.7,.1,1)', fill: 'forwards' });
  });
}

const start = performance.now();
R.loop((dt, t) => {
  if (!revealed && P.idle() > 8) P.ghostStep(t, stage.w, stage.h);
  if (W.frame) W.frame(dt, t);
  if (!revealed && (progress >= 1 || (performance.now() - start) / 1000 > 75)) doReveal();
  veil.style.opacity = String(revealed ? 1 : dim);
});

// ?qa=reveal is used by the automated tests to jump to the ending
const QA = new URLSearchParams(location.search).get('qa');
R.intro(S.intro, { title: S.title, min: QA ? 300 : 1700 }).then(() => {
  hintCtl = R.hint(S.hint);
  if (W.start) W.start();
  if (QA === 'reveal') setTimeout(() => { if (!revealed) doReveal(); }, 2500);
});
