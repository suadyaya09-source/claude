// Labels and formatters on top of the generated element data.
import { ELEMENTS } from '../../data/elements.js';
import { normalizeText, toAsciiDigits, fractionToPercent } from './util.js';

export { ELEMENTS };
export const BY_Z = new Map(ELEMENTS.map((e) => [e.z, e]));
export const BY_SYM = new Map(ELEMENTS.map((e) => [e.sym, e]));

export const FAMILIES = [
  { id: 'alkali', ar: 'فلزات قلوية', en: 'Alkali metals' },
  { id: 'alkaline', ar: 'فلزات قلوية ترابية', en: 'Alkaline-earth metals' },
  { id: 'transition', ar: 'فلزات انتقالية', en: 'Transition metals' },
  { id: 'post', ar: 'فلزات بعد انتقالية', en: 'Post-transition metals' },
  { id: 'metalloid', ar: 'أشباه فلزات', en: 'Metalloids' },
  { id: 'nonmetal', ar: 'لافلزات نشطة', en: 'Reactive nonmetals' },
  { id: 'halogen', ar: 'هالوجينات', en: 'Halogens' },
  { id: 'noble', ar: 'غازات نبيلة', en: 'Noble gases' },
  { id: 'lanthanide', ar: 'لانثانيدات', en: 'Lanthanoids' },
  { id: 'actinide', ar: 'أكتينيدات', en: 'Actinoids' },
  { id: 'unknown', ar: 'خواص غير معروفة', en: 'Unknown properties' },
];
export const FAMILY = Object.fromEntries(FAMILIES.map((f) => [f.id, f]));

export const METAL_CLASS = {
  metal: 'فلز',
  nonmetal: 'لافلز',
  metalloid: 'شبه فلز',
  uncertain: 'غير مؤكد',
};

export const PHASE = { solid: 'صلب', liquid: 'سائل', gas: 'غاز' };

export const BLOCK_AR = { s: 's', p: 'p', d: 'd', f: 'f' };

export const SHELL_LETTERS = ['K', 'L', 'M', 'N', 'O', 'P', 'Q'];

const HL_UNIT = {
  ysec: 'يوكتوثانية', zsec: 'زبتوثانية', asec: 'أتوثانية', fsec: 'فمتوثانية', psec: 'بيكوثانية',
  nsec: 'نانوثانية', usec: 'ميكروثانية', msec: 'ملّي ثانية', sec: 'ثانية', minute: 'دقيقة',
  hour: 'ساعة', day: 'يوم', year: 'سنة', kyear: 'ألف سنة', Myear: 'مليون سنة',
  Gyear: 'مليار سنة', Tyear: '× 10¹² سنة', Pyear: '× 10¹⁵ سنة', Eyear: '× 10¹⁸ سنة',
  Zyear: '× 10²¹ سنة', Yyear: '× 10²⁴ سنة',
};

/** Half-life as {num, unit}: the number part is meant to be shown left-to-right. */
export function halfLifeParts(hl) {
  if (!hl) return null;
  return { num: `${hl.v}${hl.u ? ` ± ${hl.u}` : ''}`, unit: HL_UNIT[hl.unit] || hl.unit };
}

export function formatHalfLife(hl) {
  const p = halfLifeParts(hl);
  return p ? `${p.num} ${p.unit}` : null;
}

/** Natural abundance as {num, note}; num is a left-to-right percentage string. */
export function abundanceParts(ab) {
  if (!ab) return null;
  if (ab.lo && ab.hi) return { num: `${fractionToPercent(ab.lo)}–${fractionToPercent(ab.hi)} %`, note: 'نطاق في المواد الطبيعية' };
  if (ab.v === '1') return { num: '100 %', note: 'النظير الطبيعي الوحيد' };
  return { num: `${fractionToPercent(ab.v)}${ab.u ? ` ± ${fractionToPercent(ab.u)}` : ''} %`, note: '' };
}

export function formatAbundance(ab) {
  const p = abundanceParts(ab);
  return p ? `${p.num}${p.note ? ` (${p.note})` : ''}` : null;
}

/** Standard atomic weight as display parts. */
export function sawParts(e) {
  const s = e.saw;
  if (!s) return null;
  return {
    main: s.interval ? `[${s.interval[0]}, ${s.interval[1]}]` : `${s.value} ± ${s.unc}`,
    abridged: s.interval ? `${s.value} ± ${s.unc}` : null,
    edition: s.edition,
    notes: s.notes,
  };
}

export const SAW_NOTES = {
  g: 'g: توجد عينات جيولوجية بتركيب نظيري خارج الحدود المعتادة.',
  m: 'm: قد يختلف التركيب النظيري في مواد تجارية تعرضت لفصل نظائري.',
  r: 'r: مدى التركيب في المواد الأرضية يمنع إعطاء قيمة أدق.',
};

export function familyOf(e) {
  return FAMILY[e.family];
}

export function defaultIsotope(e) {
  return e.isotopes.find((i) => i.a === e.defIso) || e.isotopes[0];
}

/** Search: integer -> exact atomic number; otherwise symbol / Arabic / English names. */
export function searchElements(query) {
  const raw = toAsciiDigits(query).trim();
  if (!raw) return null; // null = no filter
  if (/^\d+$/.test(raw)) {
    const z = Number(raw);
    return new Set(BY_Z.has(z) ? [z] : []);
  }
  const q = normalizeText(raw);
  const out = new Set();
  for (const e of ELEMENTS) {
    if (e.sym.toLowerCase() === q) out.add(e.z);
  }
  for (const e of ELEMENTS) {
    const names = [e.ar, e.en, ...e.alt].map(normalizeText);
    if (names.some((n) => n.includes(q))) out.add(e.z);
    else if (q.length <= 3 && e.sym.toLowerCase().startsWith(q)) out.add(e.z);
  }
  return out;
}

/** Grid placement for the conventional 18-column layout (rows 1-7 main, 9-10 f rows). */
export function gridPos(e) {
  if (e.group) return { col: e.group, row: e.period };
  const base = e.period === 6 ? 57 : 89;
  return { col: 3 + (e.z - base), row: e.period === 6 ? 9 : 10 };
}

export const SOURCES = {
  iupac: { label: 'IUPAC — Periodic Table of Elements', url: 'https://iupac.org/what-we-do/periodic-table-of-elements/' },
  nist: { label: 'NIST — Atomic Weights and Isotopic Compositions', url: 'https://www.nist.gov/pml/atomic-weights-and-isotopic-compositions-relative-atomic-masses' },
  ciaaw: { label: 'CIAAW — Standard atomic weights', url: 'https://www.ciaaw.org/atomic-weights.htm' },
  ciaaw2021: { label: 'Prohaska et al. 2022, Standard atomic weights of the elements 2021', url: 'https://doi.org/10.1515/pac-2019-0603' },
  ciaaw2024: { label: 'IUPAC 2024 — Standard atomic weights of three technology critical elements revised', url: 'https://iupac.org/standard-atomic-weights-of-three-technology-critical-elements-revised/' },
  isotopic: { label: 'CIAAW — Isotopic compositions of the elements', url: 'https://www.ciaaw.org/isotopic-abundances.htm' },
  ame2020: { label: 'AME2020 — Wang et al. 2021, Chinese Phys. C 45 030003', url: 'https://doi.org/10.1088/1674-1137/abddaf' },
  nubase2020: { label: 'NUBASE2020 — Kondev et al. 2021, Chinese Phys. C 45 030001', url: 'https://doi.org/10.1088/1674-1137/abddae' },
  asd: { label: 'NIST Atomic Spectra Database — Ionization energies', url: 'https://physics.nist.gov/PhysRefData/ASD/ionEnergy.html' },
  pubchem: { label: 'PubChem — Periodic Table', url: 'https://pubchem.ncbi.nlm.nih.gov/periodic-table/' },
  crc: { label: 'CRC Handbook of Chemistry and Physics (Haynes)', url: 'https://hbcp.chemnetbase.com/' },
  periodictable: { label: 'periodictable (Python) — CIAAW/AME tables used to build the data', url: 'https://github.com/python-periodictable/periodictable' },
  mendeleev: { label: 'mendeleev (Python) — NUBASE2020, NIST ASD and CRC values', url: 'https://github.com/lmmentel/mendeleev' },
};

export const pubchemElementUrl = (z) => `https://pubchem.ncbi.nlm.nih.gov/element/${z}`;
export const nistElementUrl = (sym) =>
  `https://physics.nist.gov/cgi-bin/Compositions/stand_alone.pl?ele=${encodeURIComponent(sym)}`;
