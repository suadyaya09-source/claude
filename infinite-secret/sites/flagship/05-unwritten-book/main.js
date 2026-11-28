// 05 — The Unwritten Book
import * as R from './core.js';

const C = R.SITE.content;
const book = R.$('#book'), L = R.$('.page.left'), Rt = R.$('.page.right');
const single = () => innerWidth <= 700;
// a list of page specs; on wide screens they pair into spreads (EN left, AR right)
const pages = [
  { kind: 'title', lang: 'en' }, { kind: 'title', lang: 'ar' },
  ...C.pages.flatMap((p, i) => [{ kind: 'mode', i, lang: 'en' }, { kind: 'mode', i, lang: 'ar' }]),
  { kind: 'last', lang: 'en' }, { kind: 'last', lang: 'ar' },
];
const done = new Set();
let cur = 0, busy = false;
const per = () => (single() ? 1 : 2);
const count = () => Math.ceil(pages.length / per());

function render(el, idx, live = true) {
  el.innerHTML = '';
  el.className = el.className.replace(/\bmode-\S+|\bdone\b|\blast\b/g, '').trim();
  const spec = pages[idx];
  if (!spec) return;
  const lang = spec.lang;
  const folio = R.el('div', { class: 'folio-no' }, String(idx + 1));
  if (spec.kind === 'title') {
    el.append(R.el('h1', { class: 'book-title', lang }, R.SITE.title[lang]), R.el('div', { class: 'ornament' }), R.el('p', { class: 'text', lang }, C.epigraph[lang]));
  } else if (spec.kind === 'mode') {
    const p = C.pages[spec.i], key = `${spec.i}-${lang}`;
    el.classList.add(`mode-${p.mode}`);
    const ink = R.el('p', { class: 'text ink', lang }, R.fmt(p[lang]).replaceAll('{name}', R.nameOf(lang)));
    el.append(ink, R.el('div', { class: 'label', lang }, p.label[lang]));
    if (done.has(key)) { el.classList.add('done'); el.style.setProperty('--heat', 1); if (p.mode === 'slow') R.splitText(ink, ink.textContent, 'word').forEach((u) => u.classList.add('on')); }
    else if (live) interact(el, ink, p.mode, key);
    else if (p.mode === 'slow') R.splitText(ink, ink.textContent, 'word');
  } else {
    el.classList.add('last');
    const ink = R.el('p', { class: 'text ink', lang }, C.last[lang]);
    const signed = R.el('div', { class: 'signed', lang }, C.for[lang].replace('{name}', R.nameOf(lang)));
    el.append(ink, signed);
    if (live) writeLast(ink, signed); else R.splitText(ink, ink.textContent, lang === 'ar' ? 'word' : 'char');
  }
  el.append(folio);
}

function interact(page, ink, mode, key) {
  const finish = () => { if (done.has(key)) return; done.add(key); page.classList.add('done'); R.sound.bell(lang(key) === 'ar' ? 392 : 329.63, { gain: 0.06 }); };
  const lang = (k) => k.split('-')[1];
  if (mode === 'light') {
    page.append(R.el('div', { class: 'glow' }));
    let travel = 0;
    page.addEventListener('pointermove', (e) => {
      const r = page.getBoundingClientRect();
      page.style.setProperty('--mx', `${e.clientX - r.left}px`); page.style.setProperty('--my', `${e.clientY - r.top}px`);
      ink.style.setProperty('--mx', `${e.clientX - ink.getBoundingClientRect().left}px`); ink.style.setProperty('--my', `${e.clientY - ink.getBoundingClientRect().top}px`);
      travel += Math.abs(e.movementX) + Math.abs(e.movementY);
      if (travel > 1600) finish();
    });
  } else if (mode === 'warm') {
    let heat = 0, held = false, raf = 0;
    const tick = () => { heat = R.clamp(heat + (held ? 0.012 : -0.004)); page.style.setProperty('--heat', heat.toFixed(3)); if (heat >= 1) { finish(); return; } raf = requestAnimationFrame(tick); };
    page.addEventListener('pointerdown', () => { held = true; if (!raf) tick(); });
    addEventListener('pointerup', () => { held = false; });
    page.ghost = () => { held = true; if (!raf) tick(); };
  } else if (mode === 'scratch') {
    const c = R.el('canvas', { class: 'foil' }); page.append(c);
    const fit = () => { const r = page.getBoundingClientRect(); c.width = Math.max(1, r.width); c.height = Math.max(1, r.height); const x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, c.width, c.height); g.addColorStop(0, '#b88a3e'); g.addColorStop(0.5, '#f1d38e'); g.addColorStop(1, '#a6772f');
      x.fillStyle = g; x.fillRect(0, 0, c.width, c.height);
      for (let i = 0; i < 1400; i++) { x.fillStyle = `rgba(255,255,255,${Math.random() * 0.12})`; x.fillRect(Math.random() * c.width, Math.random() * c.height, 2, 1); } };
    requestAnimationFrame(fit);
    const x = c.getContext('2d'); let down = false, n = 0;
    const rub = (e) => { const r = c.getBoundingClientRect(); x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.arc(e.clientX - r.left, e.clientY - r.top, 26, 0, 7); x.fill();
      if (++n % 12 === 0) { const d = x.getImageData(0, 0, c.width, c.height).data; let clear = 0; for (let i = 3; i < d.length; i += 64) if (d[i] < 20) clear++; if (clear / (d.length / 64) > 0.5) { c.style.opacity = 0; finish(); } } };
    c.addEventListener('pointerdown', (e) => { down = true; rub(e); }); c.addEventListener('pointermove', (e) => { if (down) rub(e); }); addEventListener('pointerup', () => { down = false; });
    page.ghost = () => { const r = c.getBoundingClientRect(); for (let i = 0; i < 40; i++) rub({ clientX: r.left + Math.random() * r.width, clientY: r.top + Math.random() * r.height }); };
  } else if (mode === 'mirror') {
    page.addEventListener('pointerdown', finish);
    page.ghost = finish;
  } else if (mode === 'slow') {
    const units = R.splitText(ink, ink.textContent, 'word');
    let k = 0;
    const iv = setInterval(() => { if (!page.isConnected) return clearInterval(iv); if (k < units.length) units[k++].classList.add('on'); else { clearInterval(iv); finish(); } }, 520);
  }
}
async function writeLast(ink, signed) {
  await R.wait(400);
  const units = R.splitText(ink, ink.textContent, ink.lang === 'ar' ? 'word' : 'char');
  for (const u of units) { if (!u.isConnected) return; u.animate([{ opacity: 0, filter: 'blur(3px)' }, { opacity: 1, filter: 'blur(0)' }], { duration: 600, fill: 'forwards' }); await R.wait(ink.lang === 'ar' ? 160 : 38); }
  signed.classList.add('on');
  R.sound.pad([196, 246.94, 293.66], 6, 0.035);
}

function show() {
  if (single()) { render(Rt, cur); L.innerHTML = ''; } else { render(L, cur * 2); render(Rt, cur * 2 + 1); }
  R.$('#folio').textContent = `${cur + 1} / ${count()}`;
  R.$('#prev').disabled = cur === 0; R.$('#next').disabled = cur >= count() - 1;
}
async function turn(dir) {
  const next = cur + dir;
  if (busy || next < 0 || next >= count()) return;
  busy = true;
  R.sound.noise(0.5, 0.03, 1800);
  const leaf = R.el('div', { class: `leaf ${dir > 0 ? 'fwd' : 'back'}` });
  const front = R.el('div', { class: `face front page ${dir > 0 ? 'right' : 'left'}` }), back = R.el('div', { class: `face backside page ${dir > 0 ? 'left' : 'right'}` });
  const shade = R.el('div', { class: 'shade' });
  leaf.append(front, back, shade); book.append(leaf);
  const p = per();
  if (dir > 0) { render(front, single() ? cur : cur * 2 + 1, false); render(back, single() ? next : next * 2, false); if (!single()) render(Rt, next * 2 + 1); else render(Rt, next, false); }
  else { render(front, cur * 2, false); render(back, next * 2 + 1, false); render(L, next * 2); }
  const anim = leaf.animate([{ transform: 'rotateY(0deg)' }, { transform: `rotateY(${dir > 0 ? -180 : 180}deg)` }], { duration: 1150, easing: 'cubic-bezier(.45,.05,.25,1)' });
  shade.animate([{ background: 'rgba(0,0,0,0)' }, { background: 'rgba(40,25,10,.28)' }, { background: 'rgba(0,0,0,0)' }], { duration: 1150 });
  await anim.finished.catch(() => {});
  leaf.remove();
  cur = next; show(); busy = false;
  void p;
}
R.$('#next').addEventListener('click', () => turn(1));
R.$('#prev').addEventListener('click', () => turn(-1));
addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') turn(1); if (e.key === 'ArrowLeft') turn(-1); });
let sx = null;
addEventListener('pointerdown', (e) => { sx = e.clientX; });
addEventListener('pointerup', (e) => { if (sx != null && Math.abs(e.clientX - sx) > 70 && !e.target.closest('canvas')) turn(e.clientX < sx ? 1 : -1); sx = null; });
addEventListener('resize', () => { cur = Math.min(cur, count() - 1); show(); });
document.body.classList.add('scroll'); document.body.style.overflow = 'hidden';
R.sound.toggle();
show();

// passive readers: the book performs each page's gesture, then turns
let lastAct = performance.now();
addEventListener('pointerdown', () => { lastAct = performance.now(); });
addEventListener('pointermove', () => { lastAct = performance.now(); });
setInterval(() => {
  if ((performance.now() - lastAct) / 1000 < 10 || busy) return;
  const pg = [L, Rt].filter((x) => x.ghost && !x.classList.contains('done'));
  if (pg.length) pg.forEach((x) => x.ghost());
  else if ([L, Rt].every((x) => !x.className.match(/mode-/) || x.classList.contains('done'))) turn(1);
}, 3500);

const QA = new URLSearchParams(location.search).get('qa');
R.intro('veil', { title: `${R.SITE.title.en} · ${R.SITE.title.ar}`, min: QA ? 300 : 2000 }).then(() => {
  const h = R.hint(R.t(C.hint));
  addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { C.pages.forEach((p, i) => { done.add(`${i}-en`); done.add(`${i}-ar`); }); cur = count() - 2; show(); setTimeout(() => turn(1), 800); }
});
