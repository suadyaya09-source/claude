// Compare two elements side by side.
import { h, $, ltr, announce } from './util.js';
import { ELEMENTS, BY_Z, FAMILY, METAL_CLASS, PHASE, defaultIsotope } from './data.js';

const sel = { a: 26, b: 29 };
let onChange = () => {};

function option(e) {
  return h('option', { value: String(e.z) }, `${e.z} — ${e.sym} — ${e.ar}`);
}

export function initCompare(root, { onSelect }) {
  onChange = onSelect;
  const mk = (key, label) => {
    const s = h('select', { id: `cmp-${key}`, onchange: (ev) => { sel[key] = Number(ev.target.value); render(); onChange(sel.a, sel.b); } }, ELEMENTS.map(option));
    return h('div', { class: 'cmp-pick' }, h('label', { for: `cmp-${key}`, class: 'label' }, label), s);
  };
  root.append(
    h('div', { class: 'cmp-controls' }, mk('a', 'العنصر الأول'),
      h('button', { type: 'button', class: 'btn', id: 'cmp-swap', 'aria-label': 'بدّل العنصرين', onclick: () => { [sel.a, sel.b] = [sel.b, sel.a]; render(); onChange(sel.a, sel.b); announce('تم التبديل.'); } }, '⇄ تبديل'),
      mk('b', 'العنصر الثاني')),
    h('div', { id: 'cmp-out' }));
  render();
}

export function setCompare(a, b) {
  if (BY_Z.has(a)) sel.a = a;
  if (BY_Z.has(b)) sel.b = b;
  render();
}

export function compareWith(z) {
  if (z === sel.a) return;
  sel.b = sel.a;
  sel.a = z;
  render();
}

export const getCompare = () => ({ ...sel });

function bar(value, max, cls) {
  if (value == null) return null;
  const pct = Math.max(2, Math.min(100, (value / max) * 100));
  return h('span', { class: `bar ${cls}`, 'aria-hidden': 'true', vars: { '--w': `${pct}%` } });
}

function render() {
  const out = $('#cmp-out');
  if (!out) return;
  $('#cmp-a').value = String(sel.a);
  $('#cmp-b').value = String(sel.b);
  const A = BY_Z.get(sel.a);
  const B = BY_Z.get(sel.b);
  const maxIE = Math.max(...ELEMENTS.map((e) => e.ie1?.ev || 0));
  const rows = [
    ['الاسم', (e) => [e.ar, ' ', ltr(`(${e.en})`, 'muted')]],
    ['الرمز', (e) => ltr(e.sym, 'num')],
    ['العدد الذري (البروتونات)', (e) => ltr(String(e.z), 'num')],
    ['الوزن الذري القياسي', (e) => (e.saw ? ltr(e.saw.interval ? `${e.saw.value} [${e.saw.interval.join(', ')}]` : `${e.saw.value} ± ${e.saw.unc}`, 'num') : h('span', { class: 'na' }, 'غير مُعرَّف'))],
    ['النظير الافتراضي (A، النيوترونات)', (e) => { const i = defaultIsotope(e); return ltr(`${e.sym}-${i.a} · N = ${i.n}`, 'num'); }],
    ['العائلة', (e) => FAMILY[e.family].ar],
    ['التصنيف', (e) => METAL_CLASS[e.metal]],
    ['الدورة / المجموعة', (e) => `${e.period} / ${e.group ?? 'سلسلة f'}`],
    [h('span', {}, 'الحالة عند ', ltr('25 °C')), (e) => (e.phase ? PHASE[e.phase] : h('span', { class: 'na' }, 'غير معروفة'))],
    ['الأغلفة الإلكترونية', (e) => ltr(e.shells.join(', '), 'num')],
    ['طاقة التأين الأولى', (e) => (e.ie1 ? [ltr(`${e.ie1.ev.toFixed(3)} eV`, 'num'), bar(e.ie1.ev, maxIE, 'bar-ie')] : h('span', { class: 'na' }, 'غير متاحة'))],
    ['الكهرسلبية (باولنغ)', (e) => (e.enPauling != null ? [ltr(String(e.enPauling), 'num'), bar(e.enPauling, 4, 'bar-en')] : h('span', { class: 'na' }, 'غير متاحة'))],
    ['درجة الانصهار', (e) => (e.mp ? ltr(`${e.mp} K`, 'num') : h('span', { class: 'na' }, 'غير متاحة'))],
    ['مشع؟', (e) => (e.radioactive ? 'نعم ☢' : 'لا (له نظير مستقر)')],
  ];
  const table = h('table', { class: 'data cmp-table', 'data-testid': 'compare-table' },
    h('caption', {}, `مقارنة ${A.ar} و${B.ar}`),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'الخاصية'),
      h('th', { scope: 'col', class: `fam-${A.family} cmp-head` }, A.ar), h('th', { scope: 'col', class: `fam-${B.family} cmp-head` }, B.ar))),
    h('tbody', {}, rows.map(([label, f]) => h('tr', {}, h('th', { scope: 'row' }, label), h('td', {}, f(A)), h('td', {}, f(B))))));
  const dz = B.z - A.z;
  const summary = h('p', { class: 'cmp-summary' },
    `الفرق في العدد الذري: ${Math.abs(dz)}. `,
    A.saw && B.saw ? `الفرق في الوزن الذري القياسي المختصر ≈ ${Math.abs(Number(B.saw.value) - Number(A.saw.value)).toFixed(3)}. ` : 'أحد العنصرين بلا وزن ذري قياسي، فلا يُحسب فرق الكتلة. ',
    A.period === B.period ? 'في الدورة نفسها. ' : '', A.group && A.group === B.group ? 'في المجموعة نفسها، لذا يتشابهان في عدد إلكترونات الغلاف الخارجي غالباً.' : '');
  out.replaceChildren(summary, h('div', { class: 'table-scroll' }, table));
}
