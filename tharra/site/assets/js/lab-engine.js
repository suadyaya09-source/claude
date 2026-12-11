// «التجارب» engine. Pure functions, no DOM: unit-tested in tests/unit.test.mjs.
//
// Safety design:
//  * Only the curated CATALOG below can be put on the bench. Anything else is
//    rejected as "unknown" — never treated as safe, never simulated.
//  * Only exact matches of whole material sets in EXPERIMENTS are simulated.
//    There is no reaction prediction and no rule that combines materials.
//  * Radioactive / nuclear entries are read-only and always blocked.
//  * The catalog holds no hazardous materials, so no hazardous outcome exists
//    to model. The generic hazard state is a static UI demo (HAZARD_DEMO).
import { BY_SYM, BY_Z, ELEMENTS } from './data.js';
import { normalizeText } from './util.js';

export const MIN_GRAMS = 0.1;
export const MAX_GRAMS = 500;
export const MIN_ITEMS = 2;
export const MAX_ITEMS = 4;

/** Pure substances used by catalog materials and by products. counts = atoms per formula unit. */
export const SUBSTANCES = {
  citric: { ar: 'حمض الستريك', formula: 'C6H8O7', counts: { C: 6, H: 8, O: 7 } },
  bicarb: { ar: 'بيكربونات الصوديوم', formula: 'NaHCO3', counts: { Na: 1, H: 1, C: 1, O: 3 } },
  water: { ar: 'ماء', formula: 'H2O', counts: { H: 2, O: 1 } },
  acetic: { ar: 'حمض الأسيتيك', formula: 'CH3COOH', counts: { C: 2, H: 4, O: 2 } },
  caco3: { ar: 'كربونات الكالسيوم', formula: 'CaCO3', counts: { Ca: 1, C: 1, O: 3 } },
  nacl: { ar: 'كلوريد الصوديوم', formula: 'NaCl', counts: { Na: 1, Cl: 1 } },
  sucrose: { ar: 'سكروز', formula: 'C12H22O11', counts: { C: 12, H: 22, O: 11 } },
  sio2: { ar: 'ثاني أكسيد السيليكون', formula: 'SiO2', counts: { Si: 1, O: 2 } },
  Fe: { ar: 'حديد', formula: 'Fe', counts: { Fe: 1 } },
  Cu: { ar: 'نحاس', formula: 'Cu', counts: { Cu: 1 } },
  C: { ar: 'كربون (غرافيت)', formula: 'C', counts: { C: 1 } },
  co2: { ar: 'ثاني أكسيد الكربون', formula: 'CO2', counts: { C: 1, O: 2 }, gas: true },
  naCitrate: { ar: 'سترات الصوديوم', formula: 'Na3C6H5O7', counts: { Na: 3, C: 6, H: 5, O: 7 } },
  naAcetate: { ar: 'أسيتات الصوديوم', formula: 'CH3COONa', counts: { C: 2, H: 3, O: 2, Na: 1 } },
  caAcetate: { ar: 'أسيتات الكالسيوم', formula: 'Ca(CH3COO)2', counts: { Ca: 1, C: 4, H: 6, O: 4 } },
};

/** Molar mass from the standard atomic weights in the element data (abridged value for interval elements). */
export function molarMass(substanceId) {
  const s = SUBSTANCES[substanceId];
  let m = 0;
  for (const [sym, n] of Object.entries(s.counts)) m += n * BY_SYM.get(sym).molar;
  return m;
}

/** The curated, vetted catalog. Nothing else can be added. */
export const CATALOG = [
  { id: 'citric', kind: 'compound', ar: 'حمض الستريك (غذائي، مسحوق جاف)', short: 'حمض الستريك', substance: 'citric', color: '#f4efc9', desc: 'حمض عضوي ضعيف موجود في الليمون، يُستخدم في الطعام.' },
  { id: 'bicarb', kind: 'compound', ar: 'بيكربونات الصوديوم (صودا الخبز)', short: 'صودا الخبز', substance: 'bicarb', color: '#ffffff', desc: 'مسحوق أبيض يُستخدم في الخَبز.' },
  { id: 'vinegar', kind: 'mixture', ar: 'خل منزلي', short: 'خل', color: '#f7e7b6',
    parts: [{ substance: 'acetic', fraction: 0.05 }, { substance: 'water', fraction: 0.95 }],
    desc: 'مخلوط مائي. افتراض النموذج: 5٪ حمض أسيتيك و95٪ ماء بالكتلة.' },
  { id: 'water', kind: 'compound', ar: 'ماء', short: 'ماء', substance: 'water', color: '#8ecdf7', desc: 'مذيب شائع.' },
  { id: 'salt', kind: 'compound', ar: 'ملح الطعام', short: 'ملح', substance: 'nacl', color: '#f1f5f9', desc: 'كلوريد الصوديوم.' },
  { id: 'sugar', kind: 'compound', ar: 'سكر المائدة', short: 'سكر', substance: 'sucrose', color: '#fff7e6', desc: 'سكروز.' },
  { id: 'chalk', kind: 'compound', ar: 'كربونات الكالسيوم (طباشير)', short: 'طباشير', substance: 'caco3', color: '#e8e2d6', desc: 'المكوّن الرئيس للطباشير وقشر البيض.' },
  { id: 'sand', kind: 'compound', ar: 'رمل (ثاني أكسيد السيليكون)', short: 'رمل', substance: 'sio2', color: '#e0c48c', desc: 'لا يذوب في الماء.' },
  { id: 'Fe', kind: 'element', z: 26, ar: 'برادة حديد', short: 'حديد', substance: 'Fe', color: '#7b8794', desc: 'عنصر فلزي يجذبه المغناطيس.' },
  { id: 'Cu', kind: 'element', z: 29, ar: 'قطع نحاس', short: 'نحاس', substance: 'Cu', color: '#c87533', desc: 'عنصر فلزي.' },
  { id: 'C', kind: 'element', z: 6, ar: 'مسحوق غرافيت (كربون)', short: 'غرافيت', substance: 'C', color: '#3b3f46', desc: 'شكل من أشكال الكربون لا يذوب في الماء.' },
];
export const CATALOG_BY_ID = new Map(CATALOG.map((m) => [m.id, m]));

/** Element atomic numbers that have a catalog entry (for "add from element card"). */
export const ELEMENT_MATERIAL = new Map(CATALOG.filter((m) => m.kind === 'element').map((m) => [m.z, m.id]));

/** Radioactive items shown read-only in the lab. They can never be added. */
export const LOCKED = [43, 84, 88, 90, 92, 94].map((z) => BY_Z.get(z));

export function isRadioactiveElement(z) {
  const e = BY_Z.get(z);
  return !!e && e.radioactive;
}

/**
 * Vetted allowlist. A run is simulated only when the bench holds exactly one
 * of these sets of material ids (order ignored, nothing more, nothing less).
 */
export const EXPERIMENTS = [
  {
    key: ['bicarb', 'citric', 'water'], type: 'reaction', id: 'citric-bicarb',
    title: 'حمض الستريك + بيكربونات الصوديوم في الماء',
    reactants: [{ s: 'citric', coef: 1 }, { s: 'bicarb', coef: 3 }],
    products: [{ s: 'naCitrate', coef: 1 }, { s: 'water', coef: 3 }, { s: 'co2', coef: 3 }],
    liquid: '#cfe8ff', productColor: '#e9f4ff',
    explain: 'تفاعل حمض مع كربونات هيدروجينية: يتكوّن ملح (سترات الصوديوم) وماء وغاز ثاني أكسيد الكربون الذي يظهر فقاعات. الماء هنا وسط يذوب فيه الحمض والبيكربونات.',
  },
  {
    key: ['bicarb', 'vinegar'], type: 'reaction', id: 'vinegar-bicarb',
    title: 'خل منزلي + بيكربونات الصوديوم',
    reactants: [{ s: 'acetic', coef: 1 }, { s: 'bicarb', coef: 1 }],
    products: [{ s: 'naAcetate', coef: 1 }, { s: 'water', coef: 1 }, { s: 'co2', coef: 1 }],
    liquid: '#f7ecc8', productColor: '#fbf4dc',
    explain: 'حمض الأسيتيك في الخل يتفاعل مع البيكربونات فيتكوّن أسيتات الصوديوم وماء وغاز ثاني أكسيد الكربون.',
  },
  {
    key: ['chalk', 'vinegar'], type: 'reaction', id: 'vinegar-chalk',
    title: 'خل منزلي + كربونات الكالسيوم',
    reactants: [{ s: 'acetic', coef: 2 }, { s: 'caco3', coef: 1 }],
    products: [{ s: 'caAcetate', coef: 1 }, { s: 'water', coef: 1 }, { s: 'co2', coef: 1 }],
    liquid: '#f7ecc8', productColor: '#f6f0dd',
    explain: 'حمض الأسيتيك يتفاعل مع كربونات الكالسيوم فيتكوّن أسيتات الكالسيوم وماء وغاز ثاني أكسيد الكربون.',
  },
  {
    key: ['bicarb', 'citric'], type: 'physical', id: 'dry-fizz', mode: 'dry',
    title: 'حمض الستريك + بيكربونات الصوديوم (جافّان)',
    explain: 'مسحوقان جافان يختلطان دون تفاعل ملحوظ في هذا النموذج؛ التفاعل يحتاج إلى ماء ليبدأ، ولهذا تُحفظ أقراص الفوران جافة. أضف الماء لرؤية التفاعل.',
  },
  {
    key: ['salt', 'water'], type: 'physical', id: 'salt-water', mode: 'dissolve', liquid: '#bfe3fb',
    title: 'ملح الطعام + ماء',
    explain: 'يذوب الملح في الماء ويتوزع بين جزيئاته؛ لا تتكوّن مادة جديدة في هذا النموذج، ويمكن استرجاع الملح بالتبخير. لا يحسب النموذج حدّ الإشباع.',
  },
  {
    key: ['sugar', 'water'], type: 'physical', id: 'sugar-water', mode: 'dissolve', liquid: '#cfe6f7',
    title: 'سكر + ماء',
    explain: 'يذوب السكر في الماء فيتكوّن محلول؛ جزيئات السكروز تبقى كما هي. لا يحسب النموذج حدّ الإشباع.',
  },
  {
    key: ['vinegar', 'water'], type: 'physical', id: 'dilute', mode: 'dissolve', liquid: '#e9eed6',
    title: 'خل + ماء',
    explain: 'تخفيف: يزداد الماء فتقل نسبة حمض الأسيتيك، ولا يحدث تفاعل كيميائي.',
  },
  {
    key: ['salt', 'sugar'], type: 'physical', id: 'salt-sugar', mode: 'dry',
    title: 'ملح + سكر',
    explain: 'خليط صلب جاف؛ كل مادة تحتفظ بخواصها.',
  },
  {
    key: ['sand', 'water'], type: 'physical', id: 'sand-water', mode: 'settle', liquid: '#a9d4f2',
    title: 'رمل + ماء',
    explain: 'الرمل لا يذوب في الماء؛ يترسب في القاع ويمكن فصله بالترشيح.',
  },
  {
    key: ['chalk', 'water'], type: 'physical', id: 'chalk-water', mode: 'settle', liquid: '#c9def0',
    title: 'كربونات الكالسيوم + ماء',
    explain: 'كربونات الكالسيوم شحيحة الذوبان جداً في الماء؛ معظمها يترسب ويمكن فصله بالترشيح.',
  },
  {
    key: ['salt', 'sand', 'water'], type: 'physical', id: 'salt-sand-water', mode: 'dissolve-settle', liquid: '#b9dcf5',
    title: 'ملح + رمل + ماء',
    explain: 'يذوب الملح ويترسب الرمل؛ يُفصل الرمل بالترشيح ثم يُسترجع الملح بتبخير الماء. كلها تغيرات فيزيائية.',
  },
  {
    key: ['Fe', 'sand'], type: 'physical', id: 'iron-sand', mode: 'dry', magnet: true,
    title: 'برادة حديد + رمل',
    explain: 'خليط جاف؛ يمكن فصل الحديد بمغناطيس لأنه يحتفظ بخواصه المغناطيسية.',
  },
  {
    key: ['Fe', 'salt'], type: 'physical', id: 'iron-salt', mode: 'dry', magnet: true,
    title: 'برادة حديد + ملح',
    explain: 'خليط جاف؛ يمكن فصل الحديد بمغناطيس.',
  },
  {
    key: ['Cu', 'water'], type: 'none', id: 'copper-water', mode: 'settle', liquid: '#a9d4f2',
    title: 'نحاس + ماء',
    explain: 'لا يحدث تفاعل ملحوظ بين النحاس والماء في درجة حرارة الغرفة؛ يبقى النحاس في القاع.',
  },
  {
    key: ['C', 'water'], type: 'none', id: 'graphite-water', mode: 'settle', liquid: '#a9d4f2',
    title: 'غرافيت + ماء',
    explain: 'لا يحدث تفاعل؛ الغرافيت لا يذوب في الماء.',
  },
];

const keyOf = (ids) => [...ids].sort().join('+');
const EXP_BY_KEY = new Map(EXPERIMENTS.map((x) => [keyOf(x.key), x]));

/** Example presets shown in the UI (one deliberately unavailable). */
export const PRESETS = [
  { label: 'حمض الستريك + صودا الخبز + ماء', items: [['citric', 2], ['bicarb', 2], ['water', 100]] },
  { label: 'خل + صودا الخبز', items: [['vinegar', 120], ['bicarb', 5]] },
  { label: 'خل + طباشير', items: [['vinegar', 100], ['chalk', 2]] },
  { label: 'ملح + رمل + ماء', items: [['salt', 5], ['sand', 10], ['water', 100]] },
  { label: 'نحاس + ماء', items: [['Cu', 10], ['water', 50]] },
  { label: 'حديد + حمض الستريك (غير متاحة)', items: [['Fe', 5], ['citric', 5]] },
];

/**
 * Classify free text typed into "add another material".
 * Returns {kind: 'catalog', id} | {kind: 'radioactive', element} | {kind: 'not-in-catalog', element?} | {kind: 'unknown'}
 * It never guesses at chemistry; it only recognises catalog names and element names.
 */
export function classifyFreeText(text) {
  const q = normalizeText(text);
  if (!q) return { kind: 'empty' };
  for (const m of CATALOG) {
    const names = [m.ar, m.short, SUBSTANCES[m.substance]?.ar].filter(Boolean).map(normalizeText);
    if (names.some((n) => n === q)) return { kind: 'catalog', id: m.id };
  }
  const el = ELEMENTS.find(
    (e) => normalizeText(e.ar) === q || e.en.toLowerCase() === q || e.sym.toLowerCase() === q ||
      e.alt.some((a) => normalizeText(a) === q),
  );
  if (el) {
    if (el.radioactive) return { kind: 'radioactive', element: el };
    const id = ELEMENT_MATERIAL.get(el.z);
    if (id) return { kind: 'catalog', id };
    return { kind: 'not-in-catalog', element: el };
  }
  return { kind: 'unknown' };
}

/**
 * Evaluate a bench. items: [{id, grams}] (grams already parsed numbers).
 * Returns one of:
 *  {status: 'invalid', errors}
 *  {status: 'blocked-radioactive'} | {status: 'unknown-material', ids}
 *  {status: 'unavailable', key}
 *  {status: 'ok', experiment, type, ...computed}
 */
export function evaluate(items) {
  const errors = [];
  if (!Array.isArray(items) || items.length < MIN_ITEMS) errors.push(`أضف مادتين على الأقل.`);
  if (items.length > MAX_ITEMS) errors.push(`الحد الأقصى ${MAX_ITEMS} مواد.`);
  const ids = items.map((i) => i.id);
  if (new Set(ids).size !== ids.length) errors.push('لا تكرر المادة نفسها.');
  for (const it of items) {
    if (typeof it.id === 'string' && /^z:\d+$/.test(it.id) && isRadioactiveElement(Number(it.id.slice(2)))) {
      return { status: 'blocked-radioactive' };
    }
  }
  const unknown = ids.filter((id) => !CATALOG_BY_ID.has(id));
  if (unknown.length) return { status: 'unknown-material', ids: unknown };
  for (const it of items) {
    if (!Number.isFinite(it.grams) || it.grams < MIN_GRAMS || it.grams > MAX_GRAMS) {
      errors.push(`كمية ${CATALOG_BY_ID.get(it.id).short} خارج المدى المسموح (${MIN_GRAMS}–${MAX_GRAMS} غ).`);
    }
  }
  if (errors.length) return { status: 'invalid', errors };

  const exp = EXP_BY_KEY.get(keyOf(ids));
  if (!exp) return { status: 'unavailable', key: keyOf(ids) };

  // Expand materials into pure-substance masses
  const inputs = items.map((it) => {
    const mat = CATALOG_BY_ID.get(it.id);
    const parts = mat.parts || [{ substance: mat.substance, fraction: 1 }];
    return { id: it.id, grams: it.grams, mat, parts: parts.map((p) => ({ s: p.substance, g: it.grams * p.fraction })) };
  });
  const totalBefore = items.reduce((a, b) => a + b.grams, 0);

  if (exp.type !== 'reaction') {
    return { status: 'ok', experiment: exp, type: exp.type, inputs, totalBefore, totalAfter: totalBefore, gasLost: 0, inBeaker: totalBefore };
  }

  // Reaction: available grams of each substance
  const avail = {};
  for (const inp of inputs) for (const p of inp.parts) avail[p.s] = (avail[p.s] || 0) + p.g;

  const rx = exp.reactants.map((r) => {
    const M = molarMass(r.s);
    const g = avail[r.s] || 0;
    const n = g / M;
    return { ...r, M, grams: g, mol: n, extent: n / r.coef };
  });
  const minExtent = Math.min(...rx.map((r) => r.extent));
  const maxExtent = Math.max(...rx.map((r) => r.extent));
  const stoichiometric = (maxExtent - minExtent) / maxExtent < 1e-9;
  const xi = minExtent;
  const limiting = stoichiometric ? null : rx.find((r) => r.extent === minExtent).s;
  for (const r of rx) {
    r.used = xi * r.coef * r.M;
    // the limiting reactant is consumed completely (avoid float dust like 5e-17 g)
    r.left = stoichiometric || r.s === limiting ? 0 : Math.max(0, r.grams - r.used);
  }
  const products = exp.products.map((p) => {
    const M = molarMass(p.s);
    return { ...p, M, mol: xi * p.coef, grams: xi * p.coef * M, gas: !!SUBSTANCES[p.s].gas };
  });
  // Substances present that are not reactants (e.g. solvent water) pass through unchanged
  const reactantIds = new Set(exp.reactants.map((r) => r.s));
  const unchanged = Object.entries(avail)
    .filter(([s]) => !reactantIds.has(s))
    .map(([s, g]) => ({ s, grams: g }));

  const leftovers = rx.filter((r) => r.left > 0).map((r) => ({ s: r.s, grams: r.left }));
  // excess smaller than half the input resolution (0.001 g): stoichiometric within input precision
  const nearStoichiometric = stoichiometric || leftovers.every((l) => l.grams < 0.0005);
  const productMass = products.reduce((a, p) => a + p.grams, 0);
  const leftMass = leftovers.reduce((a, l) => a + l.grams, 0);
  const unchangedMass = unchanged.reduce((a, u) => a + u.grams, 0);
  const totalAfter = productMass + leftMass + unchangedMass;
  const gasLost = products.filter((p) => p.gas).reduce((a, p) => a + p.grams, 0);

  // For teaching: grams of each reactant needed to consume all of the others
  const needed = rx.map((r) => {
    const others = rx.filter((o) => o !== r);
    const ext = Math.min(...others.map((o) => o.extent));
    return { s: r.s, grams: ext * r.coef * r.M };
  });

  return {
    status: 'ok', experiment: exp, type: 'reaction', inputs, totalBefore, totalAfter,
    gasLost, inBeaker: totalAfter - gasLost, reactants: rx, products, leftovers, unchanged,
    limiting, stoichiometric, nearStoichiometric, extent: xi, needed,
  };
}

/** Pretty chemical formula with Unicode subscripts. */
export function prettyFormula(f) {
  return f.replace(/(\d+)/g, (d) => d.replace(/\d/g, (c) => '₀₁₂₃₄₅₆₇₈₉'[c]));
}

export function equationText(exp) {
  const side = (arr) => arr.map((t) => `${t.coef > 1 ? t.coef + ' ' : ''}${prettyFormula(SUBSTANCES[t.s].formula)}`).join(' + ');
  return `${side(exp.reactants)} → ${side(exp.products)}`;
}

/** Check an equation is balanced (atoms per element equal on both sides). */
export function isBalanced(exp) {
  const count = (arr) => {
    const c = {};
    for (const t of arr) for (const [el, n] of Object.entries(SUBSTANCES[t.s].counts)) c[el] = (c[el] || 0) + n * t.coef;
    return c;
  };
  const a = count(exp.reactants);
  const b = count(exp.products);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => a[k] === b[k]);
}

/** Static content of the generic hazard demo state. Not linked to any material. */
export const HAZARD_DEMO = {
  title: 'خطأ: خطر انفجار',
  body: 'هذه معاينة ثابتة لشكل رسالة التحذير في الواجهة فقط. لا ترتبط بأي مواد أو كميات أو تفاعل، ولا يحتوي الكتالوج على مواد خطرة، ولا يحاكي التطبيق سلوك أي خليط خطر.',
};
