// The shell every generative destination shares. The world (world.js) owns
// the canvas and the interaction; the shell owns arrival, language, the
// reveal choreography, layout and the "ghost hand" that plays the piece for
// visitors who simply watch.
import * as R from './core.js';
import world, { config as worldConfig } from './world.js';

const S = R.SITE;
const pal = S.palette;
const cfg = Object.assign({ context: '2d', dprMax: 2 }, worldConfig || {});
document.body.classList.toggle('has-lang', S.lang === 'bi');
if (cfg.ownsText) document.body.classList.add('owns-text');

const stage = R.makeCanvas(document.body, { ctx: cfg.context, dpr: Math.min(cfg.dprMax, window.devicePixelRatio || 1), alpha: false, glOptions: cfg.glOptions });
const veil = R.el('div', { class: 'veil' });
const title = R.el('header', { class: 'title display' });
const frameNo = R.el('div', { class: 'frame-no' }, `${String(S.index).padStart(3, '0')} / 600`);
const msg = R.el('p', { class: 'message display' });
const after = R.el('div', { class: 'after' });
document.body.append(veil, title, frameNo, msg, after);

const paintTitle = () => { title.textContent = R.t(S.title); };
paintTitle();
R.langSwitch();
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
  message: () => R.t(S.message),
  lang: () => R.lang,
  seed: S.seed,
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
  R.sound.pad([220, 277.18, 329.63, 415.3].map((f) => f * (0.75 + (S.seed % 5) * 0.08)), 5, 0.03);
  await R.reveal(msg, R.t(S.message), S.reveal, { duration: 1100 });
  if (S.layout === 'scatter') scatter();
  R.signature(after);
}
function scatter() {
  msg.querySelectorAll('.u').forEach((u) => {
    u.animate([{ transform: 'none' }, { transform: `translate(${(rand() - 0.5) * 18}px, ${(rand() - 0.5) * 26}px)` }],
      { duration: 2400, easing: 'cubic-bezier(.2,.7,.1,1)', fill: 'forwards' });
  });
}
R.onLang(() => {
  paintTitle();
  if (revealed) { msg.textContent = R.t(S.message); msg.style.opacity = 1; }
  if (hintCtl) hintCtl.set(R.t(S.hint));
});

const start = performance.now();
R.loop((dt, t) => {
  if (!revealed && P.idle() > 8) P.ghostStep(t, stage.w, stage.h);
  if (W.frame) W.frame(dt, t);
  if (!revealed && (progress >= 1 || (performance.now() - start) / 1000 > 75)) doReveal();
  veil.style.opacity = String(revealed ? 1 : dim);
});

// ?qa=reveal is used by the automated screenshot tests to jump to the ending
const QA = new URLSearchParams(location.search).get('qa');
R.intro(S.intro, { title: R.t(S.title), min: QA ? 300 : 1600 }).then(() => {
  hintCtl = R.hint(R.t(S.hint));
  if (W.start) W.start();
  if (QA === 'reveal') setTimeout(() => { if (!revealed) doReveal(); }, 2500);
});
