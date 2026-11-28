// 30 — لو كنّا نسولف الحين: a small conversation Saud wrote in advance
import * as R from './core.js';

const C = R.SITE.content;
R.$('.who').textContent = R.sender();
R.$('.ava').textContent = R.sender().charAt(0);
const thread = R.$('#thread'), choices = R.$('#choices');
// soft city bokeh
const cv = R.$('#bokeh'), cx = cv.getContext('2d');
const dots = Array.from({ length: 34 }, () => ({ x: Math.random(), y: 0.45 + Math.random() * 0.6, r: 8 + Math.random() * 34, c: Math.random() < 0.5 ? '255,184,107' : '150,170,255', p: Math.random() * 6 }));
const fit = () => { cv.width = innerWidth; cv.height = innerHeight; };
fit(); addEventListener('resize', fit);
const add = (cls, text) => { const b = R.el('div', { class: `b ${cls}` }, text); thread.append(b); thread.scrollTo({ top: thread.scrollHeight, behavior: 'smooth' }); return b; };
async function typing(ms) {
  const t = R.el('div', { class: 'b s typing' }, R.el('i'), R.el('i'), R.el('i')); thread.append(t); thread.scrollTo({ top: thread.scrollHeight, behavior: 'smooth' });
  await R.wait(ms); t.remove();
}
let auto = false;
async function play() {
  for (const step of C.chat) {
    if (step.from === 's') {
      await typing(Math.min(2400, 600 + step.text.length * 22));
      add('s', step.text); R.sound.tone(880, 0.12, { gain: 0.03, wet: false });
      await R.wait(500);
    } else if (step.choices) {
      const pick = await new Promise((resolve) => {
        choices.innerHTML = '';
        step.choices.forEach((c, i) => { const b = R.el('button', { class: 'chip', type: 'button' }, c); b.addEventListener('click', () => resolve(i)); choices.append(b); });
        if (auto) setTimeout(() => resolve(Math.floor(Math.random() * step.choices.length)), 2600);
      });
      choices.innerHTML = '';
      add('l', step.choices[pick]); R.sound.tone(660, 0.12, { gain: 0.03, wet: false });
      await R.wait(400);
      await typing(1100);
      add('s', step.replies[pick]);
      await R.wait(600);
    }
  }
  await R.wait(900);
  add('end', C.end);
  R.signoff(thread.lastChild, C.signature, { cls: 'b end' });
  R.sound.pad([261.63, 329.63, 392], 6, 0.035);
}
R.sound.toggle();
const P = R.pointer(window);
R.loop((dt, t) => {
  if (P.idle() > 9) auto = true;
  cx.clearRect(0, 0, cv.width, cv.height);
  for (const d of dots) {
    const a = 0.06 + 0.05 * Math.sin(t * 0.5 + d.p);
    const g = cx.createRadialGradient(d.x * cv.width, d.y * cv.height, 0, d.x * cv.width, d.y * cv.height, d.r);
    g.addColorStop(0, `rgba(${d.c},${a * 2})`); g.addColorStop(1, `rgba(${d.c},0)`); cx.fillStyle = g;
    cx.fillRect(d.x * cv.width - d.r, d.y * cv.height - d.r, d.r * 2, d.r * 2);
  }
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('dot', { title: R.SITE.title.ar, min: QA ? 300 : 1800 }).then(() => { if (QA) auto = true; play(); });
