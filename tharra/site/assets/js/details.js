// Element details dialog: masses, isotopes, simplified diagram, sourced properties.
import { h, $, isoLabel, ltr, prefersReducedMotion, announce } from './util.js';
import {
  BY_Z, FAMILY, METAL_CLASS, PHASE, SAW_NOTES, SHELL_LETTERS, SOURCES, defaultIsotope, abundanceParts,
  halfLifeParts, sawParts, pubchemElementUrl, nistElementUrl,
} from './data.js';
import { atomDiagram } from './diagram.js';
import { ELEMENT_MATERIAL } from './lab-engine.js';

let dialog;
let returnFocus = null;
let hooks = {};
let animateAtom = false;
let animateNucleus = true; // gentle neutron drift while the dialog is open, unless reduced motion
let current = null;

/** Abundance / half-life with the numeric part isolated left-to-right. */
function abundanceNode(ab) {
  const p = abundanceParts(ab);
  return h('span', {}, ltr(p.num, 'num'), p.note ? ` (${p.note})` : '');
}
function halfLifeNode(hl, prefix = '') {
  const p = halfLifeParts(hl);
  return h('span', {}, prefix, ltr(p.num, 'num'), ` ${p.unit}`);
}

export function initDetails(opts) {
  hooks = opts;
  dialog = $('#element-dialog');
  dialog.addEventListener('close', () => {
    document.documentElement.classList.remove('has-modal');
    hooks.onClose?.(current?.z);
    if (returnFocus && document.contains(returnFocus)) returnFocus.focus();
    returnFocus = null;
    current = null;
  });
  // click on the backdrop closes
  dialog.addEventListener('click', (ev) => {
    if (ev.target === dialog) dialog.close();
  });
}

export function isOpen() {
  return dialog?.open;
}

export function openDetails(z, opener) {
  const e = BY_Z.get(z);
  if (!e) return;
  if (opener) returnFocus = opener;
  else if (!dialog.open) returnFocus = document.activeElement;
  current = { z, iso: defaultIsotope(e).a };
  render();
  if (!dialog.open) {
    dialog.classList.toggle('no-anim', prefersReducedMotion());
    dialog.showModal();
    document.documentElement.classList.add('has-modal');
  }
  $('#dlg-close').focus();
}

export function closeDetails() {
  if (dialog.open) dialog.close();
}

function row(label, value, note) {
  return h('div', { class: 'kv' }, h('dt', {}, label), h('dd', {}, value, note ? h('small', { class: 'src' }, note) : null));
}

function render() {
  const e = BY_Z.get(current.z);
  const iso = e.isotopes.find((i) => i.a === current.iso);
  const fam = FAMILY[e.family];
  const saw = sawParts(e);
  const body = $('#dlg-body');
  body.replaceChildren();
  dialog.className = `dialog fam-${e.family}`;

  $('#dlg-title').replaceChildren(e.ar, ' ', ltr(`(${e.sym})`, 'muted'));
  $('#dlg-prev').disabled = e.z === 1;
  $('#dlg-next').disabled = e.z === 118;

  // hero
  body.append(h('section', { class: 'hero' },
    h('div', { class: `bigtile fam-${e.family}`, 'aria-hidden': 'true' },
      h('span', { class: 't-z' }, String(e.z)), h('span', { class: 't-sym' }, e.sym), h('span', { class: 't-name' }, e.ar)),
    h('div', { class: 'hero-text' },
      h('p', { class: 'en-name', dir: 'ltr', lang: 'en' }, e.en),
      h('p', { class: 'badges' },
        h('span', { class: `badge fam-${e.family}` }, fam.ar),
        h('span', { class: `badge metal-${e.metal}` }, METAL_CLASS[e.metal]),
        e.radioactive ? h('span', { class: 'badge badge-rad' }, '☢ مشع — لا نظير مستقراً') : null,
        e.phase ? h('span', { class: 'badge' }, PHASE[e.phase], ' عند ', ltr('25 °C')) : h('span', { class: 'badge badge-muted' }, 'الحالة الفيزيائية غير معروفة')),
      e.metalNote ? h('p', { class: 'note' }, e.metalNote) : null,
      h('dl', { class: 'mini' },
        row('العدد الذري Z', ltr(String(e.z))),
        row('الدورة', ltr(String(e.period))),
        row('المجموعة', e.group ? ltr(String(e.group)) : 'سلسلة f (تُعرض أسفل الجدول)'),
        row('الكتلة (block)', ltr(e.block), e.blockNote)))));

  // masses: the four different quantities
  const massList = h('dl', { class: 'masses' },
    h('div', { class: 'mass-item', 'data-kind': 'saw' },
      h('dt', {}, 'الوزن الذري القياسي', h('span', { class: 'sym' }, ' Ar(E)')),
      h('dd', {}, saw
        ? [ltr(saw.main, 'num'), saw.abridged ? h('span', { class: 'sub' }, 'القيمة المختصرة: ', ltr(saw.abridged, 'num')) : null,
          h('small', { class: 'src' }, `بلا وحدة · ${saw.edition}${saw.edition === 'CIAAW 2024' ? ' (قيمة منقحة)' : ''}`),
          saw.notes.length ? h('small', { class: 'src' }, saw.notes.map((n) => SAW_NOTES[n]).join(' ')) : null]
        : [h('span', { class: 'na' }, 'غير مُعرَّف'), h('small', { class: 'src' }, 'لا يحدد IUPAC وزناً ذرياً قياسياً لهذا العنصر لعدم وجود تركيب نظيري طبيعي ثابت.')])),
    h('div', { class: 'mass-item', 'data-kind': 'molar' },
      h('dt', {}, 'الكتلة المولية التقريبية', h('span', { class: 'sym' }, ' M')),
      h('dd', {}, e.molar
        ? [ltr(`≈ ${e.saw.value} g/mol`, 'num'), h('small', { class: 'src' }, 'لعينة بتركيب نظيري طبيعي = الوزن الذري القياسي ', ltr('× 1 g/mol'), '.')]
        : [h('span', { class: 'na' }, 'غير متاحة'), h('small', { class: 'src' }, 'تعتمد على النظير؛ لا نستخدم العدد الكتلي بديلاً عنها.')])),
    h('div', { class: 'mass-item', 'data-kind': 'A' },
      h('dt', {}, 'العدد الكتلي للنظير المختار', h('span', { class: 'sym' }, ' A')),
      h('dd', {}, ltr(String(iso.a), 'num'), h('small', { class: 'src' }, 'عدد صحيح = بروتونات + نيوترونات.'))),
    h('div', { class: 'mass-item', 'data-kind': 'isomass' },
      h('dt', {}, 'الكتلة الذرية النسبية للنظير', h('span', { class: 'sym' }, ' Ar(ᴬX)')),
      h('dd', {}, ltr(iso.mass, 'num'), iso.massUnc ? h('span', { class: 'sub' }, ltr(`± ${iso.massUnc}`, 'num')) : null,
        h('small', { class: 'src' }, iso.exact ? '12 تماماً بتعريف وحدة الكتلة الذرية (u).' : `AME2020${iso.massSrc === 'mendeleev' ? ' (عبر mendeleev)' : ''}${iso.est ? ' · قيمة تقديرية (#) لا تستند كلياً إلى القياس' : ''}`))));

  body.append(h('section', { class: 'card' },
    h('h3', {}, 'الكتلة: أربع كميات مختلفة'),
    massList));

  // isotope selector
  const name = `iso-${e.z}`;
  const fieldset = h('fieldset', { class: 'isotopes' },
    h('legend', {}, 'اختر نظيراً'),
    e.isotopes.map((i) => {
      const id = `${name}-${i.a}`;
      const sub = i.natural && i.abund ? abundanceNode(i.abund) : i.hl ? halfLifeNode(i.hl, 'عمر النصف ') : 'مستقر';
      const input = h('input', { type: 'radio', name, id, value: String(i.a), checked: i.a === iso.a,
        onchange: () => { current.iso = i.a; render(); $(`#${id}`)?.focus(); announce(`تم اختيار ${e.ar}-${i.a}: ${i.n} نيوترون`); } });
      return h('div', { class: `iso-opt${i.radioactive ? ' is-rad' : ''}` }, input,
        h('label', { for: id },
          h('span', { class: 'iso-name' }, isoLabel(i.a, e.sym)),
          h('span', { class: 'iso-sub' }, sub),
          i.radioactive ? h('span', { class: 'iso-tag' }, '☢ مشع — للعرض فقط') : null));
    }),
    h('p', { class: 'hint' }, e.isotopes.some((i) => i.natural)
      ? 'النظائر الموجودة طبيعياً مع نسب وفرتها (CIAAW 2021)، وأطول النظائر المشعة الأخرى عمراً (NUBASE2020).'
      : 'لا نظائر مستقرة: تُعرض أطول النظائر عمراً وفق NUBASE2020؛ الاختيار الافتراضي هو الأطول عمراً، وقد تتداخل الفروق مع حدود عدم اليقين.'));

  const atomInfo = h('p', { class: 'atom-caption', id: 'atom-caption', 'aria-live': 'polite' },
    `توزيع الإلكترونات على الأغلفة: ${e.shells.join('، ')}. مرّر أو انتقل إلى غلاف لمعرفة عدده.`);
  const reduced = prefersReducedMotion();
  const nucMoving = animateNucleus && !reduced && iso.n > 0;
  const diagram = atomDiagram({
    element: e, isotope: iso, animate: animateAtom && !reduced, animateNucleus: nucMoving,
    onShellFocus: (i, count) => { atomInfo.textContent = `الغلاف ${i + 1} (${SHELL_LETTERS[i]}): ${count} إلكترون.`; },
  });
  const animBtn = h('button', {
    type: 'button', class: 'btn btn-small', 'aria-pressed': String(animateAtom && !prefersReducedMotion()),
    disabled: prefersReducedMotion(),
    onclick: () => { animateAtom = !animateAtom; render(); $('#atom-anim')?.focus(); },
    id: 'atom-anim',
  }, animateAtom && !prefersReducedMotion() ? 'إيقاف الحركة' : 'تحريك الإلكترونات');
  const nucBtn = iso.n > 0 ? h('button', {
    type: 'button', class: 'btn btn-small', id: 'nucleus-anim', 'aria-pressed': String(nucMoving), disabled: reduced,
    onclick: () => { animateNucleus = !animateNucleus; render(); $('#nucleus-anim')?.focus(); },
  }, nucMoving ? 'إيقاف حركة النيوترونات' : 'تحريك النيوترونات') : null;

  body.append(h('section', { class: 'card atom-card' },
    h('h3', {}, 'النظير والبنية'),
    h('div', { class: 'atom-layout' },
      h('div', {},
        fieldset,
        h('dl', { class: 'counts', 'data-testid': 'counts' },
          row('البروتونات', ltr(String(e.z), 'num p')),
          row('الإلكترونات (ذرة متعادلة)', ltr(String(e.z), 'num e')),
          row('النيوترونات', ltr(`N = A − Z = ${iso.a} − ${e.z} = ${iso.n}`, 'num n'))),
        h('dl', { class: 'mini' },
          iso.natural && iso.abund ? row('الوفرة الطبيعية', abundanceNode(iso.abund), 'CIAAW 2021') : row('الوفرة الطبيعية', 'غير موجود طبيعياً بنسبة مميزة'),
          row('الاستقرار', iso.hl ? halfLifeNode(iso.hl, 'مشع، عمر النصف ') : 'مستقر', iso.hl ? 'NUBASE2020' : null))),
      h('figure', { class: 'atom-fig' },
        diagram,
        h('figcaption', {},
          h('strong', {}, 'تمثيل تبسيطي — ليس بمقياس رسم. '),
          'الأغلفة ليست مدارات حقيقية ومواقع الإلكترونات رمزية؛ الإلكترونات في الواقع سحب احتمالية. عدد الإلكترونات في كل غلاف مأخوذ من الترتيب الإلكتروني للحالة الأرضية',
          e.econfStatus === 'nist' ? ' (NIST ASD).' : e.econfStatus === 'theoretical' ? ' (قيمة نظرية في NIST ASD).' : ' (متوقَّع نظرياً، غير مقيس).',
          ` النواة: ${e.z} بروتوناً و${iso.n} نيوتروناً للنظير المختار.`,
          nucMoving ? h('span', { class: 'motion-note', 'data-testid': 'nucleus-motion-note' }, ' اهتزاز النيوترونات توضيحي فقط؛ لا يمثّل مواقع أو مسارات حقيقية داخل النواة.') : null),
        atomInfo,
        h('div', { class: 'atom-controls' }, animBtn, nucBtn)))));

  // properties
  const ie = e.ie1
    ? [ltr(`${e.ie1.ev} eV${e.ie1.u ? ` ± ${e.ie1.u}` : ''}`, 'num'),
      h('small', { class: 'src' }, `NIST ASD${e.ie1.kind === 'theoretical' ? ' · قيمة نظرية' : e.ie1.kind === 'semi' ? ' · شبه تجريبية' : ''}`)]
    : h('span', { class: 'na' }, 'غير متاحة');
  const k2c = (k) => `${k} K (${(k - 273.15).toFixed(2)} °C)`;
  body.append(h('section', { class: 'card' },
    h('h3', {}, 'خصائص من مصادر موثقة'),
    h('dl', { class: 'props' },
      row('الترتيب الإلكتروني', ltr(e.econf, 'num'), e.econfStatus === 'nist' ? 'يتوافق مع NIST ASD' : e.econfStatus === 'theoretical' ? 'نظري (NIST ASD)' : 'متوقَّع'),
      row('طاقة التأين الأولى', ie),
      row('الكهرسلبية (باولنغ)', e.enPauling != null ? ltr(String(e.enPauling), 'num') : h('span', { class: 'na' }, 'غير متاحة'), e.enPauling != null ? 'CRC Handbook' : null),
      row('درجة الانصهار', e.mp ? ltr(k2c(e.mp), 'num') : h('span', { class: 'na' }, 'غير متاحة'), e.mp ? h('span', {}, 'CRC Handbook عند ', ltr('101.325 kPa')) : null),
      row('درجة الغليان', e.bp ? ltr(k2c(e.bp), 'num') : h('span', { class: 'na' }, 'غير متاحة'), e.bp ? 'CRC Handbook' : null),
      row(h('span', {}, 'الحالة عند ', ltr('25 °C'), ' و', ltr('1 atm')), e.phase ? PHASE[e.phase] : h('span', { class: 'na' }, 'غير معروفة'), e.phase ? 'مستنتجة من درجتي الانصهار والغليان' : 'لم يُحضَّر بكمية تكفي للقياس'))));

  // actions
  const labId = ELEMENT_MATERIAL.get(e.z);
  const actions = h('div', { class: 'actions' });
  if (e.radioactive) {
    actions.append(h('p', { class: 'lock', 'data-testid': 'rad-lock' }, '🔒 عنصر مشع: للعرض فقط، ولا يُضاف إلى التجارب.'));
  } else if (labId) {
    actions.append(h('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'add-to-lab', onclick: () => { dialog.close(); hooks.onAddToLab?.(labId); } }, 'أضف إلى «التجارب»'));
  } else {
    actions.append(h('p', { class: 'hint' }, 'هذا العنصر غير مدرج في كتالوج المختبر الآمن، لذا لا يمكن إضافته إلى التجارب.'));
  }
  actions.append(
    h('button', { type: 'button', class: 'btn', onclick: () => { dialog.close(); hooks.onCompare?.(e.z); } }, 'قارن بعنصر آخر'));
  body.append(h('section', { class: 'card' }, h('h3', {}, 'إجراءات'), actions,
    h('p', { class: 'links' }, 'مصادر لهذا العنصر: ',
      h('a', { href: pubchemElementUrl(e.z), target: '_blank', rel: 'noopener noreferrer' }, 'PubChem'), ' · ',
      h('a', { href: nistElementUrl(e.sym), target: '_blank', rel: 'noopener noreferrer' }, 'NIST'), ' · ',
      h('a', { href: SOURCES.iupac.url, target: '_blank', rel: 'noopener noreferrer' }, 'IUPAC'), ' · ',
      h('a', { href: '#sources' }, 'المنهجية'))));
}

export function stepDetails(delta) {
  if (!current) return;
  const z = Math.min(118, Math.max(1, current.z + delta));
  hooks.onNavigate?.(z);
  openDetails(z);
}
