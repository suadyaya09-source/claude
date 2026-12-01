// Royal creations: institutions, buildings, laws, reforms, programmes, research
// and new cities designed by the rulers in their own words.
//
// A design (CustomSpec) only says WHAT is wanted: kind, field, scale, place and
// which kinds of effect it aims at, chosen from a closed list of simulation
// primitives. Everything that matters — cost, duration, staff, capacity, the
// size of every effect, political reactions — is computed here, bounded, and
// then lived through month by month: instalments drawn from the treasury,
// corruption and mismanagement, overruns and delays, workforce shortages, war
// damage, ramp-up, graduates who become real characters, breakthroughs,
// decline and collapse. Nothing here runs code supplied by a player or a model.

import type {
  Building, CustomCategory, CustomEffect, CustomEntity, CustomKind, CustomScale, CustomSpec, EffectTarget, Faction, GameState, Group, Seat,
} from './types';
import { BUILDINGS, CUSTOM_CATEGORIES, CUSTOM_KINDS, CUSTOM_SCALES, EFFECT_TARGETS, GROUPS } from './types';
import { BUILDING_INFO, DAYS_PER_YEAR, GROUP_AR, PORTFOLIO_AR } from './constants';
import { Rng } from './rng';
import { credit, pay } from './ledger';
import { addEvent, charById, clamp, dateStr, gold, monthOf, nextId, num, otherSeat, popTotal, seatOfFaction } from './util';
import { newCharacter } from './characters';
import { HOUSE } from './names';
import { ministerFactor } from './economy';

// ------------------------------------------------------------------ tables

export const KIND_AR: Record<CustomKind, string> = {
  institution: 'مؤسسة', building: 'منشأة', law: 'قانون', reform: 'إصلاح', program: 'برنامج', research: 'مشروع بحث', initiative: 'مبادرة', city: 'مدينة',
};
export const CATEGORY_AR: Record<CustomCategory, string> = {
  military: 'عسكري', economy: 'اقتصادي', trade: 'تجاري', finance: 'مالي', education: 'تعليمي', health: 'صحي', agriculture: 'زراعي',
  infrastructure: 'عمراني', intelligence: 'استخباري', governance: 'إداري', justice: 'قضائي', diplomacy: 'دبلوماسي', culture: 'ثقافي',
  religion: 'ديني', welfare: 'اجتماعي',
};
export const SCALE_AR: Record<CustomScale, string> = { small: 'صغير', medium: 'متوسط', large: 'كبير', grand: 'عظيم' };
export const STATUS_AR: Record<CustomEntity['status'], string> = {
  awaiting: 'بانتظار موافقة الشريك', building: 'قيد الإنشاء', active: 'قائم ويعمل', suspended: 'معلّق', closed: 'مغلق', failed: 'متعثر انتهى', destroyed: 'مدمَّر', sold: 'بيع', rejected: 'رُفض',
};
export const EFFECT_AR: Record<EffectTarget, string> = {
  armyTraining: 'تدريب الجيوش', armyMorale: 'معنويات الجند', armyEquipment: 'عتاد الجيوش', manpower: 'الاحتياط البشري', officers: 'تخريج الضباط والقادة',
  literacy: 'التعليم والقراءة', scholars: 'تخريج العلماء', officials: 'تخريج الكتّاب والإداريين', health: 'الصحة العامة', prosperity: 'الازدهار',
  trade: 'التجارة', harvest: 'الغلال والحصاد', unrest: 'تهدئة الاضطراب', provinceLoyalty: 'ولاء الأقاليم', legitimacy: 'شرعية العرش', prestige: 'الهيبة',
  corruption: 'مكافحة الفساد', merchantConfidence: 'ثقة التجار', credit: 'رأس المال والائتمان', inflation: 'استقرار الأسعار والعملة', intel: 'شبكات الأخبار',
  diplomacy: 'سمعتنا لدى الجيران', revenue: 'رسوم وعوائد', groupLoyalty: 'رضا فئة', grantBuilding: 'منشأة عمرانية', capital: 'نقل العاصمة', research: 'البحث والاكتشاف',
};

const SCALE: Record<CustomScale, { mult: number; months: number; staff: number; cap: number; eff: number; grads: number }> = {
  small: { mult: 1, months: 4, staff: 30, cap: 60, eff: 0.5, grads: 1 },
  medium: { mult: 2.6, months: 8, staff: 90, cap: 180, eff: 1, grads: 2 },
  large: { mult: 6.5, months: 14, staff: 250, cap: 500, eff: 1.7, grads: 3 },
  grand: { mult: 16, months: 26, staff: 700, cap: 1400, eff: 2.6, grads: 4 },
};
const KIND: Record<CustomKind, { cost: number; months: number; run: number; staff: number; eff: number }> = {
  institution: { cost: 1.1, months: 1, run: 0.016, staff: 1, eff: 1 },
  building: { cost: 1, months: 1, run: 0.01, staff: 0.6, eff: 0.85 },
  law: { cost: 0.25, months: 0.15, run: 0.012, staff: 0.3, eff: 0.75 },
  reform: { cost: 0.4, months: 0.3, run: 0.014, staff: 0.5, eff: 0.85 },
  program: { cost: 0.6, months: 0.3, run: 0.03, staff: 0.8, eff: 0.9 },
  research: { cost: 0.8, months: 0.6, run: 0.02, staff: 0.5, eff: 0.6 },
  initiative: { cost: 0.5, months: 0.3, run: 0.012, staff: 0.4, eff: 0.8 },
  city: { cost: 2.2, months: 2.2, run: 0.008, staff: 2.5, eff: 1 },
};
const CATEGORY_COST: Record<CustomCategory, number> = {
  military: 1.15, economy: 0.95, trade: 0.95, finance: 0.95, education: 1, health: 1.05, agriculture: 1.1, infrastructure: 1.25,
  intelligence: 0.9, governance: 0.7, justice: 0.75, diplomacy: 0.7, culture: 0.8, religion: 0.9, welfare: 0.85,
};
/** Which effect primitives each field may use: a hospital cannot drill soldiers. */
export const ALLOWED: Record<CustomCategory, EffectTarget[]> = {
  military: ['armyTraining', 'armyMorale', 'armyEquipment', 'manpower', 'officers', 'groupLoyalty', 'grantBuilding', 'research', 'prestige'],
  economy: ['prosperity', 'trade', 'merchantConfidence', 'credit', 'inflation', 'revenue', 'groupLoyalty', 'grantBuilding', 'research', 'unrest'],
  trade: ['trade', 'prosperity', 'merchantConfidence', 'revenue', 'diplomacy', 'groupLoyalty', 'grantBuilding'],
  finance: ['credit', 'inflation', 'merchantConfidence', 'revenue', 'corruption', 'groupLoyalty', 'officials'],
  education: ['literacy', 'scholars', 'officials', 'officers', 'groupLoyalty', 'grantBuilding', 'research', 'prestige', 'unrest'],
  health: ['health', 'unrest', 'grantBuilding', 'research', 'groupLoyalty', 'provinceLoyalty'],
  agriculture: ['harvest', 'prosperity', 'grantBuilding', 'research', 'groupLoyalty', 'unrest'],
  infrastructure: ['prosperity', 'trade', 'grantBuilding', 'capital', 'provinceLoyalty', 'harvest', 'health'],
  intelligence: ['intel', 'corruption', 'legitimacy', 'groupLoyalty', 'officials'],
  governance: ['corruption', 'legitimacy', 'unrest', 'provinceLoyalty', 'officials', 'groupLoyalty', 'capital', 'inflation'],
  justice: ['corruption', 'legitimacy', 'unrest', 'provinceLoyalty', 'groupLoyalty', 'officials'],
  diplomacy: ['diplomacy', 'prestige', 'intel', 'trade', 'legitimacy'],
  culture: ['prestige', 'legitimacy', 'unrest', 'groupLoyalty', 'scholars', 'literacy'],
  religion: ['legitimacy', 'unrest', 'groupLoyalty', 'provinceLoyalty', 'scholars'],
  welfare: ['unrest', 'health', 'literacy', 'groupLoyalty', 'provinceLoyalty', 'harvest'],
};
const DEFAULT_EFFECTS: Record<CustomCategory, CustomEffect[]> = {
  military: [{ target: 'armyTraining' }, { target: 'officers' }],
  economy: [{ target: 'prosperity' }, { target: 'merchantConfidence' }],
  trade: [{ target: 'trade' }, { target: 'revenue' }],
  finance: [{ target: 'credit' }, { target: 'inflation' }],
  education: [{ target: 'literacy' }, { target: 'scholars' }],
  health: [{ target: 'health' }],
  agriculture: [{ target: 'harvest' }, { target: 'prosperity' }],
  infrastructure: [{ target: 'prosperity' }, { target: 'trade' }],
  intelligence: [{ target: 'intel' }, { target: 'corruption' }],
  governance: [{ target: 'corruption' }, { target: 'legitimacy' }],
  justice: [{ target: 'corruption' }, { target: 'unrest' }],
  diplomacy: [{ target: 'diplomacy' }, { target: 'prestige' }],
  culture: [{ target: 'prestige' }, { target: 'legitimacy' }],
  religion: [{ target: 'legitimacy' }, { target: 'unrest' }],
  welfare: [{ target: 'unrest' }, { target: 'health' }],
};
const DIRECTOR_STAT: Record<CustomCategory, 'int' | 'mar' | 'dip' | 'ste' | 'itg'> = {
  military: 'mar', economy: 'ste', trade: 'ste', finance: 'ste', education: 'int', health: 'int', agriculture: 'ste', infrastructure: 'ste',
  intelligence: 'itg', governance: 'ste', justice: 'int', diplomacy: 'dip', culture: 'int', religion: 'int', welfare: 'ste',
};
const MINISTRY: Record<CustomCategory, keyof Faction['council']> = {
  military: 'military', economy: 'finance', trade: 'finance', finance: 'finance', education: 'welfare', health: 'welfare', agriculture: 'agriculture',
  infrastructure: 'infrastructure', intelligence: 'intelligence', governance: 'justice', justice: 'justice', diplomacy: 'foreign', culture: 'welfare',
  religion: 'justice', welfare: 'welfare',
};
const LIMITS = { perFaction: 40, perProvince: 6 };

// ------------------------------------------------------------------ design

/** Bring any design into the allowed space (unknown values are replaced, never trusted). */
/** The best site we hold for a new city or capital: not the current capital, livable, on a river or the coast if possible. */
export function newCitySite(state: GameState, fid: number): number | undefined {
  const f = state.factions[fid];
  const options = state.provinces
    .filter((p) => p.owner === fid && p.controller === fid && p.id !== f.capital && !p.siege)
    .sort((a, b) => Number(b.terrain !== 'desert' && b.terrain !== 'mountains') - Number(a.terrain !== 'desert' && a.terrain !== 'mountains') || Number(b.river) + Number(b.coastal) - (Number(a.river) + Number(a.coastal)) || popTotal(b) - popTotal(a));
  return options[0]?.id;
}

export function sanitizeSpec(state: GameState, fid: number, raw: Partial<CustomSpec>): CustomSpec {
  const f = state.factions[fid];
  const kind = (CUSTOM_KINDS as readonly string[]).includes(raw.kind as string) ? (raw.kind as CustomKind) : 'institution';
  const category = (CUSTOM_CATEGORIES as readonly string[]).includes(raw.category as string) ? (raw.category as CustomCategory) : 'governance';
  const scale = (CUSTOM_SCALES as readonly string[]).includes(raw.scale as string) ? (raw.scale as CustomScale) : 'medium';
  const loc = Number.isInteger(raw.location) && state.provinces[raw.location as number]?.owner === fid ? (raw.location as number) : f.capital;
  const allowed = ALLOWED[category];
  const seen = new Set<string>();
  let effects: CustomEffect[] = [];
  for (const e of raw.effects ?? []) {
    if (!e || !(EFFECT_TARGETS as readonly string[]).includes(e.target) || !allowed.includes(e.target)) continue;
    if (e.target === 'capital' && kind !== 'city' && category !== 'governance' && category !== 'infrastructure') continue;
    const x: CustomEffect = { target: e.target };
    if (e.target === 'groupLoyalty') {
      if (!e.group || !(GROUPS as readonly string[]).includes(e.group)) continue;
      x.group = e.group;
    }
    if (e.target === 'grantBuilding') {
      if (!e.building || !(BUILDINGS as readonly string[]).includes(e.building)) continue;
      x.building = e.building;
    }
    const k = `${x.target}:${x.group ?? ''}:${x.building ?? ''}`;
    if (seen.has(k)) continue;
    seen.add(k);
    effects.push(x);
  }
  if (kind === 'city' && !effects.some((e) => e.target === 'capital') && /عاصم/.test(raw.name ?? '')) effects.unshift({ target: 'capital' });
  // a new capital (or a new city) is never "built" inside the existing capital: pick the best other site we hold
  let location = loc;
  if (loc === f.capital && (kind === 'city' || effects.some((e) => e.target === 'capital'))) location = newCitySite(state, fid) ?? loc;
  // works that need a particular place (a port needs a coast…) go to the nearest suitable province we hold
  for (const e of effects) {
    const need = e.target === 'grantBuilding' && e.building ? BUILDING_INFO[e.building].needs : undefined;
    if (!need || need(state.provinces[location])) continue;
    const here = state.provinces[location];
    const fit = state.provinces
      .filter((p) => p.owner === fid && p.controller === fid && !p.siege && need(p))
      .sort((a, b) => Math.hypot(a.x - here.x, a.y - here.y) - Math.hypot(b.x - here.x, b.y - here.y))[0];
    if (fit) location = fit.id;
    break;
  }
  if (!effects.length) effects = DEFAULT_EFFECTS[category].filter((e) => allowed.includes(e.target)).map((e) => ({ ...e }));
  effects = effects.slice(0, 3);
  const reactions = (raw.reactions ?? [])
    .filter((r) => r && (GROUPS as readonly string[]).includes(r.group) && (r.sign === 1 || r.sign === -1))
    .slice(0, 3)
    .map((r) => ({ group: r.group, sign: r.sign }));
  const cleanText = (t: unknown, n: number) => String(t ?? '').replace(/[<>{}\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
  const list = (a: unknown) => (Array.isArray(a) ? a.map((x) => cleanText(x, 160)).filter(Boolean).slice(0, 5) : []);
  const partner = raw.partner === 'saud' || raw.partner === 'lina' ? raw.partner : null;
  return {
    name: cleanText(raw.name, 60) || `${KIND_AR[kind]} ${CATEGORY_AR[category]}`,
    kind, category, scale, location,
    purpose: cleanText(raw.purpose, 300),
    effects, reactions,
    phased: !!raw.phased,
    partner: partner && partner !== seatOfFaction(state, fid) ? partner : null,
    share: partner ? clamp(Number(raw.share ?? 0.5) || 0.5, 0.3, 0.7) : undefined,
    director: Number.isInteger(raw.director) && charById(state, raw.director as number)?.faction === fid ? raw.director : undefined,
    notes: raw.notes ? { benefits: list(raw.notes.benefits), drawbacks: list(raw.notes.drawbacks), risks: list(raw.notes.risks), milestones: list(raw.notes.milestones) } : undefined,
  };
}

export interface CustomPlan {
  ok: boolean;
  problems: string[]; // blocking problems
  warnings: string[];
  cost: number;
  monthly: number;
  months: number;
  instalment: number; // monthly construction draw (our share)
  share: number;
  staff: number;
  capacity: number;
  capacityUnit: string;
  effects: { target: EffectTarget; label: string; perMonth: string; detail: string }[];
  politics: { group: Group; label: string; delta: number }[];
  prerequisites: { ok: boolean; text: string }[];
  affordability: { treasury: number; netMonthly: number; burden: number; verdict: 'comfortable' | 'tight' | 'strained' | 'unaffordable' };
  alternatives: { label: string; scale: CustomScale; phased: boolean; cost: number; months: number; instalment: number }[];
  director: { id: number; name: string } | null;
}

function lastNet(f: Faction): number {
  const L = Object.keys(f.ledgerPrev.income).length || Object.keys(f.ledgerPrev.expense).length ? f.ledgerPrev : f.ledger;
  const inc = Object.values(L.income).reduce((a, b) => a + b, 0);
  const exp = Object.values(L.expense).reduce((a, b) => a + b, 0);
  return inc - exp;
}

function numbersFor(state: GameState, f: Faction, spec: Pick<CustomSpec, 'kind' | 'category' | 'scale' | 'phased'>) {
  const S = SCALE[spec.scale];
  const K = KIND[spec.kind];
  const ministry = clamp(ministerFactor(state, f, 'infrastructure', 'ste', 0.015), 0.7, 1.3);
  let cost = 900 * S.mult * K.cost * CATEGORY_COST[spec.category] * f.priceLevel / ministry;
  let months = Math.max(1, Math.round(S.months * K.months));
  if (spec.phased && months > 1) {
    months = Math.round(months * 1.6);
    cost *= 1.08; // a longer works site costs more in total
  }
  cost = Math.round(cost);
  const monthly = Math.round(cost * K.run);
  const staff = Math.round(S.staff * K.staff);
  return { cost, months, monthly, staff, capacity: S.cap };
}

const GRAD_UNIT: Partial<Record<EffectTarget, string>> = { officers: 'ضابطًا ومتدربًا عسكريًا في السنة', scholars: 'طالب علم في السنة', officials: 'كاتبًا وإداريًا في السنة' };

/** The authoritative plan: numbers, effects, politics, prerequisites, affordability, alternatives. */
export function planFor(state: GameState, fid: number, specIn: Partial<CustomSpec>): { spec: CustomSpec; plan: CustomPlan } {
  const spec = sanitizeSpec(state, fid, specIn);
  const f = state.factions[fid];
  const p = state.provinces[spec.location];
  const n = numbersFor(state, f, spec);
  const share = spec.partner ? spec.share ?? 0.5 : 1;
  const instalment = Math.round((n.cost / n.months) * share);
  const problems: string[] = [];
  const warnings: string[] = [];
  const prerequisites: { ok: boolean; text: string }[] = [];
  const req = (ok: boolean, text: string, blocking = true, failText?: string) => {
    prerequisites.push({ ok, text });
    if (!ok && blocking) problems.push(failText ?? text);
    if (!ok && !blocking) warnings.push(failText ?? text);
  };
  req(!!p && p.owner === fid, 'الموقع إقليم من أرض المملكة');
  req(!!p && p.controller === fid && !p.siege, 'الموقع غير محتل ولا محاصر');
  const mine = state.customs.filter((c) => (c.faction === fid || c.partnerFaction === fid) && ['awaiting', 'building', 'active', 'suspended'].includes(c.status));
  req(mine.length < LIMITS.perFaction, `قدرة الدولة على إدارة المشاريع (${LIMITS.perFaction} مشروعًا قائمًا كحد)`);
  req(mine.filter((c) => c.spec.location === spec.location).length < LIMITS.perProvince, `ازدحام الإقليم (${LIMITS.perProvince} مؤسسات كحد في الإقليم الواحد)`);
  req(!mine.some((c) => c.spec.name === spec.name), 'اسم غير مكرر بين مشاريعنا القائمة');
  for (const e of spec.effects) {
    if (e.target === 'grantBuilding' && e.building && p) {
      const info = BUILDING_INFO[e.building];
      req(!info.needs || info.needs(p), `${info.ar} تحتاج موقعًا مناسبًا`);
      req(p.buildings[e.building] < info.max, `${info.ar} في أعلى مستوياتها بهذا الإقليم`, false);
    }
    if (e.target === 'capital' && p) {
      req(p.id !== f.capital, 'موقع جديد غير العاصمة القائمة', true, 'لا تُبنى عاصمة جديدة في العاصمة القائمة نفسها؛ يلزم إقليم آخر من أرض المملكة');
      req(popTotal(p) > 2500, 'في الموقع عمران يكفي لنواة عاصمة', false);
    }
    if (e.target === 'research' && p) req(p.literacy > 0.12, 'تعليم كافٍ في الإقليم للبحث (يُنصح بالبدء بمدرسة أو جامعة)', false);
  }
  if (p) {
    const workforce = p.pop.artisans + p.pop.farmers * 0.25 + p.pop.officials;
    req(workforce > n.staff * 15, `أيدٍ عاملة كافية في الإقليم (${num(n.staff)} عامل وموظف)`, false);
  }
  if (spec.partner) {
    const partnerSlot = state.players[spec.partner];
    req(!!partnerSlot && state.factions[partnerSlot.faction].alive, 'التاج الآخر قائم ليشارك');
    prerequisites.push({ ok: true, text: 'يحتاج موافقة التاج الآخر قبل البدء' });
  }
  // what it would do
  const S = SCALE[spec.scale];
  const K = KIND[spec.kind];
  const w = spec.effects.length === 1 ? 1 : spec.effects.length === 2 ? 0.7 : 0.55;
  const se = S.eff * K.eff * w;
  const effects = spec.effects.map((e) => describeEffect(state, f, spec, e, se, S.grads));
  const politics: CustomPlan['politics'] = [];
  for (const r of spec.reactions) politics.push({ group: r.group, label: GROUP_AR[r.group], delta: Math.round(r.sign * 1.5 * S.eff * 10) / 10 });
  // can we pay for it
  const net = lastNet(f);
  const burden = (instalment + Math.round(n.monthly * share)) / Math.max(50, Math.abs(net) + 1);
  const verdict: CustomPlan['affordability']['verdict'] =
    f.treasury < instalment && net < instalment ? 'unaffordable' : net - instalment < 0 && f.treasury < instalment * n.months ? 'strained' : net - instalment < net * 0.4 ? 'tight' : 'comfortable';
  if (verdict === 'unaffordable') warnings.push('الخزينة ودخلها الشهري لا يكفيان لأقساط هذا المشروع الآن');
  const alternatives: CustomPlan['alternatives'] = [];
  const alt = (label: string, scale: CustomScale, phased: boolean) => {
    if (scale === spec.scale && phased === spec.phased) return;
    const m = numbersFor(state, f, { ...spec, scale, phased });
    alternatives.push({ label, scale, phased, cost: m.cost, months: m.months, instalment: Math.round((m.cost / m.months) * share) });
  };
  const idx = CUSTOM_SCALES.indexOf(spec.scale);
  if (idx > 0) alt(`نسخة أصغر (${SCALE_AR[CUSTOM_SCALES[idx - 1]]})`, CUSTOM_SCALES[idx - 1], spec.phased);
  if (!spec.phased && n.months > 1) alt('على مراحل: أقساط أخف ومدة أطول', spec.scale, true);
  if (idx < 3 && verdict === 'comfortable') alt(`نسخة أكبر (${SCALE_AR[CUSTOM_SCALES[idx + 1]]})`, CUSTOM_SCALES[idx + 1], spec.phased);
  const directorId = spec.director ?? f.council[MINISTRY[spec.category]];
  const d = charById(state, directorId);
  return {
    spec,
    plan: {
      ok: problems.length === 0,
      problems, warnings,
      cost: n.cost, monthly: n.monthly, months: n.months, instalment, share, staff: n.staff, capacity: n.capacity,
      capacityUnit: spec.effects.map((e) => GRAD_UNIT[e.target]).find(Boolean) ?? 'مستفيد في السنة',
      effects, politics, prerequisites,
      affordability: { treasury: Math.round(f.treasury), netMonthly: Math.round(net), burden: Math.round(burden * 100) / 100, verdict },
      alternatives,
      director: d && d.alive && d.faction === fid ? { id: d.id, name: d.name } : null,
    },
  };
}

function describeEffect(state: GameState, f: Faction, spec: CustomSpec, e: CustomEffect, se: number, grads: number) {
  const label = e.target === 'groupLoyalty' && e.group ? `رضا ${GROUP_AR[e.group]}` : e.target === 'grantBuilding' && e.building ? BUILDING_INFO[e.building].ar : EFFECT_AR[e.target];
  const r = (x: number, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
  const T: Record<EffectTarget, [string, string]> = {
    armyTraining: [`+${r(se * 1.0)} نقطة تدريب شهريًا`, 'لكل جيش من جيوشنا، حتى سقف الجاهزية'],
    armyMorale: [`+${r(se * 0.8)} نقطة معنويات شهريًا`, 'لجيوشنا'],
    armyEquipment: [`+${r(se * 0.8)} نقطة عتاد شهريًا`, 'لجيوشنا'],
    manpower: [`+${num(se * 0.00025 * farmersOf(state, f.id))} رجل احتياط شهريًا`, 'ويرتفع سقف الاحتياط قليلًا'],
    officers: [`نحو ${r(grads * se, 1)} ضابط بارز في السنة`, 'يدخلون البلاط شخصياتٍ حقيقية؛ بعضهم موهوب وبعضهم طموح'],
    literacy: [`+${r(se * 0.25, 2)}٪ تعليم شهريًا في الإقليم`, 'وأثر أخف في سائر الأقاليم'],
    scholars: [`نحو ${r(grads * se, 1)} عالم بارز في السنة`, 'ويرتفع التعليم في المملكة قليلًا'],
    officials: [`نحو ${r(grads * se, 1)} إداري بارز في السنة`, 'ويقل الفساد قليلًا'],
    health: [`+${r(se * 0.3, 2)}٪ صحة شهريًا في الإقليم`, 'وأثر أخف في سائر الأقاليم'],
    prosperity: [`+${r(se * 0.3, 2)}٪ ازدهار شهريًا في الإقليم`, 'وأثر أخف في سائر الأقاليم'],
    trade: [`+${r(se * 0.2, 2)}٪ ازدهار تجاري و+${r(se * 0.2)} ثقة التجار شهريًا`, ''],
    harvest: [`+${r(se * 4, 1)}٪ من حاجة الإقليم طعامًا كل شهر`, 'غلال إضافية تدخل مخزون الإقليم'],
    unrest: [`−${r(se * 1.0)} نقطة اضطراب شهريًا في الإقليم`, 'وأثر أخف في سائر الأقاليم'],
    provinceLoyalty: [`+${r(se * 0.8)} ولاء شهريًا في الإقليم`, ''],
    legitimacy: [`+${r(se * 0.25, 2)} شرعية شهريًا`, ''],
    prestige: [`+${r(se * 0.25, 2)} هيبة شهريًا`, ''],
    corruption: [`−${r(se * 0.15, 2)}٪ فساد شهريًا`, 'حتى حدٍّ أدنى لا يزول'],
    merchantConfidence: [`+${r(se * 0.4)} ثقة التجار شهريًا`, ''],
    credit: [`+${num(se * 30 * f.priceLevel)} دينار رأس مال للتجار شهريًا`, 'وتتحسن شروط الاقتراض'],
    inflation: [`تضخم أقل بنحو ${r(se * 5, 0)}٪ من قيمته كل شهر`, 'وتتحسن العملة ببطء'],
    intel: [`+${r(se * 0.3, 2)}٪ قوة شبكات الأخبار شهريًا`, 'نحو الممالك التي لنا بها عيون أو جيرة'],
    diplomacy: [`+${r(se * 0.3, 2)} في رأي الجيران فينا شهريًا`, ''],
    revenue: [`حتى ${num(se * 40 * f.priceLevel)} دينار شهريًا`, 'تُقتطع من رأس مال التجار، فتخف ثقتهم قليلًا'],
    groupLoyalty: [`+${r(se * 0.35, 2)} رضا شهريًا`, ''],
    grantBuilding: [`${spec.scale === 'large' || spec.scale === 'grand' ? '+٢' : '+١'} مستوى عند الاكتمال`, 'منشأة حقيقية في الإقليم بكل آثارها'],
    capital: ['تصبح العاصمة عند الاكتمال', 'بكلفة سياسية مؤقتة'],
    research: [`فرصة اكتشاف نحو ${r(se * 1.5, 1)}٪ كل شهر`, 'الاكتشاف يمنح أثرًا دائمًا في مجاله'],
  };
  const [perMonth, detail] = T[e.target];
  return { target: e.target, label, perMonth, detail };
}

function farmersOf(state: GameState, fid: number) {
  let n = 0;
  for (const p of state.provinces) if (p.owner === fid && p.controller === fid) n += p.pop.farmers;
  return n;
}

// ------------------------------------------------------------------ orders

export interface CustomResult {
  ok: boolean;
  msg: string;
  partial?: boolean;
}

export function foundCustom(state: GameState, rng: Rng, fid: number, specIn: CustomSpec, dry: boolean): CustomResult {
  const { spec, plan } = planFor(state, fid, specIn);
  if (!plan.ok) return { ok: false, msg: `لا يمكن البدء: ${plan.problems.join('؛ ')}` };
  const f = state.factions[fid];
  if (dry) return { ok: true, msg: `${KIND_AR[spec.kind]} «${spec.name}»: كلفة ${gold(plan.cost)} على ${num(plan.months)} ${plan.months === 1 ? 'شهر' : 'أشهر'} (قسط ${gold(plan.instalment)} شهريًا)، وتشغيل ${gold(plan.monthly)} شهريًا` };
  const partnerFaction = spec.partner ? state.players[spec.partner].faction : -1;
  const id = nextId(state);
  const ev = addEvent(state, 'custom.founded', partnerFaction >= 0 ? [fid, partnerFaction] : [fid], partnerFaction >= 0 ? [fid, partnerFaction] : [fid], { custom: id, name: spec.name, kind: spec.kind, category: spec.category, scale: spec.scale, prov: spec.location, cost: plan.cost, months: plan.months, joint: partnerFaction >= 0 }, { important: spec.scale === 'grand' || spec.kind === 'city' });
  const ent: CustomEntity = {
    id, faction: fid, partnerFaction, spec, status: partnerFaction >= 0 && !state.players[spec.partner!].ai ? 'awaiting' : 'building',
    founded: state.day, originEvent: ev.id, cost: plan.cost, costNow: plan.cost, monthly: plan.monthly, months: plan.months, staff: plan.staff, capacity: plan.capacity,
    progress: 0, spent: 0, efficiency: 0.4, funding: 1, stall: 0, lowMonths: 0, graduates: 0, gradPts: 0, produced: [], breakthroughs: 0,
    localCorruption: f.corruption, damaged: 0, history: [{ day: state.day, text: `أمر ${titleOf(state, fid)} بإنشاء ${KIND_AR[spec.kind]} «${spec.name}» في ${state.provinces[spec.location].settlement.name}.`, event: ev.id }],
  };
  ev.arc = undefined;
  state.customs.push(ent);
  // an AI-run partner answers at once, like it answers other proposals
  if (ent.status === 'building' && partnerFaction >= 0) ent.history.push({ day: state.day, text: 'وافق التاج الآخر على المشاركة.' });
  // the court reacts to the announcement
  applyReactions(state, ent, 1);
  return { ok: true, msg: ent.status === 'awaiting' ? `أُعلن مشروع «${spec.name}» المشترك؛ ينتظر موافقة ${titleOfSeat(state, spec.partner!)}.` : `بدأ العمل في ${KIND_AR[spec.kind]} «${spec.name}».` };
}

function titleOf(state: GameState, fid: number) {
  const seat = seatOfFaction(state, fid);
  return seat ? (seat === 'saud' ? 'الملك سعود' : 'الملكة لينا') : state.factions[fid].name;
}
function titleOfSeat(state: GameState, seat: Seat) {
  return seat === 'saud' ? 'الملك سعود' : 'الملكة لينا';
}

function applyReactions(state: GameState, c: CustomEntity, sign: 1 | -1) {
  const S = SCALE[c.spec.scale];
  for (const fid of factionsOf(c)) {
    const f = state.factions[fid];
    for (const r of c.spec.reactions) {
      const g = f.groups[r.group];
      if (g) g.loyalty = clamp(g.loyalty + sign * r.sign * 1.5 * S.eff, 0, 100);
    }
  }
}

function factionsOf(c: CustomEntity): number[] {
  return c.partnerFaction >= 0 ? [c.faction, c.partnerFaction] : [c.faction];
}

export function manageCustom(state: GameState, rng: Rng, fid: number, a: { id: number; op: string; level?: number; name?: string; province?: number; char?: number }, dry: boolean): CustomResult {
  const c = state.customs.find((x) => x.id === a.id);
  if (!c || (c.faction !== fid && c.partnerFaction !== fid)) return { ok: false, msg: 'لا مشروع لنا بهذا الرقم' };
  const live = ['building', 'active', 'suspended'].includes(c.status);
  const f = state.factions[fid];
  const log = (text: string) => c.history.push({ day: state.day, text });
  switch (a.op) {
    case 'fund': {
      if (!live) return { ok: false, msg: 'المشروع ليس قائمًا' };
      const lvl = clamp(Number(a.level), 0.25, 1.5);
      if (!Number.isFinite(lvl)) return { ok: false, msg: 'مستوى تمويل غير صالح' };
      if (dry) return { ok: true, msg: `تمويل «${c.spec.name}» بنسبة ${Math.round(lvl * 100)}٪` };
      c.funding = lvl;
      log(`عُدّل التمويل إلى ${Math.round(lvl * 100)}٪.`);
      return { ok: true, msg: `ضُبط تمويل «${c.spec.name}» على ${Math.round(lvl * 100)}٪.` };
    }
    case 'suspend':
    case 'resume': {
      if (a.op === 'suspend' && !['building', 'active'].includes(c.status)) return { ok: false, msg: 'لا يُعلَّق إلا مشروع قائم' };
      if (a.op === 'resume' && c.status !== 'suspended') return { ok: false, msg: 'المشروع ليس معلقًا' };
      if (dry) return { ok: true, msg: a.op === 'suspend' ? `تعليق «${c.spec.name}»` : `استئناف «${c.spec.name}»` };
      c.status = a.op === 'suspend' ? 'suspended' : c.progress >= 1 ? 'active' : 'building';
      log(a.op === 'suspend' ? 'عُلّق العمل بأمر العرش.' : 'استُؤنف العمل بأمر العرش.');
      addEvent(state, a.op === 'suspend' ? 'custom.suspended' : 'custom.resumed', factionsOf(c), factionsOf(c), { custom: c.id, name: c.spec.name }, { cause: c.originEvent } as any);
      return { ok: true, msg: a.op === 'suspend' ? `عُلّق «${c.spec.name}».` : `استؤنف «${c.spec.name}».` };
    }
    case 'close':
    case 'demolish': {
      if (!live) return { ok: false, msg: 'المشروع ليس قائمًا' };
      if (dry) return { ok: true, msg: a.op === 'close' ? `إغلاق «${c.spec.name}» نهائيًا` : `هدم «${c.spec.name}»` };
      c.status = a.op === 'close' ? 'closed' : 'destroyed';
      applyReactions(state, c, -1);
      for (const x of factionsOf(c)) state.factions[x].prestige = clamp(state.factions[x].prestige - SCALE[c.spec.scale].eff, 0, 100);
      log(a.op === 'close' ? 'أُغلق بأمر العرش.' : 'هُدم بأمر العرش.');
      addEvent(state, 'custom.closed', factionsOf(c), factionsOf(c), { custom: c.id, name: c.spec.name, how: a.op }, { cause: c.originEvent } as any);
      return { ok: true, msg: `${a.op === 'close' ? 'أُغلق' : 'هُدم'} «${c.spec.name}».` };
    }
    case 'rename': {
      const name = String(a.name ?? '').replace(/[<>{}\\]/g, '').trim().slice(0, 60);
      if (!name) return { ok: false, msg: 'اسم غير صالح' };
      if (dry) return { ok: true, msg: `تسمية «${c.spec.name}» باسم «${name}»` };
      log(`سُمّي «${name}» بعد أن كان «${c.spec.name}».`);
      c.spec.name = name;
      return { ok: true, msg: `صار اسمه «${name}».` };
    }
    case 'relocate': {
      if (!live) return { ok: false, msg: 'المشروع ليس قائمًا' };
      const p = state.provinces[a.province ?? -1];
      if (!p || p.owner !== fid || p.controller !== fid) return { ok: false, msg: 'الموقع الجديد يجب أن يكون من أرضنا وغير محتل' };
      const fee = Math.round(c.cost * 0.4);
      if (f.treasury < fee) return { ok: false, msg: `النقل يكلف ${gold(fee)} والخزينة ${gold(f.treasury)}` };
      if (dry) return { ok: true, msg: `نقل «${c.spec.name}» إلى ${p.settlement.name} بكلفة ${gold(fee)}` };
      pay(f, 'institutionBuild', fee);
      c.spent += fee;
      c.spec.location = p.id;
      c.efficiency = Math.min(c.efficiency, 0.4);
      log(`نُقل إلى ${p.settlement.name} بكلفة ${gold(fee)}.`);
      return { ok: true, msg: `نُقل «${c.spec.name}» إلى ${p.settlement.name}.` };
    }
    case 'expand': {
      if (c.status !== 'active') return { ok: false, msg: 'لا يُوسَّع إلا ما اكتمل وعمل' };
      const idx = CUSTOM_SCALES.indexOf(c.spec.scale);
      if (idx >= 3) return { ok: false, msg: 'بلغ أكبر حجم ممكن' };
      const next = CUSTOM_SCALES[idx + 1];
      const n = numbersFor(state, f, { ...c.spec, scale: next });
      const extra = Math.max(0, Math.round(n.cost - c.cost * 0.6));
      if (dry) return { ok: true, msg: `توسعة «${c.spec.name}» إلى حجم ${SCALE_AR[next]}: ${gold(extra)} على ${num(Math.max(1, Math.round(n.months * 0.6)))} أشهر` };
      c.spec.scale = next;
      c.cost += extra;
      c.costNow += extra;
      c.monthly = n.monthly;
      c.staff = n.staff;
      c.capacity = n.capacity;
      c.months = Math.max(1, Math.round(n.months * 0.6));
      c.progress = c.cost > 0 ? clamp((c.costNow - extra) / c.costNow, 0, 0.95) : 0;
      c.status = 'building';
      log(`بدأت توسعته إلى حجم ${SCALE_AR[next]}.`);
      return { ok: true, msg: `بدأت توسعة «${c.spec.name}».` };
    }
    case 'director': {
      const d = charById(state, a.char ?? -1);
      if (!d || !d.alive || d.faction !== fid || d.imprisonedBy >= 0) return { ok: false, msg: 'لا يصلح هذا الشخص لإدارة المشروع' };
      if (dry) return { ok: true, msg: `تكليف ${d.name} بإدارة «${c.spec.name}»` };
      c.spec.director = d.id;
      addBio(state, d.id, `كُلّف بإدارة «${c.spec.name}».`);
      log(`كُلّف ${d.name} بإدارته.`);
      return { ok: true, msg: `صار ${d.name} مديرًا لـ«${c.spec.name}».` };
    }
    case 'reform': {
      if (!live) return { ok: false, msg: 'المشروع ليس قائمًا' };
      const fee = Math.round(c.cost * 0.1);
      if (f.treasury < fee) return { ok: false, msg: `الإصلاح يكلف ${gold(fee)} والخزينة ${gold(f.treasury)}` };
      if (dry) return { ok: true, msg: `تدقيق وإصلاح إدارة «${c.spec.name}» بكلفة ${gold(fee)}` };
      pay(f, 'institutionRun', fee);
      c.spent += fee;
      c.localCorruption = Math.max(0.01, c.localCorruption * 0.5);
      c.lowMonths = 0;
      log(`دُقّقت حساباته وأُصلحت إدارته بكلفة ${gold(fee)}.`);
      return { ok: true, msg: `دُقّق «${c.spec.name}» وأُصلحت إدارته.` };
    }
    case 'sell': {
      if (!live) return { ok: false, msg: 'المشروع ليس قائمًا' };
      if (!['economy', 'trade', 'finance', 'agriculture', 'infrastructure'].includes(c.spec.category)) return { ok: false, msg: 'لا يشتري التجار مؤسسة من هذا النوع' };
      if (c.partnerFaction >= 0) return { ok: false, msg: 'المشروع المشترك لا يُباع إلا بإغلاقه باتفاق' };
      const price = Math.round(Math.min(f.merchantCapital, c.spent * 0.4 * (0.4 + c.efficiency)));
      if (price < 50) return { ok: false, msg: 'لا يجد التجار فيه ثمنًا يُذكر' };
      if (dry) return { ok: true, msg: `بيع «${c.spec.name}» للتجار بنحو ${gold(price)}` };
      f.merchantCapital -= price;
      credit(f, 'sale', price);
      c.status = 'sold';
      log(`بيع للتجار بـ${gold(price)}.`);
      addEvent(state, 'custom.sold', [fid], [fid], { custom: c.id, name: c.spec.name, price }, { cause: c.originEvent } as any);
      return { ok: true, msg: `بيع «${c.spec.name}» بـ${gold(price)}.` };
    }
  }
  return { ok: false, msg: 'إجراء غير معروف' };
}

export function approveCustom(state: GameState, fid: number, id: number, accept: boolean, dry: boolean): CustomResult {
  const c = state.customs.find((x) => x.id === id && x.status === 'awaiting');
  if (!c || c.partnerFaction !== fid) return { ok: false, msg: 'لا مشروع مشترك ينتظر موافقتنا بهذا الرقم' };
  if (dry) return { ok: true, msg: accept ? `الموافقة على المشاركة في «${c.spec.name}»` : `رفض المشاركة في «${c.spec.name}»` };
  c.status = accept ? 'building' : 'rejected';
  c.history.push({ day: state.day, text: accept ? `وافق ${titleOf(state, fid)} على المشاركة.` : `رفض ${titleOf(state, fid)} المشاركة.` });
  addEvent(state, accept ? 'custom.joined' : 'custom.declined', [c.faction, fid], [c.faction, fid], { custom: c.id, name: c.spec.name, by: fid }, { cause: c.originEvent } as any);
  if (accept) state.bilateral.trust = clamp(state.bilateral.trust + 2, 0, 100);
  return { ok: true, msg: accept ? `شاركنا في «${c.spec.name}».` : `رفضنا المشاركة في «${c.spec.name}».` };
}

// ------------------------------------------------------------------ monthly life

function directorOf(state: GameState, c: CustomEntity) {
  const f = state.factions[c.faction];
  const d = charById(state, c.spec.director ?? f.council[MINISTRY[c.spec.category]]);
  return d && d.alive && d.imprisonedBy < 0 && d.faction === c.faction ? d : undefined;
}

export function addBio(state: GameState, charId: number, text: string, event?: number) {
  const c = charById(state, charId);
  if (!c) return;
  c.bio ??= [];
  c.bio.push({ day: state.day, text, event });
  if (c.bio.length > 24) c.bio.splice(0, c.bio.length - 24);
}

function ev(state: GameState, c: CustomEntity, type: string, data: Record<string, unknown>, important = false) {
  const e = addEvent(state, type, factionsOf(c), factionsOf(c), { custom: c.id, name: c.spec.name, ...data }, { important });
  e.cause = c.originEvent;
  return e;
}

/** One month of life for every royal creation. Called once per turn. */
export function customStep(state: GameState, rng: Rng, dt: number) {
  if (!state.customs?.length) return;
  const saturation = new Map<string, number>(); // diminishing returns when many creations push the same lever
  for (const c of state.customs) {
    if (c.status === 'awaiting' && state.day - c.founded > 90) {
      c.status = 'rejected';
      c.history.push({ day: state.day, text: 'سقط العرض بعد ثلاثة أشهر بلا جواب من الشريك.' });
      ev(state, c, 'custom.declined', { by: c.partnerFaction, expired: true });
    }
  }
  for (const c of state.customs) {
    if (!['building', 'active'].includes(c.status)) continue;
    const owner = state.factions[c.faction];
    if (!owner?.alive) {
      c.status = 'destroyed';
      continue;
    }
    const p = state.provinces[c.spec.location];
    const occupied = !p || p.owner !== c.faction || p.controller !== c.faction;
    const d = directorOf(state, c);
    const skill = d ? 0.6 + (d.stats[DIRECTOR_STAT[c.spec.category]] / 20) * 0.6 : 0.75;
    const honesty = d ? d.pers.honesty : 0.5;
    const corr = clamp(c.localCorruption * 0.6 + owner.corruption * 0.4, 0, 0.9) * (1.3 - honesty);
    if (occupied) {
      c.damaged = clamp(c.damaged + 0.15 * dt, 0, 1);
      if (rng.chance(0.03 * dt)) {
        c.status = 'destroyed';
        c.history.push({ day: state.day, text: 'دُمّر في الحرب بعد أن سقط موقعه في يد العدو.' });
        ev(state, c, 'custom.destroyed', { prov: c.spec.location }, true);
        continue;
      }
    }
    if (c.status === 'building') buildMonth(state, rng, c, corr, skill, occupied, dt);
    else operateMonth(state, rng, c, corr, skill, occupied, dt, saturation);
  }
}

function payShared(state: GameState, c: CustomEntity, cat: 'institutionBuild' | 'institutionRun', amount: number): number {
  if (c.partnerFaction < 0) return pay(state.factions[c.faction], cat, amount);
  const share = c.spec.share ?? 0.5;
  const a = pay(state.factions[c.faction], cat, amount * share);
  const b = pay(state.factions[c.partnerFaction], cat, amount * (1 - share));
  return a + b;
}

function buildMonth(state: GameState, rng: Rng, c: CustomEntity, corr: number, skill: number, occupied: boolean, dt: number) {
  const p = state.provinces[c.spec.location];
  const pace = clamp(c.funding, 0.25, 1.5);
  // workforce, weather and war slow the works; corruption turns money into nothing
  const workforce = p ? p.pop.artisans + p.pop.farmers * 0.25 + p.pop.officials : 0;
  const crew = clamp(workforce / Math.max(1, c.staff * 15), 0.3, 1);
  const winter = [11, 0, 1].includes(monthOf(state.day)) ? 0.85 : 1;
  const war = occupied ? 0.15 : p?.siege ? 0.3 : 1;
  const factor = crew * winter * war * (0.85 + skill * 0.15) * (1 - corr * 0.5);
  // inefficiency makes the rest of the work dearer: what is still needed, at today's efficiency
  const needed = (c.costNow * (1 - c.progress)) / Math.max(0.05, factor);
  const want = Math.min(needed, (c.costNow / Math.max(1, c.months)) * pace * dt);
  const paid = payShared(state, c, 'institutionBuild', want);
  c.spent += paid;
  // money that never becomes stone: corruption, waste
  const leak = paid * corr * 0.5;
  const d = directorOf(state, c);
  if (leak > 0 && d && d.pers.greed > 0.5) {
    d.wealth += Math.round(leak * 0.6);
    if (d.secret === 'none' && leak > want * 0.12 && rng.chance(0.08 * dt)) {
      d.secret = 'embezzler';
      d.secretTarget = -1;
    }
  }
  const gain = (paid * factor) / Math.max(1, c.costNow);
  c.progress = c.progress + gain >= 0.999 ? 1 : clamp(c.progress + gain, 0, 1);
  if (leak > want * 0.15 && rng.chance(0.25 * dt)) {
    c.history.push({ day: state.day, text: `اختفى من أموال الورشة نحو ${gold(leak)}.` });
    ev(state, c, 'custom.corruption', { amount: Math.round(leak), director: d?.id ?? -1 });
  }
  if (crew < 0.6 && rng.chance(0.15 * dt)) {
    c.history.push({ day: state.day, text: 'تعطل العمل لقلة الأيدي العاملة.' });
    ev(state, c, 'custom.delay', { why: 'workforce' });
  }
  // overruns: ambitious works and dishonest managers make them likelier
  const overrunP = (0.025 + corr * 0.2 + (c.spec.scale === 'grand' ? 0.03 : c.spec.scale === 'large' ? 0.015 : 0)) * dt;
  if (c.progress < 0.95 && rng.chance(overrunP)) {
    const extra = Math.round(c.costNow * rng.range(0.05, 0.16));
    const oldNow = c.costNow;
    c.costNow += extra;
    c.progress = clamp((c.progress * oldNow) / c.costNow, 0, 1);
    c.history.push({ day: state.day, text: `تجاوزت الكلفة التقدير بـ${gold(extra)}.` });
    ev(state, c, 'custom.overrun', { extra, total: c.costNow });
  }
  // starved works stall, then are abandoned
  if (paid < want * 0.25 && want > 0) {
    c.stall += dt;
    if (c.stall >= 6) {
      c.status = 'failed';
      applyReactions(state, c, -1);
      for (const x of factionsOf(c)) {
        const f = state.factions[x];
        f.prestige = clamp(f.prestige - SCALE[c.spec.scale].eff * 1.5, 0, 100);
        f.legitimacy = clamp(f.legitimacy - SCALE[c.spec.scale].eff * 0.6, 0, 100);
      }
      c.history.push({ day: state.day, text: `تُرك ناقصًا بعد ${num(c.stall)} أشهر بلا مال، وضاع ما أنفق عليه (${gold(c.spent)}).` });
      ev(state, c, 'custom.abandoned', { spent: Math.round(c.spent), progress: Math.round(c.progress * 100) }, true);
      return;
    }
  } else c.stall = Math.max(0, c.stall - dt);
  // milestones
  for (const m of [0.25, 0.5, 0.75]) {
    const before = c.progress - gain;
    if (before < m && c.progress >= m) {
      c.history.push({ day: state.day, text: `بلغ العمل ${Math.round(m * 100)}٪.` });
      ev(state, c, 'custom.progress', { pct: Math.round(m * 100) });
    }
  }
  if (c.progress >= 1) complete(state, rng, c);
}

function complete(state: GameState, rng: Rng, c: CustomEntity) {
  c.status = 'active';
  c.activeSince = state.day;
  c.efficiency = Math.max(c.efficiency, 0.45);
  const p = state.provinces[c.spec.location];
  const S = SCALE[c.spec.scale];
  for (const e of c.spec.effects) {
    if (e.target === 'grantBuilding' && e.building && p) {
      const info = BUILDING_INFO[e.building];
      if (!info.needs || info.needs(p)) p.buildings[e.building] = Math.min(info.max, p.buildings[e.building] + (S.eff >= 1.7 ? 2 : 1));
    }
    if (e.target === 'capital' && p && p.owner === c.faction && p.controller === c.faction) {
      const f = state.factions[c.faction];
      const old = state.provinces[f.capital];
      if (old && old.id !== p.id) {
        if (old.settlement.kind === 'capital') old.settlement.kind = 'city';
        p.settlement.kind = 'capital';
        f.capital = p.id;
        f.legitimacy = clamp(f.legitimacy - 4, 0, 100);
        f.groups.nobles.loyalty = clamp(f.groups.nobles.loyalty - 4, 0, 100);
        c.history.push({ day: state.day, text: `انتقل البلاط إلى ${p.settlement.name}، فصارت العاصمة.` });
      }
    }
  }
  for (const x of factionsOf(c)) {
    const f = state.factions[x];
    f.prestige = clamp(f.prestige + S.eff, 0, 100);
    f.legitimacy = clamp(f.legitimacy + S.eff * 0.4, 0, 100);
  }
  const over = c.costNow > c.cost * 1.02 ? ` بكلفة ${gold(c.spent)} (التقدير كان ${gold(c.cost)})` : ` بكلفة ${gold(c.spent)}`;
  c.history.push({ day: state.day, text: `اكتمل وبدأ العمل${over}.` });
  ev(state, c, 'custom.completed', { spent: Math.round(c.spent), planned: c.cost, prov: c.spec.location }, c.spec.scale !== 'small');
  void rng;
}

function operateMonth(state: GameState, rng: Rng, c: CustomEntity, corr: number, skill: number, occupied: boolean, dt: number, sat: Map<string, number>) {
  const want = c.monthly * c.funding * dt;
  const paid = payShared(state, c, 'institutionRun', want);
  c.spent += paid;
  const fundRatio = want > 0 ? clamp(paid / (c.monthly * dt), 0, 1.5) : 1;
  const war = occupied ? 0.3 : 1;
  const target = clamp(Math.min(1.1, fundRatio) * skill * (1 - corr * 0.8) * (1 - c.damaged * 0.7) * war, 0, 1);
  c.efficiency = clamp(c.efficiency + (target - c.efficiency) * 0.25 * dt, 0, 1);
  c.damaged = clamp(c.damaged - (occupied ? 0 : 0.03 * dt), 0, 1);
  const monthsOn = (state.day - (c.activeSince ?? state.day)) / 30;
  const ramp = clamp(0.3 + monthsOn / 8, 0.3, 1);
  const k = c.efficiency * ramp * dt;
  const S = SCALE[c.spec.scale];
  const w = c.spec.effects.length === 1 ? 1 : c.spec.effects.length === 2 ? 0.7 : 0.55;
  const se = S.eff * KIND[c.spec.kind].eff * w;
  for (const fid of factionsOf(c)) for (const e of c.spec.effects) applyEffect(state, rng, c, fid, e, se * k, sat);
  c.graduates += Math.round((c.capacity / 12) * c.efficiency * dt);
  // poor performance for a long time ends it
  if (c.efficiency < 0.2) {
    c.lowMonths += dt;
    if (c.lowMonths >= 12) {
      c.status = 'failed';
      applyReactions(state, c, -1);
      c.history.push({ day: state.day, text: 'انهار بعد عام كامل من الإهمال وسوء الإدارة.' });
      ev(state, c, 'custom.collapsed', { spent: Math.round(c.spent) }, true);
      return;
    }
    if (rng.chance(0.12 * dt)) ev(state, c, 'custom.decline', { efficiency: Math.round(c.efficiency * 100) });
  } else c.lowMonths = Math.max(0, c.lowMonths - dt);
}

function bump(sat: Map<string, number>, key: string, amount: number, cap: number): number {
  // returns the amount actually applied after diminishing returns for this lever this month
  const used = sat.get(key) ?? 0;
  const room = Math.max(0, cap - used);
  const applied = Math.min(amount, room * (1 - used / (cap * 2)));
  sat.set(key, used + Math.max(0, applied));
  return Math.max(0, applied);
}

function applyEffect(state: GameState, rng: Rng, c: CustomEntity, fid: number, e: CustomEffect, x: number, sat: Map<string, number>) {
  if (x <= 0) return;
  const f = state.factions[fid];
  const home = state.provinces[c.spec.location];
  const local = home && home.owner === fid ? home : undefined;
  const key = `${fid}:${e.target}:${e.group ?? ''}`;
  const mine = () => state.provinces.filter((p) => p.owner === fid && p.controller === fid);
  switch (e.target) {
    case 'armyTraining':
    case 'armyMorale':
    case 'armyEquipment': {
      const v = bump(sat, key, x * (e.target === 'armyTraining' ? 0.01 : 0.008), 0.03);
      const field = e.target === 'armyTraining' ? 'training' : e.target === 'armyMorale' ? 'morale' : 'equipment';
      for (const a of state.armies) if (a.faction === fid) a[field] = clamp(a[field] + v, 0, 1);
      return;
    }
    case 'manpower': {
      const farmers = farmersOf(state, fid);
      f.manpower = Math.min(farmers * 0.045, f.manpower + bump(sat, key, x * 0.00025 * farmers, farmers * 0.001));
      return;
    }
    case 'officers':
    case 'scholars':
    case 'officials': {
      if (fid !== c.faction) return; // graduates join the founder's court
      if (e.target === 'officers') for (const a of state.armies) if (a.faction === fid) a.training = clamp(a.training + x * 0.002, 0, 1);
      if (e.target === 'scholars') for (const p of mine()) p.literacy = clamp(p.literacy + x * 0.0003, 0, 0.95);
      if (e.target === 'officials') f.corruption = Math.max(0.02, f.corruption - x * 0.0006);
      c.gradPts += (SCALE[c.spec.scale].grads * x) / 12 / Math.max(0.01, SCALE[c.spec.scale].eff * KIND[c.spec.kind].eff);
      if (c.gradPts >= 1) {
        c.gradPts -= 1;
        graduate(state, rng, c, e.target);
      }
      return;
    }
    case 'literacy':
    case 'health':
    case 'prosperity': {
      const field = e.target;
      const cap = field === 'literacy' ? 0.95 : 1;
      if (local) local[field] = clamp(local[field] + bump(sat, `${key}:local`, x * (field === 'literacy' ? 0.0025 : 0.003), 0.01), 0, cap);
      const wide = bump(sat, key, x * 0.0004, 0.002);
      for (const p of mine()) p[field] = clamp(p[field] + wide, 0, cap);
      return;
    }
    case 'trade':
      if (local) local.prosperity = clamp(local.prosperity + bump(sat, `${key}:local`, x * 0.002, 0.008), 0, 1);
      f.merchantConfidence = clamp(f.merchantConfidence + bump(sat, key, x * 0.2, 1), 0, 100);
      return;
    case 'harvest':
      if (local) local.food += bump(sat, `${key}:${local.id}`, popTotal(local) * 0.04 * x, popTotal(local) * 0.12);
      return;
    case 'unrest': {
      if (local) local.unrest = clamp(local.unrest - bump(sat, `${key}:local`, x * 1.0, 3), 0, 100);
      const wide = bump(sat, key, x * 0.2, 0.6);
      for (const p of mine()) p.unrest = clamp(p.unrest - wide, 0, 100);
      return;
    }
    case 'provinceLoyalty': {
      if (local) local.loyalty = clamp(local.loyalty + bump(sat, `${key}:local`, x * 0.8, 2.5), 0, 100);
      const wide = bump(sat, key, x * 0.15, 0.5);
      for (const p of mine()) p.loyalty = clamp(p.loyalty + wide, 0, 100);
      return;
    }
    case 'legitimacy':
      f.legitimacy = clamp(f.legitimacy + bump(sat, key, x * 0.25, 0.8), 0, 100);
      return;
    case 'prestige':
      f.prestige = clamp(f.prestige + bump(sat, key, x * 0.25, 0.8), 0, 100);
      return;
    case 'corruption':
      f.corruption = Math.max(0.02, f.corruption - bump(sat, key, x * 0.0015, 0.004));
      return;
    case 'merchantConfidence':
      f.merchantConfidence = clamp(f.merchantConfidence + bump(sat, key, x * 0.4, 1.2), 0, 100);
      return;
    case 'credit':
      f.merchantCapital += bump(sat, key, x * 30 * f.priceLevel, 120 * f.priceLevel);
      return;
    case 'inflation':
      f.inflation *= 1 - bump(sat, key, x * 0.05, 0.12);
      f.coinPurity = clamp(f.coinPurity + x * 0.001, 0.5, 1);
      return;
    case 'intel': {
      const v = bump(sat, key, x * 0.003, 0.01);
      for (let i = 0; i < f.intel.length; i++) if (i !== fid && (f.intel[i] > 0.05 || f.relations[i])) f.intel[i] = clamp(f.intel[i] + v, 0, 1);
      return;
    }
    case 'diplomacy': {
      const v = bump(sat, key, x * 0.3, 1);
      for (const o of state.factions) if (o.alive && o.id !== fid) o.relations[fid].opinion = clamp(o.relations[fid].opinion + v, -100, 100);
      return;
    }
    case 'revenue': {
      const amt = Math.min(f.merchantCapital * 0.002, bump(sat, key, x * 40 * f.priceLevel, 150 * f.priceLevel));
      if (amt > 1) {
        f.merchantCapital -= amt; // fees come out of the merchants' purses: conserved
        credit(f, 'institution', amt);
        f.merchantConfidence = clamp(f.merchantConfidence - x * 0.05, 0, 100);
      }
      return;
    }
    case 'groupLoyalty':
      if (e.group) f.groups[e.group].loyalty = clamp(f.groups[e.group].loyalty + bump(sat, key, x * 0.35, 1), 0, 100);
      return;
    case 'research': {
      if (fid !== c.faction) return;
      if (rng.chance(clamp(x * 0.015, 0, 0.08))) breakthrough(state, c);
      return;
    }
    case 'grantBuilding':
    case 'capital':
      return; // happen once, at completion
  }
}

function graduate(state: GameState, rng: Rng, c: CustomEntity, kind: 'officers' | 'scholars' | 'officials') {
  const f = state.factions[c.faction];
  const fam = { id: state.families.length, name: `آل ${rng.pick(HOUSE)}`, faction: f.id, kind: kind === 'scholars' ? ('scholarly' as const) : ('noble' as const), prestige: Math.round(rng.range(10, 35)), wealth: Math.round(rng.range(100, 900)), seat: c.spec.location };
  state.families.push(fam);
  const role = kind === 'officers' ? 'commander' : kind === 'scholars' ? 'scholar' : 'courtier';
  const ch = newCharacter(state, rng, f.id, rng.chance(kind === 'officers' ? 0.08 : 0.3) ? 'f' : 'm', Math.round(rng.range(21, 29)), role, fam.id);
  const stat = kind === 'officers' ? 'mar' : kind === 'scholars' ? 'int' : 'ste';
  // the institution's quality shows in its graduates — but talent varies
  ch.stats[stat] = Math.round(clamp(ch.stats[stat] + c.efficiency * 5 + rng.normal(0, 2), 1, 20));
  if (kind === 'officers') ch.stats.mar = Math.max(ch.stats.mar, 8);
  ch.loyalty = Math.round(clamp(ch.loyalty + (c.efficiency - 0.5) * 20 + (f.legitimacy - 50) * 0.2, 5, 95));
  ch.location = c.spec.location;
  ch.origin = { custom: c.id, event: c.originEvent };
  ch.traits = [...ch.traits, kind === 'officers' ? 'خرّيج أكاديمية' : kind === 'scholars' ? 'خرّيج علم' : 'خرّيج ديوان'];
  const e = addEvent(state, 'custom.graduate', [f.id], [f.id], { custom: c.id, name: c.spec.name, char: ch.id, kind, stat: ch.stats[stat] }, { important: ch.stats[stat] >= 16 });
  e.cause = c.originEvent;
  addBio(state, ch.id, `تخرّج في «${c.spec.name}» بـ${state.provinces[c.spec.location]?.settlement.name ?? ''}.`, e.id);
  c.produced.push(ch.id);
  if (c.produced.length > 40) c.produced.splice(0, c.produced.length - 40);
  c.history.push({ day: state.day, text: `تخرّج ${ch.name}${ch.stats[stat] >= 16 ? '، ويُتحدّث عن موهبة نادرة' : ''}.`, event: e.id });
}

function breakthrough(state: GameState, c: CustomEntity) {
  const f = state.factions[c.faction];
  c.breakthroughs++;
  const mine = state.provinces.filter((p) => p.owner === f.id);
  let what = '';
  switch (c.spec.category) {
    case 'military':
      for (const a of state.armies) if (a.faction === f.id) a.equipment = clamp(a.equipment + 0.06, 0, 1);
      what = 'تحسين في السلاح والعتاد';
      break;
    case 'agriculture':
      for (const p of mine) p.farmland = clamp(p.farmland + 0.02, 0, 1);
      what = 'طرق زراعة توسع الأرض المفلوحة';
      break;
    case 'health':
      for (const p of mine) p.health = clamp(p.health + 0.03, 0, 1);
      what = 'علاج يحسّن صحة الناس';
      break;
    case 'education':
    case 'culture':
      for (const p of mine) p.literacy = clamp(p.literacy + 0.01, 0, 0.95);
      what = 'منهج جديد في التعليم';
      break;
    default:
      for (const p of mine) p.prosperity = clamp(p.prosperity + 0.015, 0, 1);
      f.merchantConfidence = clamp(f.merchantConfidence + 3, 0, 100);
      what = 'ابتكار يزيد الإنتاج والتجارة';
  }
  c.history.push({ day: state.day, text: `اكتشاف: ${what}.` });
  ev(state, c, 'custom.breakthrough', { what }, true);
}

// ------------------------------------------------------------------ view

/** What a crown may see of royal creations: its own and joint ones in full. */
export function customsView(state: GameState, fid: number) {
  return state.customs
    .filter((c) => c.faction === fid || c.partnerFaction === fid)
    .map((c) => {
      const d = directorOf(state, c);
      const p = state.provinces[c.spec.location];
      return {
        id: c.id, name: c.spec.name, kind: c.spec.kind, kindAr: KIND_AR[c.spec.kind], category: c.spec.category, categoryAr: CATEGORY_AR[c.spec.category],
        scale: c.spec.scale, scaleAr: SCALE_AR[c.spec.scale], status: c.status, statusAr: STATUS_AR[c.status], purpose: c.spec.purpose,
        location: c.spec.location, town: p?.settlement.name ?? '', joint: c.partnerFaction >= 0, mineFounded: c.faction === fid,
        awaitingMe: c.status === 'awaiting' && c.partnerFaction === fid, share: c.partnerFaction >= 0 ? (c.faction === fid ? c.spec.share ?? 0.5 : 1 - (c.spec.share ?? 0.5)) : 1,
        cost: c.cost, costNow: Math.round(c.costNow), spent: Math.round(c.spent), monthly: c.monthly, funding: c.funding, months: c.months,
        progress: Math.round(c.progress * 1000) / 10, efficiency: Math.round(c.efficiency * 100), staff: c.staff, capacity: c.capacity,
        graduates: c.graduates, produced: c.produced, breakthroughs: c.breakthroughs, founded: dateStr(state, c.founded), foundedDay: c.founded,
        effects: c.spec.effects.map((e) => ({ target: e.target, label: e.target === 'groupLoyalty' && e.group ? `رضا ${GROUP_AR[e.group]}` : e.target === 'grantBuilding' && e.building ? BUILDING_INFO[e.building].ar : EFFECT_AR[e.target] })),
        director: d ? { id: d.id, name: d.name } : null, ministry: PORTFOLIO_AR[MINISTRY[c.spec.category]],
        notes: c.spec.notes ?? null, damaged: Math.round(c.damaged * 100),
        history: c.history.slice(-20).map((h) => ({ date: dateStr(state, h.day), text: h.text })),
      };
    });
}

export const YEAR_DAYS = DAYS_PER_YEAR;
export { otherSeat };
