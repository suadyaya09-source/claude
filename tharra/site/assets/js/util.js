// Small shared helpers: DOM building, Arabic text normalisation, number formatting.

/** Create an element: h('div', {class: 'x', onclick: fn}, child, 'text') */
export function h(tag, attrs = {}, ...children) {
  const svg = tag.startsWith('svg:');
  const el = svg
    ? document.createElementNS('http://www.w3.org/2000/svg', tag.slice(4))
    : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.setAttribute('class', v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'text') el.textContent = v;
    else if (k === 'vars') for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** Arabic-Indic / Persian digits -> ASCII digits; Arabic decimal separator -> '.' */
export function toAsciiDigits(s) {
  return String(s)
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[٫,]/g, '.')
    .replace(/٬/g, '');
}

/** Normalise Arabic for search: strip tashkeel/tatweel, unify alef/yaa/taa marbuta, drop leading ال. */
export function normalizeText(s) {
  let t = toAsciiDigits(String(s)).toLowerCase().trim();
  t = t
    .replace(/[ؐ-ًؚ-ٰٟۖ-ۭـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ');
  return t
    .split(' ')
    .map((w) => (w.length > 3 && w.startsWith('ال') ? w.slice(2) : w))
    .join(' ');
}

/** Parse a user-entered gram amount (accepts Arabic-Indic digits). Returns {ok, value, error}. */
export function parseGrams(raw, min, max) {
  const s = toAsciiDigits(String(raw ?? '')).trim();
  if (s === '') return { ok: false, error: 'أدخل كتلة بالغرام.' };
  if (!/^\d{1,4}(\.\d{1,3})?$|^\.\d{1,3}$/.test(s)) {
    return { ok: false, error: 'أدخل رقماً موجباً بثلاث منازل عشرية كحد أقصى (مثل 2.5).' };
  }
  const v = Number(s);
  if (!Number.isFinite(v)) return { ok: false, error: 'قيمة غير صالحة.' };
  if (v < min) return { ok: false, error: `أقل كمية مسموحة ${min} غ.` };
  if (v > max) return { ok: false, error: `أكبر كمية مسموحة ${max} غ.` };
  return { ok: true, value: v };
}

export function fmt(n, digits = 3) {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const v = Math.abs(n) < 0.5 * 10 ** -digits ? 0 : n;
  return v.toFixed(digits);
}

/** Significant-figure formatting for amounts of substance. */
export function fmtSig(n, sig = 4) {
  if (!Number.isFinite(n)) return '—';
  if (n === 0) return '0';
  const a = Math.abs(n);
  if (a >= 1e-3 && a < 1e5) {
    const dec = Math.max(0, sig - 1 - Math.floor(Math.log10(a)));
    return n.toFixed(dec);
  }
  return n.toExponential(sig - 1).replace('e', '×10^');
}

/** Decimal-string arithmetic for a fraction (e.g. '0.91754') shown as a percent without float noise. */
export function fractionToPercent(str) {
  const s = String(str);
  const dec = s.includes('.') ? s.split('.')[1].length : 0;
  const v = Number(s) * 100;
  return v.toFixed(Math.max(0, dec - 2));
}

const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
export const sup = (n) => String(n).replace(/\d/g, (d) => SUP[d]);

/** Isotope notation as a DOM fragment: <bdi dir=ltr><sup>A</sup>Sym</bdi> */
export function isoLabel(a, sym) {
  return h('bdi', { dir: 'ltr', class: 'iso-label' }, h('sup', {}, String(a)), sym);
}

export const ltr = (text, cls) => h('bdi', { dir: 'ltr', class: cls }, text);

export function prefersReducedMotion() {
  return (
    document.documentElement.classList.contains('reduce-motion') ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function announce(msg) {
  const live = document.getElementById('live');
  if (!live) return;
  live.textContent = '';
  // next frame so screen readers notice the change
  requestAnimationFrame(() => (live.textContent = msg));
}
