// Shared runtime, copied into every site at build time so each destination
// is a self-contained, independently deployable folder. No dependencies.

export const SITE = window.__SITE__ || {};
export const ID = SITE.identity || { name: { ar: 'لينا' }, sender: { ar: 'سعود' }, signature: { ar: '' } };
export const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const coarse = matchMedia('(pointer: coarse)').matches;

// ------------------------------------------------------------------ url
// The film's QR codes carry art-control digits in the URL fragment. They mean
// nothing to the page, so remove them from the address bar on arrival.
export function cleanHash() {
  if (location.hash && /^#\d+$/.test(location.hash)) {
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ }
  }
}
cleanHash();

// ------------------------------------------------------------------ language
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
};
const savedLang = store.get('lang');
export let lang = SITE.lang === 'ar' ? 'ar' : SITE.lang === 'en' ? 'en'
  : (savedLang === 'ar' || savedLang === 'en') ? savedLang
  : ((navigator.language || '').startsWith('ar') ? 'ar' : 'en');
const langListeners = new Set();
export function setLang(l) {
  lang = l;
  store.set('lang', l);
  document.documentElement.lang = l;
  document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
  document.body.classList.toggle('is-ar', l === 'ar');
  langListeners.forEach((f) => f(l));
}
export const onLang = (f) => (langListeners.add(f), () => langListeners.delete(f));
export const t = (o) => (o == null ? '' : typeof o === 'string' ? fmt(o) : fmt(o[lang] ?? o.en ?? o.ar ?? ''));
export const fmt = (s) => String(s).replaceAll('{name}', ID.name[lang] || ID.name.ar || ID.name.en).replaceAll('{sender}', (ID.sender || {}).ar || 'سعود');
export const sender = () => (ID.sender || {}).ar || 'سعود';
// Arabic-Indic digits: 417 -> ٤١٧, 6.95 -> ٦٫٩٥
export const arNum = (n) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]).replace('.', '٫');
export const nameOf = (l = lang) => ID.name[l] || ID.name.ar || ID.name.en;

export function langSwitch(parent = document.body) {
  if (SITE.lang !== 'bi') return null;
  const b = el('button', { class: 'lang-switch', type: 'button', 'aria-label': 'Language / اللغة' });
  const paint = () => { b.innerHTML = lang === 'ar' ? '<span>EN</span>' : '<span lang="ar">ع</span>'; };
  paint();
  b.addEventListener('click', (e) => { e.stopPropagation(); setLang(lang === 'ar' ? 'en' : 'ar'); paint(); });
  parent.appendChild(b);
  return b;
}

// ------------------------------------------------------------------ math
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, k) => a + (b - a) * k;
export const smooth = (e0, e1, x) => { const k = clamp((x - e0) / (e1 - e0)); return k * k * (3 - 2 * k); };
export const ease = {
  inOut: (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2),
  out: (k) => 1 - Math.pow(1 - k, 3),
  in: (k) => k * k * k,
  outExpo: (k) => (k === 1 ? 1 : 1 - Math.pow(2, -10 * k)),
  outBack: (k) => { const c = 1.70158; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); },
  sine: (k) => 0.5 - 0.5 * Math.cos(Math.PI * k),
};
export const TAU = Math.PI * 2;

export function rng(seed = 1) {
  let a = seed >>> 0;
  const f = () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let q = Math.imul(a ^ (a >>> 15), 1 | a);
    q = (q + Math.imul(q ^ (q >>> 7), 61 | q)) ^ q;
    return ((q ^ (q >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * f());
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  f.sign = () => (f() < 0.5 ? -1 : 1);
  return f;
}

// compact 3D simplex noise (Gustavson), seeded
export function makeNoise(seed = 7) {
  const r = rng(seed);
  const p = new Uint8Array(512);
  const perm = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const g = [1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1];
  const F3 = 1 / 3, G3 = 1 / 6;
  function n3(x, y, z) {
    const s = (x + y + z) * F3;
    const i = Math.floor(x + s), j = Math.floor(y + s), k = Math.floor(z + s);
    const t0 = (i + j + k) * G3;
    const x0 = x - i + t0, y0 = y - j + t0, z0 = z - k + t0;
    let i1, j1, k1, i2, j2, k2;
    if (x0 >= y0) {
      if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; } else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; } else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; }
    } else if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; } else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; } else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
    const x1 = x0 - i1 + G3, y1 = y0 - j1 + G3, z1 = z0 - k1 + G3;
    const x2 = x0 - i2 + 2 * G3, y2 = y0 - j2 + 2 * G3, z2 = z0 - k2 + 2 * G3;
    const x3 = x0 - 1 + 3 * G3, y3 = y0 - 1 + 3 * G3, z3 = z0 - 1 + 3 * G3;
    const ii = i & 255, jj = j & 255, kk = k & 255;
    let n = 0;
    const c = (tx, ty, tz, gi) => {
      let tt = 0.6 - tx * tx - ty * ty - tz * tz;
      if (tt < 0) return 0;
      gi = (gi % 12) * 3; tt *= tt;
      return tt * tt * (g[gi] * tx + g[gi + 1] * ty + g[gi + 2] * tz);
    };
    n += c(x0, y0, z0, p[ii + p[jj + p[kk]]]);
    n += c(x1, y1, z1, p[ii + i1 + p[jj + j1 + p[kk + k1]]]);
    n += c(x2, y2, z2, p[ii + i2 + p[jj + j2 + p[kk + k2]]]);
    n += c(x3, y3, z3, p[ii + 1 + p[jj + 1 + p[kk + 1]]]);
    return 32 * n;
  }
  n3.fbm = (x, y, z, o = 4) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * n3(x * f, y * f, z * f); a *= 0.5; f *= 2; } return s; };
  return n3;
}
export const noise = makeNoise(SITE.seed || 7);

// ------------------------------------------------------------------ dom
export function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (k === 'html') n.innerHTML = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null) n.append(c.nodeType ? c : document.createTextNode(c));
  return n;
}
export const $ = (s, r = document) => r.querySelector(s);
// ?qa=reveal (automated tests only) compresses every pause so a test reaches the ending sooner
const QA_PACE = new URLSearchParams(location.search).get('qa') === 'reveal' ? 0.3 : 1;
export const wait = (ms) => new Promise((r) => setTimeout(r, ms * QA_PACE));

// ------------------------------------------------------------------ canvas
export function makeCanvas(parent = document.body, { dpr = Math.min(2, window.devicePixelRatio || 1), alpha = false, cls = 'stage', ctx: kind = '2d', glOptions } = {}) {
  const canvas = el('canvas', { class: cls });
  parent.prepend(canvas);
  const ctx = kind === '2d' ? canvas.getContext('2d', { alpha }) : canvas.getContext(kind, glOptions || { antialias: true, alpha });
  const S = { canvas, ctx, w: 0, h: 0, dpr, cbs: [] };
  const fit = () => {
    const r = canvas.getBoundingClientRect();
    S.w = Math.max(1, r.width); S.h = Math.max(1, r.height);
    canvas.width = Math.round(S.w * dpr); canvas.height = Math.round(S.h * dpr);
    if (kind === '2d') ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    S.cbs.forEach((f) => f(S.w, S.h));
  };
  S.onResize = (f) => { S.cbs.push(f); };
  new ResizeObserver(fit).observe(canvas);
  fit();
  return S;
}

// ------------------------------------------------------------------ input
export function pointer(target = window) {
  const P = { x: innerWidth / 2, y: innerHeight / 2, px: 0, py: 0, vx: 0, vy: 0, down: false, active: false,
    moved: 0, ghost: false, last: performance.now(), listeners: {} };
  const emit = (type, e) => (P.listeners[type] || []).forEach((f) => f(P, e));
  P.on = (type, f) => { (P.listeners[type] = P.listeners[type] || []).push(f); return P; };
  const pos = (e) => {
    const r = (target === window ? document.documentElement : target).getBoundingClientRect();
    const nx = e.clientX - (target === window ? 0 : r.left), ny = e.clientY - (target === window ? 0 : r.top);
    P.vx = nx - P.x; P.vy = ny - P.y; P.px = P.x; P.py = P.y; P.x = nx; P.y = ny;
    P.moved += Math.hypot(P.vx, P.vy); P.last = performance.now(); P.active = true; P.ghost = false;
  };
  target.addEventListener('pointerdown', (e) => { pos(e); P.down = true; emit('down', e); }, { passive: true });
  target.addEventListener('pointermove', (e) => { pos(e); emit('move', e); }, { passive: true });
  const up = (e) => { if (!P.down) return; P.down = false; P.last = performance.now(); emit('up', e); };
  target.addEventListener('pointerup', up, { passive: true });
  target.addEventListener('pointercancel', up, { passive: true });
  target.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { P.active = false; up(e); } }, { passive: true });
  P.idle = () => (performance.now() - P.last) / 1000;
  // a gentle "ghost hand" that plays the piece for visitors who only watch
  P.ghostStep = (t, w, h) => {
    P.ghost = true; P.active = true;
    const nx = w * (0.5 + 0.32 * Math.sin(t * 0.37) * Math.cos(t * 0.11));
    const ny = h * (0.5 + 0.26 * Math.sin(t * 0.29 + 1.3));
    P.vx = nx - P.x; P.vy = ny - P.y; P.px = P.x; P.py = P.y; P.x = nx; P.y = ny;
  };
  return P;
}

export function loop(fn) {
  let last = performance.now(), t = 0, run = true, id = 0;
  const step = (now) => {
    if (!run) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
    fn(dt, t);
    id = requestAnimationFrame(step);
  };
  id = requestAnimationFrame(step);
  document.addEventListener('visibilitychange', () => { last = performance.now(); });
  return () => { run = false; cancelAnimationFrame(id); };
}

// ------------------------------------------------------------------ text choreography
export function splitText(node, text, by = 'char') {
  node.textContent = '';
  const isAr = /[\u0600-\u06FF]/.test(text);
  // Arabic letters must stay joined: split Arabic by word, never by letter.
  const unit = isAr && by === 'char' ? 'word' : by;
  const out = [];
  for (const p of text.split(/(\s+)/)) {
    if (!p) continue;
    if (/^\s+$/.test(p)) { node.append(p); continue; }
    if (unit === 'word') { const s = el('span', { class: 'u' }, p); node.append(s); out.push(s); continue; }
    // letters of one word live in an unbreakable wrapper so lines never split a word
    const wrap = el('span', { class: 'w' });
    for (const ch of Array.from(p)) { const s = el('span', { class: 'u' }, ch); wrap.append(s); out.push(s); }
    node.append(wrap);
  }
  return out;
}

const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export async function reveal(node, text, style = 'rise', { delay = 0, stagger = null, duration = 900 } = {}) {
  node.classList.add('revealing');
  node.setAttribute('aria-live', 'polite');
  if (reduced) { node.textContent = text; node.style.opacity = 1; return; }
  await wait(delay);
  node.style.opacity = 1;
  if (style === 'scramble' && !/[؀-ۿ]/.test(text)) {
    const chars = Array.from(text);
    const total = 70 + chars.length * 1.2;
    for (let f = 0; f <= total; f++) {
      node.textContent = chars.map((c, i) => (c === ' ' ? ' ' : f > (i / chars.length) * total * 0.8 + 8 ? c : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join('');
      await wait(16);
    }
    node.textContent = text;
    return;
  }
  if (style === 'lines' || style === 'ink') {
    // whole lines appear one after another; Arabic letters stay joined
    node.textContent = '';
    const lines = String(text).split('\n');
    const isAr = /[\u0600-\u06FF]/.test(text);
    const spans = lines.map((ln) => { const sp = el('span', { class: 'ln' }, ln); node.append(sp); return sp; });
    const kf = style === 'ink'
      ? [{ clipPath: isAr ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)', opacity: 0.2 }, { clipPath: 'inset(0 0 0 0)', opacity: 1 }]
      : [{ opacity: 0, transform: 'translateY(0.5em)', filter: 'blur(6px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }];
    const per = style === 'ink' ? Math.max(900, duration * 1.4) : duration;
    const anims = spans.map((sp, i) => sp.animate(kf, { duration: per, delay: i * (stagger ?? (style === 'ink' ? per * 0.75 : 650)), easing: 'cubic-bezier(.3,.6,.2,1)', fill: 'both' }));
    if (style === 'ink' && lines.length === 1) node.classList.add('ink-one');
    await Promise.all(anims.map((a) => a.finished.catch(() => {})));
    return;
  }
  const by = style === 'type' ? 'char' : 'word';
  const units = splitText(node, text, by);
  const st = stagger ?? (style === 'type' ? 28 : 70);
  const frames = {
    type: [{ opacity: 0 }, { opacity: 1 }],
    blur: [{ opacity: 0, filter: 'blur(14px)', transform: 'scale(1.06)' }, { opacity: 1, filter: 'blur(0)', transform: 'none' }],
    mask: [{ clipPath: 'inset(0 0 100% 0)', transform: 'translateY(0.35em)' }, { clipPath: 'inset(0 0 0% 0)', transform: 'none' }],
    drift: [{ opacity: 0, transform: 'translate(var(--dx), var(--dy)) rotate(var(--dr))' }, { opacity: 1, transform: 'none' }],
    rise: [{ opacity: 0, transform: 'translateY(0.8em)' }, { opacity: 1, transform: 'none' }],
    scramble: [{ opacity: 0, letterSpacing: '0.4em' }, { opacity: 1, letterSpacing: 'normal' }],
  }[style] || [{ opacity: 0 }, { opacity: 1 }];
  const anims = units.map((u, i) => {
    u.style.display = 'inline-block';
    u.style.setProperty('--dx', `${(Math.random() - 0.5) * 120}px`);
    u.style.setProperty('--dy', `${(Math.random() - 0.5) * 80}px`);
    u.style.setProperty('--dr', `${(Math.random() - 0.5) * 30}deg`);
    return u.animate(frames, { duration: style === 'type' ? 260 : duration, delay: i * st, easing: 'cubic-bezier(.2,.7,.1,1)', fill: 'both' });
  });
  await Promise.all(anims.map((a) => a.finished.catch(() => {})));
}

// ------------------------------------------------------------------ intros
export function intro(style = 'line', { title = '', sub = '', min = 1600 } = {}) {
  const ov = el('div', { class: `intro intro-${style}` },
    el('div', { class: 'intro-mark' }), el('div', { class: 'intro-title' }, title), sub ? el('div', { class: 'intro-sub' }, sub) : null);
  document.body.appendChild(ov);
  if (style === 'count') {
    const m = ov.querySelector('.intro-mark');
    let n = 0;
    const iv = setInterval(() => { n = Math.min(100, n + Math.ceil(Math.random() * 9)); m.textContent = String(n).padStart(3, '0'); if (n >= 100) clearInterval(iv); }, 40);
  }
  const done = (async () => {
    await Promise.all([wait(reduced ? 200 : min), document.fonts ? document.fonts.ready : null]);
    ov.classList.add('out');
    await wait(reduced ? 50 : 1100);
    ov.remove();
  })();
  return done;
}

// ------------------------------------------------------------------ sound (original, synthesised)
export const sound = (() => {
  let ac = null, master = null, verb = null, on = store.get('sound') !== 'off';
  const ensure = () => {
    if (ac) return ac;
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ac = new C();
    master = ac.createGain(); master.gain.value = on ? 0.8 : 0; master.connect(ac.destination);
    // small synthetic reverb (decaying noise impulse)
    verb = ac.createConvolver();
    const len = ac.sampleRate * 2.6, buf = ac.createBuffer(2, len, ac.sampleRate);
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
    verb.buffer = buf;
    const wet = ac.createGain(); wet.gain.value = 0.32; verb.connect(wet); wet.connect(master);
    return ac;
  };
  const api = {
    get on() { return on; },
    unlock() { const a = ensure(); if (a && a.state === 'suspended') a.resume(); },
    set(v) { on = v; store.set('sound', v ? 'on' : 'off'); if (master) master.gain.setTargetAtTime(v ? 0.8 : 0, ac.currentTime, 0.1); },
    tone(freq, dur = 1.2, { type = 'sine', gain = 0.12, attack = 0.01, pan = 0, detune = 0, wet = true } = {}) {
      const a = ensure(); if (!a || !on || !Number.isFinite(freq) || freq <= 0) return;
      const t0 = a.currentTime, o = a.createOscillator(), g = a.createGain(), p = a.createStereoPanner ? a.createStereoPanner() : null;
      o.type = type; o.frequency.value = freq; o.detune.value = detune;
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(gain, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g);
      let out = g; if (p) { p.pan.value = pan; g.connect(p); out = p; }
      out.connect(master); if (wet) out.connect(verb);
      o.start(t0); o.stop(t0 + dur + 0.05);
    },
    bell(freq, opts = {}) { api.tone(freq, opts.dur || 2.4, { ...opts, type: 'sine', gain: (opts.gain || 0.1) }); api.tone(freq * 2.76, (opts.dur || 2.4) * 0.5, { ...opts, gain: (opts.gain || 0.1) * 0.25 }); api.tone(freq * 5.4, (opts.dur || 2.4) * 0.25, { ...opts, gain: (opts.gain || 0.1) * 0.08 }); },
    pad(freqs, dur = 4, gain = 0.04) { freqs.forEach((f, i) => api.tone(f, dur, { type: 'triangle', gain, attack: dur * 0.35, detune: (i % 2 ? 6 : -6), pan: (i / freqs.length - 0.5) })); },
    noise(dur = 0.4, gain = 0.05, freq = 1200) {
      const a = ensure(); if (!a || !on) return;
      const len = Math.floor(a.sampleRate * dur), b = a.createBuffer(1, len, a.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
      f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8; g.gain.value = gain;
      s.buffer = b; s.connect(f); f.connect(g); g.connect(master); g.connect(verb); s.start();
    },
    toggle(parent = document.body) {
      const b = el('button', { class: 'sound-toggle', type: 'button', 'aria-label': 'الصوت' });
      const paint = () => { b.classList.toggle('off', !on); b.innerHTML = '<i></i><i></i><i></i><i></i>'; };
      paint();
      b.addEventListener('click', (e) => { e.stopPropagation(); api.unlock(); api.set(!on); paint(); });
      parent.appendChild(b);
      return b;
    },
  };
  const first = () => { api.unlock(); window.removeEventListener('pointerdown', first); window.removeEventListener('keydown', first); };
  window.addEventListener('pointerdown', first); window.addEventListener('keydown', first);
  return api;
})();
// pentatonic helpers for melodic pieces
export const scale = (root = 220, steps = [0, 2, 4, 7, 9], octaves = 3) => {
  const out = []; for (let o = 0; o < octaves; o++) for (const s of steps) out.push(root * Math.pow(2, o + s / 12)); return out;
};

// ------------------------------------------------------------------ hint
export function hint(text, { parent = document.body, delay = 600 } = {}) {
  const h = el('div', { class: 'hint' }, text);
  parent.appendChild(h);
  setTimeout(() => h.classList.add('on'), delay);
  return { el: h, hide() { h.classList.remove('on'); h.classList.add('gone'); }, set(s) { h.textContent = s; } };
}

export function signature(parent = document.body) {
  const s = t(ID.signature);
  if (!s) return null;
  const n = el('div', { class: 'signature' }, s);
  parent.appendChild(n);
  return n;
}

// sample the pixels of a word: points for particles that assemble into text
export function textPoints(text, { font = '700 200px serif', step = 6, width = 1200, height = 360, dir = 'ltr' } = {}) {
  const c = document.createElement('canvas'); c.width = width; c.height = height;
  const x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, width, height);
  x.fillStyle = '#fff'; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = dir;
  x.fillText(text, width / 2, height / 2);
  const d = x.getImageData(0, 0, width, height).data, pts = [];
  for (let y = 0; y < height; y += step) for (let i = 0; i < width; i += step) if (d[(y * width + i) * 4] > 128) pts.push([(i - width / 2) / width, (y - height / 2) / width]);
  return pts;
}

document.documentElement.classList.add('js');
if (SITE.lang === 'ar' || (SITE.lang === 'bi' && lang === 'ar')) document.documentElement.dir = 'rtl';
document.addEventListener('DOMContentLoaded', () => document.body.classList.toggle('is-ar', lang === 'ar'));

// ------------------------------------------------------------------ colour
export function hexRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const rgba = (hex, a = 1) => { const [r, g, b] = hexRgb(hex); return `rgba(${r},${g},${b},${a})`; };
export function mixHex(a, b, k) {
  const A = hexRgb(a), B = hexRgb(b);
  return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * k)).join(',')})`;
}

// ------------------------------------------------------------------ signature
// Each experience signs off in its own words and place; this only fades it in.
export function signoff(afterEl, text, { delay = 500, cls = 'signoff' } = {}) {
  if (!text || !afterEl) return null;
  const n = el('div', { class: cls }, fmt(text));
  afterEl.after(n);
  n.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 0.88, transform: 'none' }], { duration: 1800, delay, fill: 'forwards' });
  return n;
}
