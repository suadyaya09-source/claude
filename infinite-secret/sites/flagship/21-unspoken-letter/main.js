// 21 — رسالةٌ لم تستطع الكلمات حملها
import * as R from './core.js';

const C = R.SITE.content;
const env = R.$('#env'), seal = R.$('#seal'), body = R.$('.sheet .body');
R.$('#seal span').textContent = R.sender().charAt(0);
// warm dust drifting in the lamp light
const dust = R.$('#dust'), dx = dust.getContext('2d');
const motes = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), s: Math.random() * 1.6 + 0.4, v: Math.random() * 0.01 + 0.003, p: Math.random() * 6 }));
const fit = () => { dust.width = innerWidth * Math.min(2, devicePixelRatio); dust.height = innerHeight * Math.min(2, devicePixelRatio); dx.setTransform(Math.min(2, devicePixelRatio), 0, 0, Math.min(2, devicePixelRatio), 0, 0); };
fit(); addEventListener('resize', fit);
let stage = 0, para = 0, busy = false;
async function open() {
  if (stage) return;
  stage = 1;
  seal.classList.add('broken');
  R.sound.noise(0.3, 0.06, 1500); R.sound.tone(196, 3, { gain: 0.05 });
  await R.wait(400); env.classList.add('open');
  await R.wait(1100); document.body.classList.add('risen');
  await R.wait(2300);
  const s = R.$('.salut'); s.textContent = C.salutation;
  s.animate([{ opacity: 0, clipPath: 'inset(0 0 0 100%)' }, { opacity: 1, clipPath: 'inset(0 0 0 0)' }], { duration: 1400, fill: 'forwards' });
  await R.wait(1000);
  stage = 2; document.body.classList.add('reading');
  next();
}
async function next() {
  if (busy || stage !== 2) return;
  busy = true;
  if (para < C.paragraphs.length) {
    const p = R.el('p'); body.append(p);
    R.sound.noise(0.8, 0.008, 4000);
    await R.reveal(p, C.paragraphs[para], 'ink', { duration: 1500 });
    body.scrollTo({ top: body.scrollHeight, behavior: 'smooth' });
    para++;
  } else {
    stage = 3; document.body.classList.remove('reading');
    const sig = R.$('.sig'); sig.textContent = C.signature;
    sig.animate([{ opacity: 0, clipPath: 'inset(0 0 0 100%)' }, { opacity: 1, clipPath: 'inset(0 0 0 0)' }], { duration: 1800, fill: 'forwards' });
    R.sound.pad([196, 246.94, 293.66, 392], 8, 0.04);
    await R.wait(2000);
    const ps = R.$('.ps'); ps.textContent = C.ps; ps.animate([{ opacity: 0 }, { opacity: 0.8 }], { duration: 1600, fill: 'forwards' });
  }
  busy = false;
}
seal.addEventListener('click', open);
R.$('#more').addEventListener('click', next);
R.sound.toggle();
const P = R.pointer(window);
let ghostT = 0;
R.loop((dt, t) => {
  dx.clearRect(0, 0, innerWidth, innerHeight);
  for (const m of motes) {
    m.y -= m.v * dt * 6; m.x += Math.sin(t * 0.4 + m.p) * 0.0004; if (m.y < -0.05) m.y = 1.05;
    const a = 0.25 + 0.25 * Math.sin(t + m.p);
    dx.fillStyle = `rgba(255,214,160,${a})`; dx.beginPath(); dx.arc(m.x * innerWidth, m.y * innerHeight * 0.7, m.s, 0, 7); dx.fill();
  }
  if (P.idle() > 7 && t - ghostT > (stage === 0 ? 2 : 4.5)) { ghostT = t; if (stage === 0) open(); else next(); }
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('veil', { title: R.SITE.title.ar, min: QA ? 300 : 2200 }).then(() => {
  const h = R.hint(C.hint);
  seal.addEventListener('click', () => h.set(C.next), { once: true });
  if (QA) { open().then(async () => { while (stage === 2) { await next(); await R.wait(200); } }); }
});
