// 24 — رسالة إلى لينا المستقبل: a time capsule of sealed letters
import * as R from './core.js';

const C = R.SITE.content;
document.body.classList.add('scroll');
R.$('#head h1').textContent = R.SITE.title.ar;
R.$('#head .sub').textContent = C.hint;
const drawer = R.$('#drawer'), reader = R.$('#reader');
const opened = new Set();
const notes = R.scale(220, [0, 2, 4, 7, 9], 2);
C.letters.forEach((l, i) => {
  const b = R.el('button', { class: 'env', type: 'button', 'aria-label': l.label }, R.el('span', { class: 'wax' }, R.sender().charAt(0)), R.el('span', { class: 'label' }, l.label));
  b.addEventListener('click', () => openLetter(i, b));
  drawer.append(b);
});
async function openLetter(i, b) {
  const l = C.letters[i];
  R.sound.noise(0.25, 0.05, 1600); R.sound.bell(notes[i % notes.length], { gain: 0.05 });
  reader.querySelector('.when').textContent = l.label;
  reader.querySelector('.sig').textContent = '';
  reader.classList.add('on');
  await R.reveal(reader.querySelector('.txt'), l.text, 'rise', { stagger: 40, duration: 800 });
  reader.querySelector('.sig').textContent = C.signature;
  b.classList.add('opened'); opened.add(i);
}
function close() {
  reader.classList.remove('on');
  if (opened.size === C.letters.length && !R.$('#final p').textContent) R.reveal(R.$('#final p'), C.final, 'blur', { stagger: 60 });
}
reader.querySelector('.close').addEventListener('click', close);
reader.addEventListener('click', (e) => { if (e.target === reader) close(); });
R.sound.toggle();
const P = R.pointer(window);
let ghostT = 0;
R.loop((dt, t) => {
  if (P.idle() > 9 && t - ghostT > 7) {
    ghostT = t;
    if (reader.classList.contains('on')) close();
    else { const i = C.letters.findIndex((_, k) => !opened.has(k)); if (i >= 0) openLetter(i, drawer.children[i]); }
  }
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('line', { title: R.SITE.title.ar, min: QA ? 300 : 2000 }).then(() => {
  if (QA) { C.letters.forEach((_, i) => { opened.add(i); drawer.children[i].classList.add('opened'); }); openLetter(1, drawer.children[1]); }
});
