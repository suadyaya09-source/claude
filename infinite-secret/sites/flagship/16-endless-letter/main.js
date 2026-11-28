// 16 — The Endless Letter
import * as R from './core.js';

const C = R.SITE.content;
const letter = R.$('#letter');
document.body.classList.add('scroll', 'has-lang');
let psIndex = 0, cycle = 0;
function sectionFor(item, fx, n) {
  const s = R.el('section', { class: `fx-${fx}` });
  s.append(R.el('div', { class: 'orn' }, fx === 'ps' ? 'P.S.' : `${String(n).padStart(2, '0')}`));
  const p = R.el('p');
  s.append(p);
  s.item = item; s.fx = fx;
  paint(s);
  return s;
}
function paint(s) {
  const p = s.querySelector('p');
  const text = R.t(s.item);
  if (s.fx === 'salute' || s.fx === 'words') { const units = R.splitText(p, text, s.fx === 'salute' && R.lang !== 'ar' ? 'char' : 'word'); units.forEach((u, i) => u.style.setProperty('--i', i)); }
  else if (s.fx === 'split') { const mid = text.search(/[,،]\s/); const a = mid > 0 ? text.slice(0, mid + 1) : text, b = mid > 0 ? text.slice(mid + 2) : ''; p.innerHTML = ''; p.append(R.el('span', { class: 'a' }, a), R.el('span', { class: 'b' }, b)); }
  else if (s.fx === 'linger') {
    const words = text.split(' '); p.innerHTML = '';
    const slow = /linger|طويلًا|good|الجميلة/i, quick = /brief|قصيرة|hard|الصعاب/i;
    words.forEach((w, i) => { p.append(R.el('span', { class: `u ${slow.test(w) ? 'slow' : quick.test(w) ? 'quick' : ''}` }, w)); if (i < words.length - 1) p.append(' '); });
  } else if (s.fx === 'sign') {
    p.textContent = text;
    s.querySelectorAll('.name, svg').forEach((n) => n.remove());
    const sig = R.t(R.ID.signature);
    s.append(R.el('div', { class: 'name display' }, sig || '—'));
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 340 80');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M6 52 C 40 10, 70 70, 104 40 S 160 8, 190 44 S 250 76, 280 36 S 320 30, 334 46');
    svg.append(path); s.append(svg);
  } else p.textContent = text;
}
C.passages.forEach((item, i) => letter.append(sectionFor(item, item.fx, i + 1)));
function appendPS() {
  const item = C.postscripts[psIndex];
  letter.append(sectionFor(item, 'ps', psIndex + 1));
  psIndex++;
  if (psIndex >= C.postscripts.length) { psIndex = 0; cycle++; letter.append(...C.passages.map((it, i) => sectionFor(it, it.fx, i + 1))); }
}
R.langSwitch(); R.sound.toggle();
R.onLang(() => letter.querySelectorAll('section').forEach(paint));
const lingerSeen = new WeakSet();
let lastY = scrollY, noteT = 0;
R.loop((dt, t) => {
  const vh = innerHeight;
  for (const s of letter.children) {
    const r = s.getBoundingClientRect();
    if (r.bottom < -vh || r.top > vh * 2) continue;
    const p = R.clamp((vh - r.top) / (r.height + vh));
    s.style.setProperty('--p', p.toFixed(4));
    if (s.fx === 'words') s.querySelectorAll('.u').forEach((u, i, all) => u.classList.toggle('on', i / all.length < (p - 0.2) * 2.4));
    if (s.fx === 'linger' && p > 0.42 && !lingerSeen.has(s)) { lingerSeen.add(s); s.classList.add('on'); }
  }
  // the letter never ends: more postscripts arrive before the reader reaches the bottom
  if (scrollY + vh * 2.5 > document.body.scrollHeight) appendPS();
  const h = document.body.scrollHeight - vh;
  R.$('#progress').style.setProperty('--h', `${((scrollY % Math.max(1, h)) / Math.max(1, h)) * 100}%`);
  if (Math.abs(scrollY - lastY) > 300 && t - noteT > 1.2) { noteT = t; lastY = scrollY; R.sound.tone(R.scale(261.63, [0, 4, 7, 11], 2)[Math.floor(t) % 8], 2.2, { gain: 0.025 }); }
  // passive readers: the page scrolls itself, gently
  if (idle() > 8) window.scrollBy(0, dt * 38);
});
let lastInput = performance.now();
const idle = () => (performance.now() - lastInput) / 1000;
['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach((ev) => addEventListener(ev, () => { lastInput = performance.now(); }, { passive: true }));
const QA = new URLSearchParams(location.search).get('qa');
R.intro('veil', { title: R.t(R.SITE.title), min: QA ? 300 : 2000 }).then(() => {
  const h = R.hint(R.t(C.hint));
  addEventListener('scroll', () => h.hide(), { once: true });
  if (QA) setTimeout(() => { const sign = letter.querySelector('.fx-sign'); scrollTo(0, sign.offsetTop - innerHeight * 0.25); }, 300);
});
