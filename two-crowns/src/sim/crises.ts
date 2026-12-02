// The crisis generator. Templates fire with probabilities that depend on the
// actual state of a realm (drought, debt, unrest, angry nobles, an ambitious
// empire...). Each offers options with real trade-offs, uncertain outcomes and
// delayed consequences. NPC realms face the very same templates.

import { BUILDING_INFO, DAYS_PER_YEAR, DIFFICULTY, GROUP_AR } from './constants';
import { credit, pay } from './ledger';
import { Rng } from './rng';
import type { Character, Decision, DecisionOption, Faction, GameState, Group, Province } from './types';
import { GROUPS } from './types';
import {
  addEvent, addMemory, addModifier, armiesOf, armySize, charById, clamp, debtOf, gold, hasModifier, isAtWar, neighborsOfFaction,
  nextId, num, popTotal, rulerTitle, seatOfFaction, warsOf, ageOf, enemiesOf, pct, g,
} from './util';
import { foodPrice, defaultOnDebt, creditworthiness } from './economy';
import { declareWar, militaryPower, perceivedPower, addTreaty } from './diplomacy';
import { transferProvince } from './society';
import { BASE_GRAIN_PRICE } from './constants';

export interface Ctx {
  state: GameState;
  f: Faction;
  rng: Rng;
}

export interface Opt {
  id: string;
  label: string;
  desc: string;
  cost?: number;
  ai: number; // base AI preference weight
  run: (c: Ctx, d: any) => string; // returns the outcome narrative
}

export interface Template {
  id: string;
  cat: 'nature' | 'economy' | 'politics' | 'court' | 'military' | 'society' | 'diplomacy';
  cooldown: number; // days before it can fire again for the same realm
  chance: (c: Ctx) => number; // monthly probability
  setup?: (c: Ctx) => any | null;
  title: (c: Ctx, d: any) => string;
  body: (c: Ctx, d: any) => string;
  options: (c: Ctx, d: any) => Opt[];
  urgent?: boolean;
  days?: number; // how long the player has to decide
  /** 3.0 adventure director: what kind of moment this is (default: crisis) */
  tone?: 'crisis' | 'opportunity' | 'personal' | 'mystery';
  /** a short, real "why it matters", built from the current state */
  why?: (c: Ctx, d: any) => string;
}

// ------------------------------------------------------------ effect helpers

const months = (n: number) => n * 30;

export function spendGold(c: Ctx, amount: number): number {
  return pay(c.f, 'decision', Math.max(0, amount));
}
function gainGold(c: Ctx, amount: number, cat: 'confiscation' | 'windfall' | 'grainSale' | 'subsidy' = 'windfall') {
  credit(c.f, cat, Math.max(0, Math.round(amount)));
}
export function groupShock(c: Ctx, grp: Group, v: number, durMonths = 8) {
  c.f.groups[grp].loyalty = clamp(c.f.groups[grp].loyalty + v, 0, 100);
  const id = 'grp_' + grp;
  const ex = c.f.modifiers.find((m) => m.id === id && m.until > c.state.day);
  if (ex) {
    ex.data = { v: clamp((ex.data?.v ?? 0) + v * 0.5, -30, 30) };
    ex.until = Math.max(ex.until, c.state.day + months(durMonths));
  } else c.f.modifiers.push({ id, until: c.state.day + months(durMonths), data: { v: v * 0.5 } });
}
const legit = (c: Ctx, v: number) => (c.f.legitimacy = clamp(c.f.legitimacy + v, 0, 100));
const prestige = (c: Ctx, v: number) => (c.f.prestige = clamp(c.f.prestige + v, 0, 100));
const stab = (c: Ctx, v: number) => (c.f.stability = clamp(c.f.stability + v, 0, 100));
const mconf = (c: Ctx, v: number) => (c.f.merchantConfidence = clamp(c.f.merchantConfidence + v, 0, 100));
const corrupt = (c: Ctx, v: number) => (c.f.corruption = clamp(c.f.corruption + v, 0.02, 0.6));
function schedule(c: Ctx, days: number, kind: string, data: Record<string, any>) {
  c.state.scheduled.push({ id: nextId(c.state), day: c.state.day + days, faction: c.f.id, kind, data });
}
let ownCacheDay = -1;
let ownCacheState: GameState | null = null;
const ownCache = new Map<number, Province[]>();
function own(c: Ctx): Province[] {
  if (ownCacheDay !== c.state.day || ownCacheState !== c.state) {
    ownCache.clear();
    nbCache.clear();
    ownCacheDay = c.state.day;
    ownCacheState = c.state;
  }
  let v = ownCache.get(c.f.id);
  if (!v) {
    v = c.state.provinces.filter((p) => p.owner === c.f.id);
    ownCache.set(c.f.id, v);
  }
  return v;
}
const nbCache = new Map<number, number[]>();
function nbOf(c: Ctx): number[] {
  own(c); // refreshes the day/state stamp and clears stale caches
  let v = nbCache.get(c.f.id);
  if (!v) {
    v = neighborsOfFaction(c.state, c.f.id);
    nbCache.set(c.f.id, v);
  }
  return v;
}
export function invalidateOwnCache() {
  ownCacheDay = -1;
}
function scale(c: Ctx): number {
  // costs scale with the realm's size and prices
  return Math.max(0.4, Math.min(4, own(c).reduce((a, p) => a + popTotal(p), 0) / 800000)) * c.f.priceLevel;
}
function cost(c: Ctx, base: number) {
  return Math.round(base * scale(c));
}
function refundGold(c: Ctx, amount: number) {
  credit(c.f, 'refund', Math.max(0, amount));
}
function ministerFactorFor(c: Ctx, port: 'justice' | 'finance' | 'intelligence') {
  const m = charById(c.state, c.f.council[port]);
  return m && m.alive ? (m.stats[port === 'intelligence' ? 'itg' : port === 'finance' ? 'ste' : 'int'] - 10) / 10 : -0.6;
}
function canPay(c: Ctx, amount: number) {
  return c.f.treasury >= amount;
}
function cd(c: Ctx, id: string, days: number): boolean {
  return c.state.day - (c.f.lastAction['ev_' + id] ?? -99999) >= days;
}
function charName(ch: Character | undefined) {
  return ch ? `${ch.name} ${ch.gender === 'm' ? 'بن' : 'بنت'} ${ch.father}` : 'أحدهم';
}
function provName(p: Province | undefined) {
  return p ? `${p.settlement.name} (${p.name})` : 'إقليم';
}
function sev(c: Ctx) {
  return DIFFICULTY[c.state.settings.difficulty].eventSeverity;
}
function foodMonthsOf(c: Ctx): number {
  let pop = 0;
  let food = c.f.granary;
  for (const p of own(c)) {
    food += p.food;
    pop += popTotal(p);
  }
  return Math.round((food / Math.max(1, pop)) * 10) / 10;
}
function zoneDry(c: Ctx): Province | undefined {
  const dry = own(c).filter((p) => c.state.climate[p.climate].rain < -0.85);
  return dry.sort((a, b) => popTotal(b) - popTotal(a))[0];
}


// ------------------------------------------------------------ helpers for the peaceful-times templates (3.0)

function courtiers(c: Ctx, pred: (x: Character) => boolean = () => true): Character[] {
  return c.state.characters.filter((x) => x.alive && x.faction === c.f.id && x.imprisonedBy < 0 && !x.exiled && x.id !== c.f.ruler && pred(x));
}
/** How another realm feels about us, nudged by what we did (with a memory of why). */
function opinionShift(c: Ctx, other: number, v: number, kind: string) {
  const o = c.state.factions[other];
  if (!o?.alive || !o.relations[c.f.id]) return;
  const r = o.relations[c.f.id];
  r.opinion = clamp(r.opinion + v, -100, 100);
  addMemory(r, c.state.day, kind, v, 0.25);
}
/** A distant realm at peace with us: not a neighbour, not one of the two crowns. */
function farRealm(c: Ctx): number | undefined {
  const nb = new Set(nbOf(c));
  const far = c.state.factions.filter((o) => o.alive && o.id !== c.f.id && !nb.has(o.id) && !o.seat && !isAtWar(c.state, o.id, c.f.id) && o.relations[c.f.id] && o.relations[c.f.id].opinion > -20);
  return far.sort((a, b) => b.prestige - a.prestige || a.id - b.id)[0]?.id;
}
function friendlyNeighbor(c: Ctx): number | undefined {
  const cands = nbOf(c).map((id) => c.state.factions[id]).filter((o) => o?.alive && !o.seat && !isAtWar(c.state, o.id, c.f.id) && o.relations[c.f.id] && o.relations[c.f.id].opinion > -10);
  return cands.sort((a, b) => b.relations[c.f.id].opinion - a.relations[c.f.id].opinion || a.id - b.id)[0]?.id;
}
function riverFarm(c: Ctx): Province | undefined {
  return own(c).filter((p) => p.river && p.controller === c.f.id && p.buildings.irrigation < BUILDING_INFO.irrigation.max && p.terrain !== 'mountains').sort((a, b) => a.buildings.irrigation - b.buildings.irrigation || popTotal(b) - popTotal(a))[0];
}
function youngOfficer(c: Ctx): Character | undefined {
  return courtiers(c, (x) => x.stats.mar >= 12 && ageOf(x, c.state.day) >= 18 && ageOf(x, c.state.day) < 35 && !x.office).sort((a, b) => b.stats.mar - a.stats.mar || a.id - b.id)[0];
}
/** The heir if still a child, otherwise the eldest child of the ruling house between 7 and 16, not yet schooled. */
function youngRoyal(c: Ctx): Character | undefined {
  const fresh = (x: Character) => c.state.day - (c.f.lastAction['heirEdu_' + x.id] ?? -1e9) > 4 * DAYS_PER_YEAR;
  const inAge = (x: Character) => ageOf(x, c.state.day) >= 7 && ageOf(x, c.state.day) <= 16;
  const h = charById(c.state, c.f.heir);
  if (h && h.alive && inAge(h) && fresh(h)) return h;
  return c.state.characters.filter((x) => x.alive && x.faction === c.f.id && x.family === c.f.dynasty && x.id !== c.f.ruler && inAge(x) && fresh(x)).sort((a, b) => a.born - b.born || a.id - b.id)[0];
}
function avgTraining(c: Ctx): number {
  const a = armiesOf(c.state, c.f.id);
  return a.length ? a.reduce((s, x) => s + x.training, 0) / a.length : 0;
}
function famName(c: Ctx, id: number): string {
  return c.state.families.find((x) => x.id === id)?.name ?? 'بيت من الأعيان';
}
function merchantHouses(c: Ctx): [number, number] | null {
  const fams = c.state.families.filter((x) => x.faction === c.f.id && x.id !== c.f.dynasty).map((x) => x.id);
  return fams.length >= 2 ? [fams[0], fams[1]] : null;
}
function couple(c: Ctx): [number, number] | null {
  const single = courtiers(c, (x) => x.spouse < 0 && ageOf(x, c.state.day) >= 18 && ageOf(x, c.state.day) <= 40 && x.role !== 'heir');
  for (const a of single) {
    const b = single.find((y) => y.gender !== a.gender && y.family !== a.family);
    if (b) return [a.id, b.id];
  }
  return null;
}
function marry(c: Ctx, aId: number, bId: number, loyalty: number, memory: number): boolean {
  const a = charById(c.state, aId);
  const b = charById(c.state, bId);
  if (!a || !b || !a.alive || !b.alive || a.spouse >= 0 || b.spouse >= 0) return false;
  a.spouse = b.id;
  b.spouse = a.id;
  for (const x of [a, b]) {
    x.loyalty = clamp(x.loyalty + loyalty, 0, 100);
    addMemory(x, c.state.day, 'wedding', memory, 0.15);
  }
  return true;
}

// ------------------------------------------------------------ templates

export const TEMPLATES: Template[] = [
  // ======================= NATURE =======================
  {
    id: 'drought',
    cat: 'nature',
    cooldown: months(10),
    why: (c, d) => `المطر في ${provName(c.state.provinces[d.prov])} شحيح، والغذاء المخزون يكفي ${num(foodMonthsOf(c))} أشهر؛ ما يُعدّ الآن يفرق بين ضيق ومجاعة.`,
    chance: (c) => (zoneDry(c) ? 0.35 : 0),
    setup: (c) => {
      const p = zoneDry(c);
      return p ? { prov: p.id, years: c.state.climate[p.climate].droughtYears } : null;
    },
    title: (c, d) => (d.years >= 1 ? 'الجفاف يدخل عامه الثاني' : 'السماء تمسك مطرها'),
    body: (c, d) => {
      const p = c.state.provinces[d.prov];
      return `قلّت الأمطار في ${provName(p)} وما حولها، وجفّت الآبار الضحلة، والفلاحون يخشون موسمًا بلا غلّة. ناظر الزراعة يقدّر أن المحصول القادم قد ينقص نقصًا كبيرًا إن استمر الحال. الجفاف لا يُحسم بأمر ملكي، لكن الاستعداد له قد يفرق بين الضيق والمجاعة.`;
    },
    options: (c, d) => [
      { id: 'wells', label: 'برنامج عاجل لحفر الآبار والقنوات', desc: `يكلّف نحو ${gold(cost(c, 900))} ويخفف أثر الجفاف عامًا كاملًا`, cost: cost(c, 900), ai: 1.2, run: (cx) => {
        const paid = spendGold(cx, cost(cx, 900));
        if (paid < cost(cx, 900) * 0.6) return 'لم تكفِ الخزينة إلا لبعض الآبار؛ أثرها محدود.';
        addModifier(cx.f, 'agriRelief', cx.state.day + months(12));
        for (const p of own(cx)) if (cx.state.climate[p.climate].rain < -0.6 && p.buildings.irrigation < 1 && p.terrain !== 'mountains') p.buildings.irrigation = 1;
        groupShock(cx, 'farmers', 6);
        return 'انطلق الحفّارون إلى القرى، وشُقّت قنوات صغيرة تحمل ماء الوادي إلى الحقول العطشى.';
      } },
      { id: 'buy', label: 'شراء الحبوب مبكرًا وتخزينها', desc: 'نملأ الأهراء الآن قبل أن ترتفع الأسعار', cost: cost(c, 700), ai: 1, run: (cx) => {
        const price = foodPrice(cx.state, cx.f);
        const paid = spendGold(cx, cost(cx, 700));
        const rations = Math.round(paid / price);
        cx.f.granary += rations;
        return `اشترى الديوان نحو ${num(rations)} حصة من الحبوب وأودعها الأهراء.`;
      } },
      { id: 'pray', label: 'الدعوة إلى صلاة الاستسقاء', desc: 'تطمئن الناس وترضي المؤسسة الدينية، ولا تغيّر السماء', ai: 0.6, run: (cx) => {
        groupShock(cx, 'clergy', 6);
        legit(cx, 2);
        return 'اجتمع الناس في المصلّيات، وخرج الملك معهم. ارتفعت القلوب، أما الغيم فلم يأتِ بعد.';
      } },
      { id: 'taxcut', label: 'خفض الخراج عن المناطق العطشى', desc: 'يرضي الفلاحين ويقلل دخل الخزينة', ai: 0.8, run: (cx) => {
        cx.f.taxes.land = Math.max(0.03, cx.f.taxes.land - 0.03);
        groupShock(cx, 'farmers', 10);
        return 'صدر المرسوم بتخفيف الخراج، فتنفّس الفلاحون، وتجهّم وزير المال.';
      } },
    ],
  },
  {
    id: 'famine',
    cat: 'nature',
    cooldown: months(4),
    why: (c, d) => `${pct(d.share)} من الناس في أسوأ الأقاليم بلا قوت؛ كل شهر بلا إغاثة يعني موتى وغضبًا يهدد الاستقرار (${num(c.f.stability)}).`,
    urgent: true,
    chance: (c) => (own(c).some((p) => p.famine >= 1.5) ? 0.8 : 0),
    setup: (c) => {
      const hungry = own(c).filter((p) => p.famine >= 1.5).sort((a, b) => b.hungerShare - a.hungerShare);
      if (!hungry.length) return null;
      return { provs: hungry.map((p) => p.id).slice(0, 5), worst: hungry[0].id, share: hungry[0].hungerShare };
    },
    title: () => 'المجاعة تطرق الأبواب',
    body: (c, d) => {
      const p = c.state.provinces[d.worst];
      return `الجوع ينتشر في ${provName(p)} و${num(d.provs.length - 1)} أقاليم أخرى. نحو ${pct(d.share)} من الناس هناك لا يجدون قوت يومهم، والأسعار في الأسواق بلغت ${gold(foodPrice(c.state, c.f) * 100)} لكل مئة حصة. كل شهر يمر يأخذ معه أرواحًا ويزرع غضبًا.`;
    },
    options: (c, d) => [
      { id: 'import', label: 'استيراد الحبوب بأي ثمن', desc: `نحو ${gold(cost(c, 1500))} من الخزينة (أو اقتراض)`, cost: cost(c, 1500), ai: 1.3, run: (cx, dd) => {
        const price = foodPrice(cx.state, cx.f) * 1.3;
        const paid = spendGold(cx, cost(cx, 1500));
        const rations = Math.round(paid / price);
        const per = rations / dd.provs.length;
        for (const id of dd.provs) cx.state.provinces[id].food += per;
        groupShock(cx, 'farmers', 5);
        return paid > 0 ? `وصلت قوافل الحبوب: ${num(rations)} حصة وُزعت على الأقاليم الجائعة.` : 'لم تجد الخزينة ما تشتري به، فلم تصل قوافل.';
      } },
      { id: 'granary', label: 'فتح الأهراء كاملة وفرض التقنين', desc: 'نستنزف المخزون الاحتياطي ونقنن الاستهلاك ستة أشهر', ai: 1, run: (cx, dd) => {
        const give = cx.f.granary * 0.8;
        cx.f.granary -= give;
        for (const id of dd.provs) cx.state.provinces[id].food += give / dd.provs.length;
        cx.f.policies.rationing = true;
        schedule(cx, months(6), 'endRationing', {});
        groupShock(cx, 'artisans', -4);
        return `فُتحت الأهراء وأُخرج منها ${num(give)} حصة، وفُرض التقنين في المدن.`;
      } },
      { id: 'requisition', label: 'مصادرة مخازن الأعيان', desc: 'طعام سريع، وعداوة الأعيان طويلة', ai: 0.6, run: (cx, dd) => {
        const take = own(cx).reduce((a, p) => a + p.pop.nobles * 30, 0);
        for (const id of dd.provs) cx.state.provinces[id].food += take / dd.provs.length;
        groupShock(cx, 'nobles', -18, 18);
        groupShock(cx, 'farmers', 8);
        for (const ch of cx.state.characters) if (ch.alive && ch.faction === cx.f.id && ch.role === 'noble') addMemory(ch, cx.state.day, 'confiscation', -15, 0.2);
        return `فتح الجند مخازن الأعيان وأخرجوا منها ${num(take)} حصة. الأعيان لن ينسوا هذا اليوم.`;
      } },
      { id: 'market', label: 'ترك السوق يعالج الأزمة', desc: 'التجار يربحون، والفقراء يدفعون الثمن', ai: 0.3, run: (cx) => {
        groupShock(cx, 'merchants', 4);
        groupShock(cx, 'farmers', -10);
        legit(cx, -4);
        return 'آثر الديوان ألا يتدخل. ارتفعت الأسعار، وخرج الناس يلعنون المحتكرين والعرش معًا.';
      } },
    ],
  },
  {
    id: 'epidemic',
    cat: 'nature',
    cooldown: months(8),
    why: (c) => `الوباء يقتل ويُغلق الأسواق؛ الصحة العامة وثقة الناس على المحك، والخزينة ${gold(c.f.treasury)}.`,
    urgent: true,
    chance: (c) => (own(c).some((p) => p.disease > 0.04) ? 0.7 : 0),
    setup: (c) => {
      const sick = own(c).filter((p) => p.disease > 0.04).sort((a, b) => b.disease - a.disease);
      return sick.length ? { prov: sick[0].id, n: sick.length, share: sick[0].disease } : null;
    },
    title: () => 'الوباء',
    body: (c, d) => `حمّى خبيثة تنتشر في ${provName(c.state.provinces[d.prov])}${d.n > 1 ? ` و${num(d.n - 1)} أقاليم أخرى` : ''}. الأطباء يقدّرون أن واحدًا من كل ${num(Math.max(2, Math.round(1 / d.share)))} مصاب. القوافل تنقل العدوى أسرع مما تنقل البضائع.`,
    options: (c, d) => [
      { id: 'quarantine', label: 'الحجر وإغلاق الطرق', desc: 'يبطئ الانتشار ويخنق التجارة', ai: 1.1, run: (cx, dd) => {
        for (const p of own(cx)) if (p.disease > 0.01) p.disease *= 0.55;
        addModifier(cx.f, 'banking', cx.state.day + months(2));
        groupShock(cx, 'merchants', -8);
        return 'أُغلقت الطرق، ووقف الحرس على الأبواب. التجار يشتكون، والعدوى تتباطأ.';
      } },
      { id: 'physicians', label: 'استقدام الأطباء وتجهيز البيمارستانات', desc: `نحو ${gold(cost(c, 800))}`, cost: cost(c, 800), ai: 1, run: (cx) => {
        const paid = spendGold(cx, cost(cx, 800));
        const k = paid / Math.max(1, cost(cx, 800));
        for (const p of own(cx)) p.health = clamp(p.health + 0.12 * k, 0, 1);
        groupShock(cx, 'scholars', 5);
        return k > 0.6 ? 'وصل الأطباء ومعهم الأدوية، وفُتحت دور للعلاج في المدن.' : 'لم تكفِ الأموال إلا لعدد قليل من الأطباء.';
      } },
      { id: 'expel', label: 'طرد المرضى خارج الأسوار', desc: 'قسوة قد تنقذ المدينة', ai: 0.4, run: (cx, dd) => {
        cx.state.provinces[dd.prov].disease *= 0.4;
        legit(cx, -6);
        groupShock(cx, 'clergy', -10);
        groupShock(cx, 'farmers', -6);
        return 'أُخرج المرضى إلى خيام خارج الأسوار. نجت المدينة، وبقي العار.';
      } },
      { id: 'pray', label: 'الدعاء وإقامة الصدقات', desc: 'يرفع المعنويات ولا يوقف العدوى', ai: 0.5, run: (cx) => {
        groupShock(cx, 'clergy', 6);
        spendGold(cx, cost(cx, 150));
        return 'امتلأت المساجد بالداعين، ووزعت الصدقات على بيوت المرضى.';
      } },
    ],
  },
  {
    id: 'flood',
    cat: 'nature',
    cooldown: months(14),
    chance: (c) => (own(c).some((p) => p.river && c.state.climate[p.climate].rain > 1.4) ? 0.25 * sev(c) : 0),
    setup: (c) => {
      const p = own(c).find((x) => x.river && c.state.climate[x.climate].rain > 1.4);
      if (!p) return null;
      p.devastation = clamp(p.devastation + 0.25 * sev(c), 0, 1);
      p.food *= 0.7;
      return { prov: p.id };
    },
    title: () => 'فيضان النهر',
    body: (c, d) => `فاض النهر على ضفافه في ${provName(c.state.provinces[d.prov])}، فأغرق الحقول وجرف البيوت الطينية ومخازن الغلال. الطمي سيُخصب الأرض لاحقًا، لكن الناس يحتاجون المأوى الآن.`,
    options: (c) => [
      { id: 'rebuild', label: 'إعادة بناء السدود والبيوت', desc: `نحو ${gold(cost(c, 600))}`, cost: cost(c, 600), ai: 1, run: (cx, dd) => {
        spendGold(cx, cost(cx, 600));
        const p = cx.state.provinces[dd.prov];
        p.devastation = Math.max(0, p.devastation - 0.2);
        groupShock(cx, 'farmers', 6);
        return 'خرج العمال يرفعون السدود ويعيدون البيوت، وأشاد الناس بسرعة الديوان.';
      } },
      { id: 'local', label: 'ترك الأمر لأعيان الإقليم', desc: 'لا كلفة على الخزينة', ai: 0.8, run: (cx, dd) => {
        cx.state.provinces[dd.prov].unrest += 12;
        groupShock(cx, 'nobles', 3);
        return 'تولّى أعيان الإقليم الأمر على طريقتهم، وتفاوتت النجدة بين قرية وأخرى.';
      } },
    ],
  },
  {
    id: 'earthquake',
    cat: 'nature',
    cooldown: months(60),
    chance: (c) => (own(c).some((p) => p.terrain === 'mountains' || p.terrain === 'hills') ? 0.004 * sev(c) : 0),
    setup: (c) => {
      const opts = own(c).filter((p) => p.terrain === 'mountains' || p.terrain === 'hills' || p.neighbors.some((n) => c.state.provinces[n].terrain === 'mountains'));
      if (!opts.length) return null;
      const p = c.rng.pick(opts);
      const before = popTotal(p);
      p.pop.artisans = Math.round(p.pop.artisans * 0.95);
      p.pop.farmers = Math.round(p.pop.farmers * 0.985);
      c.state.demo.deaths += before - popTotal(p);
      p.devastation = clamp(p.devastation + 0.3, 0, 1);
      if (p.buildings.walls > 0 && c.rng.chance(0.5)) p.buildings.walls--;
      return { prov: p.id, dead: before - popTotal(p) };
    },
    title: () => 'الأرض تهتز',
    body: (c, d) => `زلزال عنيف ضرب ${provName(c.state.provinces[d.prov])} قبيل الفجر. تهدمت بيوت وأسوار، ويُقدّر أن ${num(d.dead)} نفسًا قضوا تحت الأنقاض.`,
    options: (c) => [
      { id: 'relief', label: 'إغاثة عاجلة وإعادة إعمار', desc: `نحو ${gold(cost(c, 900))}`, cost: cost(c, 900), ai: 1, run: (cx, dd) => {
        spendGold(cx, cost(cx, 900));
        cx.state.provinces[dd.prov].devastation *= 0.5;
        legit(cx, 3);
        return 'أرسل العرش المؤن والبنائين، وارتفعت الخيام في الساحات حتى تُبنى البيوت.';
      } },
      { id: 'taxfree', label: 'إعفاء الإقليم من الضرائب عامًا', desc: 'دخل أقل ورضا أكبر', ai: 0.8, run: (cx, dd) => {
        const p = cx.state.provinces[dd.prov];
        p.loyalty = clamp(p.loyalty + 15, 0, 100);
        p.unrest = Math.max(0, p.unrest - 15);
        return 'صدر الإعفاء، وشكر الناس العرش وإن طال انتظارهم للإعمار.';
      } },
    ],
  },
  {
    id: 'locusts',
    cat: 'nature',
    cooldown: months(24),
    chance: (c) => {
      const m = Math.floor(c.state.day / 30) % 12;
      return m >= 2 && m <= 4 && own(c).some((p) => c.state.climate[p.climate].rain < -0.3 && (p.terrain === 'steppe' || p.terrain === 'plains')) ? 0.03 * sev(c) : 0;
    },
    setup: (c) => {
      const p = own(c).find((x) => c.state.climate[x.climate].rain < -0.3 && (x.terrain === 'steppe' || x.terrain === 'plains'));
      if (!p) return null;
      return { zone: p.climate, prov: p.id };
    },
    title: () => 'سحابة الجراد',
    body: (c, d) => `أسراب جراد هائلة تقترب من ${provName(c.state.provinces[d.prov])} آتية من البادية. ما لم يُفعل شيء الآن ستأكل الزرع قبل حصاده.`,
    options: (c) => [
      { id: 'mobilize', label: 'تسخير الفلاحين لحرق الأسراب', desc: 'ينقذ جزءًا من المحصول ويرهق القرى', ai: 1, run: (cx, dd) => {
        cx.state.climate[dd.zone].locusts = Math.max(cx.state.climate[dd.zone].locusts, 0.2);
        groupShock(cx, 'farmers', -4);
        return 'اشتعلت النيران في الحقول المتاخمة، وانحسر الجراد بعد أن أخذ نصيبه.';
      } },
      { id: 'bounty', label: 'جائزة لكل كيس جراد', desc: `نحو ${gold(cost(c, 300))}`, cost: cost(c, 300), ai: 0.9, run: (cx, dd) => {
        spendGold(cx, cost(cx, 300));
        cx.state.climate[dd.zone].locusts = Math.max(cx.state.climate[dd.zone].locusts, 0.15);
        groupShock(cx, 'farmers', 4);
        return 'خرج الصغار والكبار يجمعون الجراد ليقبضوا الجائزة؛ نجا معظم الزرع.';
      } },
      { id: 'nothing', label: 'لا شيء يُفعل أمام قضاء السماء', desc: 'خسارة كبيرة في الغلّة', ai: 0.2, run: (cx, dd) => {
        cx.state.climate[dd.zone].locusts = Math.max(cx.state.climate[dd.zone].locusts, 0.55);
        return 'مرّ الجراد كالريح السوداء، ولم يترك خلفه إلا السوق العارية.';
      } },
    ],
  },
  {
    id: 'goodHarvest',
    cat: 'nature',
    cooldown: months(12),
    tone: 'opportunity',
    chance: (c) => {
      const m = Math.floor(c.state.day / 30) % 12;
      const wet = own(c).filter((p) => c.state.climate[p.climate].rain > 0.7).length;
      return m === 6 && wet > own(c).length / 2 ? 0.6 : 0;
    },
    title: () => 'موسم الخير',
    body: () => 'جاءت الأمطار في وقتها، وامتلأت البيادر. لدى الديوان فائض يمكن بيعه أو ادخاره لسنوات عجاف قد تأتي.',
    options: (c) => [
      { id: 'sell', label: 'بيع الفائض للتجار الأجانب', desc: 'ذهب الآن', ai: 0.9, run: (cx) => {
        const amount = Math.min(cx.f.granary * 0.3, 200000);
        cx.f.granary -= amount;
        gainGold(cx, amount * BASE_GRAIN_PRICE * cx.f.priceLevel * 0.9, 'grainSale');
        return `بيع ${num(amount)} حصة من الفائض، وامتلأت الخزينة قليلًا.`;
      } },
      { id: 'store', label: 'ادخار الفائض في الأهراء', desc: 'أمان للسنوات القادمة', ai: 1, run: (cx) => {
        const add = own(cx).reduce((a, p) => a + p.food * 0.15, 0);
        for (const p of own(cx)) p.food *= 0.85;
        cx.f.granary += add;
        return `نُقلت ${num(add)} حصة إلى أهراء الدولة.`;
      } },
      { id: 'feast', label: 'إقامة عيد الحصاد', desc: 'فرح عام وكلفة معقولة', cost: cost(c, 250), ai: 0.6, run: (cx) => {
        spendGold(cx, cost(cx, 250));
        groupShock(cx, 'farmers', 8);
        legit(cx, 2);
        return 'أقيم عيد الحصاد في الساحات، ورقص الفلاحون حتى الفجر.';
      } },
    ],
  },

  // ======================= ECONOMY =======================
  {
    id: 'bankingCrisis',
    cat: 'economy',
    cooldown: months(30),
    urgent: true,
    chance: (c) => (c.f.merchantConfidence < 35 && debtOf(c.f) > 8000 ? 0.06 * sev(c) : 0),
    setup: (c) => {
      const fam = c.state.families.find((x) => x.faction === c.f.id && x.kind === 'merchant');
      return { house: fam?.name ?? 'بيت المال الأكبر' };
    },
    title: () => 'انهيار بيت مال',
    body: (c, d) => `${d.house} أعلن عجزه عن رد ودائع التجار. الذعر ينتشر في الأسواق، والناس يتزاحمون لسحب أموالهم من الصيارفة. إن سقط هذا البيت فقد تتبعه بيوت أخرى.`,
    options: (c) => [
      { id: 'bailout', label: 'إنقاذه من الخزينة', desc: `نحو ${gold(cost(c, 2500))}`, cost: cost(c, 2500), ai: 0.9, run: (cx) => {
        const paid = spendGold(cx, cost(cx, 2500));
        cx.f.merchantCapital += paid;
        if (paid >= cost(cx, 2500) * 0.8) {
          mconf(cx, 15);
          groupShock(cx, 'merchants', 10);
          return 'دفع الديوان الودائع، وعاد الهدوء إلى الأسواق.';
        }
        mconf(cx, -5);
        return 'لم يكفِ ما دفعه الديوان، وتأجل الانهيار ولم يُمنع.';
      } },
      { id: 'fail', label: 'تركه يسقط', desc: 'لا كلفة مباشرة، وأزمة ائتمان طويلة', ai: 0.8, run: (cx) => {
        cx.f.merchantCapital *= 0.6;
        addModifier(cx.f, 'banking', cx.state.day + months(12));
        mconf(cx, -12);
        groupShock(cx, 'merchants', -12);
        return 'سقط البيت وجرّ معه صيارفة صغارًا. شحّ الائتمان وكسدت الأسواق.';
      } },
      { id: 'seize', label: 'مصادرة أصوله لصالح الخزينة', desc: 'مال سريع وسمعة سيئة', ai: 0.4, run: (cx) => {
        const take = Math.round(cx.f.merchantCapital * 0.2);
        cx.f.merchantCapital -= take;
        gainGold(cx, take, 'confiscation');
        mconf(cx, -25);
        groupShock(cx, 'merchants', -25, 24);
        legit(cx, -3);
        return `صودرت أصول البيت (${gold(take)}). لن يثق التجار بالعرش لسنوات.`;
      } },
    ],
  },
  {
    id: 'creditors',
    cat: 'economy',
    cooldown: months(8),
    why: (c) => `الدين ${gold(debtOf(c.f))} والخزينة ${gold(c.f.treasury)}؛ سمعة المملكة عند الدائنين تحدد ثمن كل قرض قادم.`,
    urgent: true,
    chance: (c) => (c.f.loans.some((l) => l.missed >= 1.5) ? 0.6 : 0),
    setup: (c) => {
      const l = c.f.loans.find((x) => x.missed >= 1.5);
      return l ? { loan: l.id, lender: l.lender.name, principal: l.principal } : null;
    },
    title: () => 'الدائنون على الباب',
    body: (c, d) => `${d.lender} يطالب بأقساط متأخرة عن دين أصله ${gold(d.principal)}. رسولهم يقول إن صبرهم نفد، وإن لم يُدفع شيء فسيعلنون أن العرش لا يفي بديونه.`,
    options: (c, d) => [
      { id: 'pay', label: 'دفع ما يمكن الآن', desc: 'نقتطع من الخزينة ما يرضيهم', ai: 1, run: (cx, dd) => {
        const l = cx.f.loans.find((x) => x.id === dd.loan);
        if (!l) return 'كان الدين قد سُوّي.';
        const due = l.principal * 0.1;
        const paid = pay(cx.f, 'principal', due);
        l.principal -= paid;
        if (l.lender.kind === 'merchants') cx.f.merchantCapital += paid;
        else credit(cx.state.factions[l.lender.id], 'loanReturn', paid);
        if (paid >= due * 0.9) {
          l.missed = 0;
          return `دُفع ${gold(paid)} فهدأ الدائنون مؤقتًا.`;
        }
        return 'لم يكن في الخزينة ما يكفي، فانصرف الرسول غاضبًا.';
      } },
      { id: 'renegotiate', label: 'إعادة التفاوض على الأجل', desc: 'نمد الأجل مقابل فائدة أعلى', ai: 0.9, run: (cx, dd) => {
        const l = cx.f.loans.find((x) => x.id === dd.loan);
        if (!l) return 'كان الدين قد سُوّي.';
        const ok = cx.rng.chance(0.35 + creditworthiness(cx.state, cx.f) * 0.5);
        if (ok) {
          l.missed = 0;
          l.dueDay = cx.state.day + DAYS_PER_YEAR * 2;
          l.rate = Math.min(0.35, l.rate + 0.03);
          return `قبل الدائنون مدّ الأجل عامين بفائدة ${pct(l.rate)}.`;
        }
        return 'رفض الدائنون؛ فهم لا يثقون بوعود جديدة.';
      } },
      { id: 'repudiate', label: 'التنصل من الدين', desc: 'نوفر المال ونخسر الثقة لسنوات', ai: 0.3, run: (cx, dd) => {
        const l = cx.f.loans.find((x) => x.id === dd.loan);
        if (l) defaultOnDebt(cx.state, cx.f, [l]);
        return 'أعلن الديوان أن هذا الدين باطل. هلّل بعض الأعيان، واسودّت وجوه التجار.';
      } },
    ],
  },
  {
    id: 'priceRiots',
    cat: 'economy',
    cooldown: months(8),
    urgent: true,
    chance: (c) => (foodPrice(c.state, c.f) / (BASE_GRAIN_PRICE * c.f.priceLevel) > 2.2 ? 0.4 * sev(c) : 0),
    setup: (c) => ({ prov: c.f.capital }),
    title: () => 'غضب الخبز',
    body: (c) => `تجمّع الناس أمام أفران ${c.state.provinces[c.f.capital].settlement.name} بعد أن تضاعف سعر الرغيف. حطّموا دكاكين بعض الخبازين واتهموا التجار بالاحتكار. الحرس ينتظر الأوامر.`,
    options: (c) => [
      { id: 'controls', label: 'تسعير الحبوب بمرسوم', desc: 'يرضي العامة ويغضب التجار ويقلل الاستيراد', ai: 0.9, run: (cx) => {
        cx.f.policies.priceControls = true;
        groupShock(cx, 'artisans', 8);
        groupShock(cx, 'merchants', -10);
        return 'صدر مرسوم التسعير. هدأ الشارع، وبدأ التجار يخفون بضاعتهم.';
      } },
      { id: 'bread', label: 'توزيع الخبز مجانًا', desc: `نحو ${gold(cost(c, 500))}`, cost: cost(c, 500), ai: 1, run: (cx) => {
        spendGold(cx, cost(cx, 500));
        const cap = cx.state.provinces[cx.f.capital];
        cap.food += popTotal(cap) * 0.5;
        cap.unrest = Math.max(0, cap.unrest - 15);
        groupShock(cx, 'artisans', 6);
        return 'خرجت عربات الخبز من مطابخ القصر، وانفضّ الجمع.';
      } },
      { id: 'suppress', label: 'تفريق الحشود بالقوة', desc: 'هدوء سريع ودم في الشوارع', ai: 0.5, run: (cx) => {
        const cap = cx.state.provinces[cx.f.capital];
        cap.unrest = Math.max(0, cap.unrest - 10);
        legit(cx, -5);
        groupShock(cx, 'artisans', -12);
        groupShock(cx, 'scholars', -5);
        const before = cap.pop.artisans;
        cap.pop.artisans = Math.round(before * 0.998);
        cx.state.demo.killed += before - cap.pop.artisans;
        return 'تقدم الحرس بالعصي والسيوف. خلت الساحة، وامتلأت البيوت بالحقد.';
      } },
    ],
  },
  {
    id: 'bandits',
    cat: 'economy',
    cooldown: months(14),
    why: (c) => `ثقة التجار ${num(c.f.merchantConfidence)} من مئة؛ الطرق غير الآمنة تخنق التجارة وتغضب الأقاليم.`,
    chance: (c) => (c.state.tradeRoutes.some((r) => r.path.some((p) => c.state.provinces[p].owner === c.f.id && c.state.provinces[p].unrest > 35)) ? 0.06 : 0),
    setup: (c) => {
      const r = c.state.tradeRoutes.find((x) => x.path.some((p) => c.state.provinces[p].owner === c.f.id && c.state.provinces[p].unrest > 35));
      return r ? { route: r.id, name: r.name } : null;
    },
    title: () => 'قطّاع الطرق',
    body: (c, d) => `عصابات مسلحة تهاجم القوافل على ${d.name}. التجار يطالبون بالحماية، وبعضهم بدأ يسلك طرقًا أطول عبر ممالك أخرى.`,
    options: (c) => [
      { id: 'troops', label: 'إرسال سرية لتطهير الطريق', desc: `نحو ${gold(cost(c, 350))} وانشغال بعض الجند`, cost: cost(c, 350), ai: 1, run: (cx) => {
        spendGold(cx, cost(cx, 350));
        const ok = cx.rng.chance(0.7);
        if (ok) {
          groupShock(cx, 'merchants', 8);
          return 'طاردت السرية العصابات إلى شعاب الجبال، وعادت القوافل تسير آمنة.';
        }
        groupShock(cx, 'soldiers', -4);
        return 'وقعت السرية في كمين، وعادت بخسائر. العصابات ما تزال طليقة.';
      } },
      { id: 'pay', label: 'دفع الإتاوة لشيوخ القبائل', desc: `نحو ${gold(cost(c, 200))} سنويًا لحماية الطريق`, cost: cost(c, 200), ai: 0.8, run: (cx) => {
        spendGold(cx, cost(cx, 200));
        groupShock(cx, 'merchants', 4);
        prestige(cx, -2);
        return 'قبض الشيوخ المال وأقسموا أن يحموا الطريق — هذا العام على الأقل.';
      } },
      { id: 'ignore', label: 'تجاهل الأمر', desc: 'التجارة ستعاني', ai: 0.3, run: (cx) => {
        mconf(cx, -8);
        addModifier(cx.f, 'piracy', cx.state.day + months(8));
        return 'تُرك الطريق لمصيره، وتضاءلت القوافل.';
      } },
    ],
  },
  {
    id: 'mine',
    cat: 'economy',
    cooldown: months(120),
    tone: 'opportunity',
    chance: (c) => (own(c).some((p) => p.terrain === 'mountains' || p.terrain === 'hills') ? 0.003 : 0),
    setup: (c) => {
      const p = c.rng.pick(own(c).filter((x) => x.terrain === 'mountains' || x.terrain === 'hills'));
      return p ? { prov: p.id } : null;
    },
    title: () => 'عرق فضة في الجبل',
    body: (c, d) => `رعاة في ${provName(c.state.provinces[d.prov])} وجدوا عروق فضة في شق صخري. الخبراء يقولون إنها تستحق الاستثمار، لكن لا أحد يعرف عمقها حقًا.`,
    options: (c) => [
      { id: 'crown', label: 'استثمار التاج في المنجم', desc: `نحو ${gold(cost(c, 1200))} الآن، وعائد غير مؤكد`, cost: cost(c, 1200), ai: 1, run: (cx, dd) => {
        const paid = spendGold(cx, cost(cx, 1200));
        if (paid < cost(cx, 1200) * 0.8) return 'لم يتوفر المال الكافي، فبقي المنجم حلمًا.';
        const rich = cx.rng.chance(0.55);
        schedule(cx, months(cx.rng.int(8, 14)), 'mineYield', { rich, prov: dd.prov, invested: paid });
        return 'بدأ الحفر، وسيظهر بعد أشهر إن كانت الفضة تستحق.';
      } },
      { id: 'noble', label: 'منح الامتياز لأحد الأعيان', desc: 'رضا الأعيان ونصيب صغير للخزينة', ai: 0.8, run: (cx) => {
        groupShock(cx, 'nobles', 10);
        schedule(cx, months(10), 'mineRoyalty', { amount: cost(cx, 400) });
        return 'نال أحد البيوت الكبيرة الامتياز، ووعد بخُمس الريع للخزينة.';
      } },
    ],
  },
  {
    id: 'smuggling',
    cat: 'economy',
    cooldown: months(20),
    chance: (c) => (c.f.corruption > 0.2 ? 0.03 : 0.01),
    setup: (c) => {
      const off = c.state.characters.filter((x) => x.alive && x.faction === c.f.id && x.office);
      if (!off.length) return null;
      const accused = c.rng.pick(off);
      return { char: accused.id, guilty: accused.secret === 'embezzler' || c.rng.chance(0.3) };
    },
    title: () => 'فضيحة في الديوان',
    body: (c, d) => `وثائق مسرّبة تتهم ${charName(charById(c.state, d.char))}، صاحب منصب في الديوان، بحماية مهرّبين وتقاسم أرباحهم. الأدلة ليست قاطعة، والرجل ينكر.`,
    options: (c, d) => [
      { id: 'investigate', label: 'تحقيق رسمي', desc: `نحو ${gold(cost(c, 120))}؛ قد يستغرق وقتًا`, cost: cost(c, 120), ai: 1, run: (cx, dd) => {
        spendGold(cx, cost(cx, 120));
        const ch = charById(cx.state, dd.char)!;
        const found = dd.guilty && cx.rng.chance(0.75);
        if (found) {
          corrupt(cx, -0.04);
          ch.secret = 'none';
          if (!ch.exposedTo.includes(cx.f.id)) ch.exposedTo.push(cx.f.id);
          ch.imprisonedBy = cx.f.id;
          if (ch.office) {
            cx.f.council[ch.office] = -1;
            ch.office = undefined;
          }
          const recovered = Math.round(ch.wealth * 0.6);
          ch.wealth -= recovered;
          gainGold(cx, recovered, 'confiscation');
          legit(cx, 3);
          return `ثبتت التهمة. سُجن ${ch.name} واسترد الديوان ${gold(recovered)}.`;
        }
        addMemory(ch, cx.state.day, 'accused', dd.guilty ? -5 : -15, 0.3);
        return dd.guilty ? 'لم يجد المحققون ما يكفي، والرجل يبتسم في مجلسه.' : 'انتهى التحقيق ببراءته، وبقي في نفسه شيء من الإهانة.';
      } },
      { id: 'dismiss', label: 'عزله فورًا', desc: 'حسم سريع وربما ظلم', ai: 0.6, run: (cx, dd) => {
        const ch = charById(cx.state, dd.char)!;
        if (ch.office) {
          cx.f.council[ch.office] = -1;
          ch.office = undefined;
        }
        addMemory(ch, cx.state.day, 'dismissed', -30, 0.1);
        corrupt(cx, dd.guilty ? -0.03 : 0);
        return `عُزل ${ch.name}. ${dd.guilty ? 'وهدأت الألسن.' : 'ويهمس بعضهم أنه كان كبش فداء.'}`;
      } },
      { id: 'ignore', label: 'تجاهل التسريبات', desc: 'الصمت يحمي الاستقرار ويغذي الفساد', ai: 0.4, run: (cx) => {
        corrupt(cx, 0.03);
        groupShock(cx, 'scholars', -4);
        return 'طُويت الأوراق، واستمر الحال على ما هو عليه.';
      } },
    ],
  },

  // ======================= POLITICS & COURT =======================
  {
    id: 'nobleDemands',
    cat: 'politics',
    cooldown: months(14),
    why: (c) => `ولاء الأعيان ${num(c.f.groups.nobles.loyalty)} من مئة؛ إن غضبوا ثقلت الجباية وكثرت المؤامرات.`,
    chance: (c) => (c.f.groups.nobles.loyalty < 40 ? 0.12 * sev(c) : 0),
    setup: (c) => {
      const n = c.state.characters.filter((x) => x.alive && x.faction === c.f.id && x.role === 'noble' && x.imprisonedBy < 0);
      if (!n.length) return null;
      const lead = n.sort((a, b) => b.reputation - a.reputation)[0];
      return { char: lead.id };
    },
    title: () => 'عريضة الأعيان',
    body: (c, d) => `اجتمع كبار الأعيان في دار ${charName(charById(c.state, d.char))} ورفعوا عريضة يطالبون فيها بمقاعد في المجلس وتخفيف ما يدفعونه للخزينة. يقولون إنهم سند العرش، ويلمّحون إلى أن السند قد يميل.`,
    options: (c, d) => [
      { id: 'seat', label: 'منحهم مقعدًا في المجلس', desc: 'رضا الأعيان مقابل تقييد سلطة التاج', ai: 1, run: (cx, dd) => {
        groupShock(cx, 'nobles', 15, 18);
        groupShock(cx, 'officials', -5);
        addModifier(cx.f, 'nobleCouncil', cx.state.day + months(36));
        const ch = charById(cx.state, dd.char);
        if (ch) addMemory(ch, cx.state.day, 'honored', 20, 0.2);
        return 'دخل الأعيان المجلس. سيكون لكل قرار كبير ثمن تفاوضي من الآن.';
      } },
      { id: 'gold', label: 'شراء ولائهم بالمال', desc: `نحو ${gold(cost(c, 700))}`, cost: cost(c, 700), ai: 0.8, run: (cx) => {
        const paid = spendGold(cx, cost(cx, 700));
        groupShock(cx, 'nobles', paid > cost(cx, 600) ? 10 : 3);
        return 'وُزعت العطايا. الولاء المشترى يدوم ما دام المال يجري.';
      } },
      { id: 'refuse', label: 'رفض العريضة', desc: 'هيبة التاج ومخاطرة المؤامرات', ai: 0.6, run: (cx, dd) => {
        groupShock(cx, 'nobles', -10, 12);
        prestige(cx, 2);
        const ch = charById(cx.state, dd.char);
        if (ch) addMemory(ch, cx.state.day, 'rebuffed', -20, 0.15);
        return 'رُدّت العريضة بختم ملكي جاف. غادر الأعيان صامتين.';
      } },
      { id: 'arrest', label: 'اعتقال رأس الحركة', desc: 'رعب يكسر الحركة أو يشعلها', ai: 0.3, run: (cx, dd) => {
        const ch = charById(cx.state, dd.char);
        if (ch) ch.imprisonedBy = cx.f.id;
        groupShock(cx, 'nobles', -18, 18);
        for (const x of cx.state.characters) if (x.alive && x.faction === cx.f.id && x.role === 'noble') addMemory(x, cx.state.day, 'fear', -12, 0.2);
        const backfire = cx.rng.chance(0.35);
        if (backfire) {
          const p = cx.state.provinces.find((q) => q.owner === cx.f.id && q.id !== cx.f.capital && q.loyalty < 60);
          if (p && !p.rebels) p.rebels = { strength: Math.round(popTotal(p) * 0.02), cause: 'noble', leader: dd.char, progress: 20, since: cx.state.day };
          return 'اعتُقل الرجل، لكن أتباعه حملوا السلاح في الأطراف.';
        }
        return 'اعتُقل الرجل في جوف الليل، وصمت الباقون خوفًا.';
      } },
    ],
  },
  {
    id: 'pretenderAsks',
    cat: 'court',
    cooldown: months(24),
    why: () => 'مدّعٍ للعرش يعرف نسبه كثيرون؛ إرضاؤه قد يشتري الهدوء أو يغذي طموحه، وإقصاؤه قد يصنع منه شهيدًا.',
    chance: (c) => (c.state.characters.some((x) => x.alive && x.faction === c.f.id && x.secret === 'pretender' && x.imprisonedBy < 0 && x.role !== 'ruler') ? 0.07 : 0),
    setup: (c) => {
      const ch = c.state.characters.find((x) => x.alive && x.faction === c.f.id && x.secret === 'pretender' && x.imprisonedBy < 0 && x.role !== 'ruler');
      const p = own(c).filter((x) => x.id !== c.f.capital).sort((a, b) => popTotal(b) - popTotal(a))[0];
      return ch && p ? { char: ch.id, prov: p.id } : null;
    },
    title: () => 'ابن العم يطلب ولاية',
    body: (c, d) => `${charName(charById(c.state, d.char))}، من بيت الأسرة الحاكمة، يطلب ولاية ${provName(c.state.provinces[d.prov])}. يقول إنه يريد أن يخدم العرش، ومن حوله من يرى في عينيه طموحًا أبعد من الولاية.`,
    options: (c) => [
      { id: 'grant', label: 'منحه الولاية', desc: 'يرضيه الآن، ويمنحه قاعدة نفوذ', ai: 0.7, run: (cx, dd) => {
        const ch = charById(cx.state, dd.char)!;
        ch.location = dd.prov;
        ch.role = 'noble';
        addMemory(ch, cx.state.day, 'granted', 25, 0.15);
        return `صار ${ch.name} واليًا. الوقت وحده سيكشف ما في قلبه.`;
      } },
      { id: 'deny', label: 'رفض الطلب بلطف', desc: 'نحرمه القاعدة، ونجرح كبرياءه', ai: 0.8, run: (cx, dd) => {
        const ch = charById(cx.state, dd.char)!;
        addMemory(ch, cx.state.day, 'denied', -18, 0.15);
        return `اعتذر العرش عن طلبه. ابتسم ${ch.name} وانحنى، ولم يقل شيئًا.`;
      } },
      { id: 'embassy', label: 'تعيينه سفيرًا في بلاط بعيد', desc: 'نبعده بشرف، وقد يجد هناك حلفاء', ai: 0.9, run: (cx, dd) => {
        const ch = charById(cx.state, dd.char)!;
        ch.exiled = true;
        addMemory(ch, cx.state.day, 'sentAway', -8, 0.2);
        schedule(cx, months(cx.rng.int(18, 36)), 'pretenderReturns', { char: ch.id });
        return `رحل ${ch.name} في موكب السفارة. البعد قد يطفئ الطموح أو يذكيه.`;
      } },
      { id: 'marry', label: 'تزويجه من بيت موالٍ', desc: 'روابط الدم قد تروّض الطموح', ai: 0.6, run: (cx, dd) => {
        const ch = charById(cx.state, dd.char)!;
        ch.pers.ambition = clamp(ch.pers.ambition - 0.2, 0, 1);
        addMemory(ch, cx.state.day, 'married', 10, 0.2);
        spendGold(cx, cost(cx, 150));
        return `أقيم عرس ${ch.name} على ابنة بيت موالٍ. هدأ قليلًا، أو هكذا يبدو.`;
      } },
    ],
  },
  {
    id: 'accusation',
    cat: 'court',
    cooldown: months(14),
    why: () => 'تهمة بين وزيرين: إن صدقت فالفساد في المجلس، وإن كذبت فالظلم يفرّق البلاط. والحقيقة غير معلومة بعد.',
    tone: 'mystery',
    chance: () => 0.025,
    setup: (c) => {
      const mins = c.state.characters.filter((x) => x.alive && x.faction === c.f.id && x.office);
      if (mins.length < 2) return null;
      const a = c.rng.pick(mins);
      const b = c.rng.pick(mins.filter((x) => x.id !== a.id));
      return { accuser: a.id, accused: b.id, truth: b.secret === 'foreignAgent' || b.secret === 'embezzler' };
    },
    title: () => 'وزير يتهم وزيرًا',
    body: (c, d) => `${charName(charById(c.state, d.accuser))} يتهم زميله ${charName(charById(c.state, d.accused))} بالخيانة والتواطؤ مع جهات أجنبية. التهمة خطيرة، وبين الرجلين خصومة قديمة.`,
    options: (c) => [
      { id: 'investigate', label: 'تحقيق صاحب الخبر', desc: `نحو ${gold(cost(c, 150))}`, cost: cost(c, 150), ai: 1, run: (cx, dd) => {
        spendGold(cx, cost(cx, 150));
        const acc = charById(cx.state, dd.accused)!;
        const accuser = charById(cx.state, dd.accuser)!;
        const spy = charById(cx.state, cx.f.council.intelligence);
        const skill = spy ? spy.stats.itg : 4;
        const right = cx.rng.chance(0.5 + skill * 0.02);
        const verdict = right ? dd.truth : !dd.truth;
        if (verdict) {
          acc.imprisonedBy = cx.f.id;
          if (acc.office) cx.f.council[acc.office] = -1;
          acc.office = undefined;
          if (!acc.exposedTo.includes(cx.f.id)) acc.exposedTo.push(cx.f.id);
          return dd.truth ? `ثبتت التهمة، وسُجن ${acc.name}. كان المتهِم محقًا.` : `أدانه التحقيق وسُجن ${acc.name}، لكن بعض الشهود تراجعوا لاحقًا… ربما ظُلم.`;
        }
        addMemory(accuser, cx.state.day, 'discredited', -10, 0.2);
        return dd.truth ? `برّأ التحقيق ${acc.name}. صاحب الخبر مطمئن، وأنت لا تعرف إن كان مطمئنًا عن حق.` : `برّأ التحقيق ${acc.name}، وخسر المتهِم شيئًا من مكانته.`;
      } },
      { id: 'trust', label: 'الثقة بالمتهَم وتوبيخ المتهِم', desc: 'نحفظ تماسك المجلس', ai: 0.6, run: (cx, dd) => {
        addMemory(charById(cx.state, dd.accuser)!, cx.state.day, 'rebuked', -15, 0.2);
        addMemory(charById(cx.state, dd.accused)!, cx.state.day, 'defended', 12, 0.2);
        return 'وبّخ العرش المتهِم علنًا. إن كانت التهمة صادقة فقد أُغلق بابها.';
      } },
      { id: 'dismissBoth', label: 'عزل الاثنين', desc: 'نتخلص من الخصومة ونخسر خبرتهما', ai: 0.4, run: (cx, dd) => {
        for (const id of [dd.accuser, dd.accused]) {
          const ch = charById(cx.state, id)!;
          if (ch.office) cx.f.council[ch.office] = -1;
          ch.office = undefined;
          addMemory(ch, cx.state.day, 'dismissed', -20, 0.15);
        }
        return 'خلا مقعدان في المجلس. الوزراء الباقون تعلّموا أن الخصومة مكلفة.';
      } },
    ],
  },
  {
    id: 'clergyDemand',
    cat: 'society',
    cooldown: months(20),
    chance: (c) => (c.f.groups.clergy.loyalty < 40 && !c.f.policies.religiousPatronage ? 0.08 : 0.01),
    title: () => 'المنابر تعاتب العرش',
    body: () => 'كبار رجال الدين يشكون قلة الأوقاف وتساهل الدولة في أمور يرونها من صميم الدين. بعض الخطباء بدأوا يلمّحون في خطب الجمعة إلى أن العرش نسي واجبه.',
    options: (c) => [
      { id: 'patron', label: 'تبنّي رعاية الأوقاف', desc: 'شرعية أعلى وكلفة دائمة', ai: 1, run: (cx) => {
        cx.f.policies.religiousPatronage = true;
        groupShock(cx, 'clergy', 14);
        groupShock(cx, 'merchants', -3);
        return 'صدر مرسوم الأوقاف، وعادت المنابر تدعو للعرش.';
      } },
      { id: 'gift', label: 'هبة لمرة واحدة', desc: `نحو ${gold(cost(c, 300))}`, cost: cost(c, 300), ai: 0.8, run: (cx) => {
        spendGold(cx, cost(cx, 300));
        groupShock(cx, 'clergy', 8);
        return 'وصلت الهبة إلى المساجد والمدارس، وخفّت حدة الخطب.';
      } },
      { id: 'warn', label: 'تحذير الخطباء من التحريض', desc: 'نحفظ الهيبة ونخاطر بالشرعية', ai: 0.4, run: (cx) => {
        groupShock(cx, 'clergy', -12, 14);
        legit(cx, -4);
        addModifier(cx.f, 'censorship', cx.state.day + months(12));
        return 'أُبلغ الخطباء بأن للعرش آذانًا في كل مسجد. صمتوا، وصمت معهم شيء من محبة الناس.';
      } },
    ],
  },
  {
    id: 'scholarsPetition',
    cat: 'society',
    cooldown: months(24),
    chance: (c) => (c.f.groups.scholars.loyalty < 45 ? 0.05 : 0.015),
    title: () => 'العلماء يطلبون مدرسة',
    body: () => 'وفد من العلماء والكتّاب يطلب تمويل مدرسة كبرى وخزانة كتب في العاصمة. يقولون إن الدولة التي لا تعلّم أبناءها تستورد عقولها من خصومها.',
    options: (c) => [
      { id: 'fund', label: 'تمويل المدرسة', desc: `نحو ${gold(cost(c, 700))}`, cost: cost(c, 700), ai: 0.9, run: (cx) => {
        const paid = spendGold(cx, cost(cx, 700));
        if (paid >= cost(cx, 600)) {
          const cap = cx.state.provinces[cx.f.capital];
          cap.buildings.madrasa = Math.min(3, cap.buildings.madrasa + 1);
          groupShock(cx, 'scholars', 12);
          return 'وُضع حجر أساس المدرسة الكبرى، وتنافس الخطاطون على كتابة اسم العرش على بابها.';
        }
        return 'لم تكفِ الأموال، فوُعد العلماء بالعام القادم.';
      } },
      { id: 'later', label: 'الوعد بالنظر لاحقًا', desc: 'لا كلفة الآن', ai: 0.8, run: (cx) => {
        groupShock(cx, 'scholars', -5);
        return 'خرج الوفد بوعد غامض، وعادوا إلى مجالسهم ينتقدون.';
      } },
    ],
  },
  {
    id: 'rulerIll',
    cat: 'court',
    cooldown: months(10),
    urgent: true,
    chance: (c) => {
      const r = charById(c.state, c.f.ruler);
      return r && r.health < 0.45 ? 0.3 : 0;
    },
    title: () => 'العرش على فراش المرض',
    body: (c) => `${rulerTitle(c.state, c.f)} طريح الفراش منذ أيام، والحمّى لا تفارقه. الأطباء مختلفون، والبلاط يهمس بأسماء من قد يخلفه.`,
    options: (c) => [
      { id: 'physicians', label: 'استدعاء أمهر أطباء الممالك', desc: `نحو ${gold(cost(c, 300))}`, cost: cost(c, 300), ai: 1, run: (cx) => {
        spendGold(cx, cost(cx, 300));
        const r = charById(cx.state, cx.f.ruler)!;
        const ok = cx.rng.chance(0.65);
        r.health = clamp(r.health + (ok ? 0.3 : 0.08), 0, 1);
        return ok ? 'جاء طبيب من بلاد بعيدة ومعه أدوية لم تُعرف هنا. انكسرت الحمّى.' : 'اجتهد الأطباء، والتحسن بطيء.';
      } },
      { id: 'rest', label: 'الراحة وتفويض المجلس', desc: 'تعافٍ أفضل، وفرصة للطامعين', ai: 0.7, run: (cx) => {
        const r = charById(cx.state, cx.f.ruler)!;
        r.health = clamp(r.health + 0.15, 0, 1);
        for (const ch of cx.state.characters) if (ch.alive && ch.faction === cx.f.id && ch.pers.ambition > 0.6) ch.loyalty = clamp(ch.loyalty - 5, 0, 100);
        return 'تولّى المجلس شؤون الدولة أسابيع، وبعض أعضائه استطاب الكرسي.';
      } },
    ],
  },
  {
    id: 'assassinRumor',
    cat: 'court',
    cooldown: months(16),
    tone: 'mystery',
    chance: (c) => (c.state.plots.some((p) => p.faction === c.f.id && p.kind === 'assassination') ? 0.12 : 0.008),
    title: () => 'خنجر في الظل',
    body: () => 'وُجد سكين مسموم في ممر قريب من مخدع العرش. لا أحد يعرف من وضعه، ولا إن كان تحذيرًا أم محاولة فاشلة.',
    options: (c) => [
      { id: 'guard', label: 'مضاعفة الحرس الخاص', desc: `نحو ${gold(cost(c, 250))}`, cost: cost(c, 250), ai: 1, run: (cx) => {
        spendGold(cx, cost(cx, 250));
        for (const p of cx.state.plots) if (p.faction === cx.f.id && p.kind === 'assassination') p.progress = Math.max(0, p.progress - 35);
        return 'تضاعف الحرس، وصار طعام العرش يُذاق قبل أن يُقدّم.';
      } },
      { id: 'purge', label: 'حملة اعتقالات في القصر', desc: 'قد تصيب المذنب، وقد تصيب الأبرياء', ai: 0.5, run: (cx) => {
        let caught = 0;
        for (const p of cx.state.plots) if (p.faction === cx.f.id && cx.rng.chance(0.5)) {
          const l = charById(cx.state, p.leader);
          if (l) {
            l.imprisonedBy = cx.f.id;
            caught++;
          }
        }
        cx.state.plots = cx.state.plots.filter((p) => p.faction !== cx.f.id || charById(cx.state, p.leader)?.imprisonedBy !== cx.f.id);
        addModifier(cx.f, 'purge', cx.state.day + months(10));
        for (const ch of cx.state.characters) if (ch.alive && ch.faction === cx.f.id && ch.office) addMemory(ch, cx.state.day, 'fear', -8, 0.3);
        return caught ? `اعتُقل ${num(caught)} من المشتبه بهم. يبدو أن بعضهم كان متورطًا فعلًا.` : 'امتلأت السجون، ولم يُعثر على المتآمر. الجميع خائف الآن.';
      } },
      { id: 'ignore', label: 'عدم إظهار الخوف', desc: 'هيبة… ومجازفة', ai: 0.4, run: (cx) => {
        prestige(cx, 2);
        return 'أمر العرش بإلقاء السكين في النار ومضى إلى مجلسه كأن شيئًا لم يكن.';
      } },
    ],
  },
  {
    id: 'ministerResigns',
    cat: 'court',
    cooldown: months(12),
    chance: () => 0.02,
    setup: (c) => {
      const mins = c.state.characters.filter((x) => x.alive && x.faction === c.f.id && x.office && x.loyalty < 50);
      if (!mins.length) return null;
      const m = c.rng.pick(mins);
      const issue = m.beliefs.hawk > 0.3 && !warsOf(c.state, c.f.id).length ? 'weak' : m.beliefs.hawk < -0.3 && warsOf(c.state, c.f.id).length ? 'war' : m.beliefs.reform > 0.3 ? 'reform' : 'taxes';
      return { char: m.id, issue };
    },
    title: () => 'وزير يلوّح بالاستقالة',
    body: (c, d) => {
      const m = charById(c.state, d.char);
      const why: Record<string, string> = {
        weak: 'يرى أن العرش يتهاون أمام الخصوم وأن الهيبة تضيع',
        war: 'يرى أن الحرب تستنزف الدولة وأن الصلح أولى',
        reform: 'يرى أن الدولة جامدة وأن الإصلاح تأخر',
        taxes: 'يرى أن الضرائب ترهق الناس وتؤذي الدولة',
      };
      return `${charName(m)} ${why[d.issue]}. يقول إنه لن يبقى في منصبه إن استمر الحال، وله في الديوان أنصار.`;
    },
    options: (c) => [
      { id: 'persuade', label: 'استرضاؤه بعطية', desc: `نحو ${gold(cost(c, 200))}`, cost: cost(c, 200), ai: 1, run: (cx, dd) => {
        spendGold(cx, cost(cx, 200));
        const m = charById(cx.state, dd.char)!;
        m.wealth += cost(cx, 200);
        addMemory(m, cx.state.day, 'rewarded', 15, 0.25);
        return `قبل ${m.name} العطية وبقي في منصبه، والخلاف مؤجل لا منتهٍ.`;
      } },
      { id: 'accept', label: 'قبول استقالته', desc: 'نخسر خبرته ويغضب أنصاره', ai: 0.6, run: (cx, dd) => {
        const m = charById(cx.state, dd.char)!;
        if (m.office) cx.f.council[m.office] = -1;
        m.office = undefined;
        addMemory(m, cx.state.day, 'dismissed', -15, 0.15);
        return `خرج ${m.name} من الديوان. مقعده شاغر الآن.`;
      } },
      { id: 'policy', label: 'الأخذ برأيه', desc: 'نعدل السياسة كما يطلب', ai: 0.5, run: (cx, dd) => {
        const m = charById(cx.state, dd.char)!;
        if (dd.issue === 'taxes') {
          cx.f.taxes.land = Math.max(0.03, cx.f.taxes.land - 0.02);
          cx.f.taxes.poll = Math.max(0, cx.f.taxes.poll - 0.005);
        } else if (dd.issue === 'reform') cx.f.spending.education = Math.min(2, cx.f.spending.education + 0.3);
        else if (dd.issue === 'weak') cx.f.spending.militaryPay = Math.min(1.5, cx.f.spending.militaryPay + 0.1);
        addMemory(m, cx.state.day, 'listened', 20, 0.2);
        return `أخذ العرش برأي ${m.name}. صار الرجل من أشد المؤيدين، وبعض زملائه يرون في ذلك ضعفًا.`;
      } },
    ],
  },
  {
    id: 'heroCommander',
    cat: 'military',
    cooldown: months(24),
    tone: 'personal',
    chance: (c) => (c.f.modifiers.some((m) => m.id === 'victories' && m.until > c.state.day && (m.data?.n ?? 0) >= 2) ? 0.12 : 0),
    setup: (c) => {
      const cmd = c.state.characters.filter((x) => x.alive && x.faction === c.f.id && x.role === 'commander' && x.armyId !== undefined).sort((a, b) => b.stats.mar - a.stats.mar)[0];
      return cmd ? { char: cmd.id } : null;
    },
    title: () => 'بطل الساعة',
    body: (c, d) => `اسم ${charName(charById(c.state, d.char))} على كل لسان بعد انتصاراته الأخيرة. الشعراء يمدحونه، والجند يهتفون باسمه قبل اسم العرش.`,
    options: (c) => [
      { id: 'honor', label: 'تكريمه علنًا', desc: 'ولاء الجند… وطموح الرجل', ai: 1, run: (cx, dd) => {
        const m = charById(cx.state, dd.char)!;
        m.reputation = clamp(m.reputation + 15, 0, 100);
        m.pers.ambition = clamp(m.pers.ambition + 0.1, 0, 1);
        addMemory(m, cx.state.day, 'honored', 15, 0.2);
        groupShock(cx, 'soldiers', 8);
        prestige(cx, 3);
        return `خُلعت على ${m.name} الخلع، ومُنح لقبًا جديدًا. الجند فرحون، وهو كذلك.`;
      } },
      { id: 'recall', label: 'استدعاؤه إلى العاصمة', desc: 'نبعده عن جنده قبل أن يتعلقوا به أكثر', ai: 0.5, run: (cx, dd) => {
        const m = charById(cx.state, dd.char)!;
        const a = cx.state.armies.find((x) => x.id === m.armyId);
        if (a) {
          a.commander = -1;
          a.morale = clamp(a.morale - 0.1, 0, 1);
        }
        m.armyId = undefined;
        addMemory(m, cx.state.day, 'recalled', -20, 0.15);
        groupShock(cx, 'soldiers', -6);
        return `عاد ${m.name} إلى العاصمة بلا جيش. الجند غاضبون، وهو صامت.`;
      } },
    ],
  },

  // ======================= MILITARY & SOCIETY =======================
  {
    id: 'arrearsProtest',
    cat: 'military',
    cooldown: months(5),
    why: (c) => `متأخرات الجند ${gold(c.f.arrears.army)}؛ جيش بلا رواتب قد يتمرد أو يتفرق في لحظة الحاجة.`,
    urgent: true,
    chance: (c) => (armiesOf(c.state, c.f.id).some((a) => a.arrears >= 1) ? 0.5 : 0),
    title: () => 'الجند بلا رواتب',
    body: (c) => `الجند لم يقبضوا رواتبهم منذ ${num(Math.max(...armiesOf(c.state, c.f.id).map((a) => a.arrears)))} أشهر. تجمّع ضباطهم أمام الديوان، وفي المعسكرات حديث عن العودة إلى القرى — أو عن الذهاب إلى القصر.`,
    options: (c) => [
      { id: 'pay', label: 'دفع المتأخرات ولو بقرض', desc: `المتأخرات نحو ${gold(c.f.arrears.army)}`, ai: 1.2, run: (cx) => {
        const due = cx.f.arrears.army;
        const paid = pay(cx.f, 'arrears', due);
        cx.f.arrears.army -= paid;
        const k = due > 0 ? paid / due : 1;
        for (const a of armiesOf(cx.state, cx.f.id)) a.arrears = Math.max(0, a.arrears * (1 - k));
        groupShock(cx, 'soldiers', 10 * k);
        return k > 0.8 ? 'قُبضت الرواتب، وعاد الضباط إلى معسكراتهم.' : `دُفع ${pct(k)} فقط من المتأخرات. الصبر ينفد.`;
      } },
      { id: 'promise', label: 'الوعد بالغنائم والأرض', desc: 'وعد يجب الوفاء به لاحقًا', ai: 0.7, run: (cx) => {
        for (const a of armiesOf(cx.state, cx.f.id)) a.arrears = Math.max(0, a.arrears - 1);
        groupShock(cx, 'soldiers', 4);
        schedule(cx, months(8), 'soldiersPromise', {});
        return 'وعد العرش الجند بأراضٍ وغنائم. سيتذكرون الوعد.';
      } },
      { id: 'punish', label: 'معاقبة المحرّضين', desc: 'انضباط بالخوف', ai: 0.4, run: (cx) => {
        groupShock(cx, 'soldiers', -12);
        for (const a of armiesOf(cx.state, cx.f.id)) a.loyalty = clamp(a.loyalty - 0.1, 0, 1);
        return 'جُلد بعض الضباط أمام الصفوف. انتظمت الصفوف، وتصلّبت القلوب.';
      } },
    ],
  },
  {
    id: 'refugees',
    cat: 'society',
    cooldown: months(10),
    why: (c) => `الغذاء يكفي ${num(foodMonthsOf(c))} أشهر؛ اللاجئون أيدٍ عاملة وأفواه جائعة في آن.`,
    chance: (c) => (own(c).some((p) => p.refugees > 6000) ? 0.35 : 0),
    setup: (c) => {
      const p = own(c).sort((a, b) => b.refugees - a.refugees)[0];
      return p ? { prov: p.id, n: p.refugees } : null;
    },
    title: () => 'قوافل اللاجئين',
    body: (c, d) => `نحو ${num(d.n)} نازح عبروا الحدود إلى ${provName(c.state.provinces[d.prov])} هربًا من الحرب والجوع. أهل الإقليم منقسمون بين الشفقة والخوف على أقواتهم.`,
    options: (c) => [
      { id: 'settle', label: 'توطينهم ومنحهم أرضًا', desc: 'أيدٍ عاملة جديدة وضغط على الغذاء', ai: 1, run: (cx, dd) => {
        cx.f.policies.openBorders = true;
        const p = cx.state.provinces[dd.prov];
        p.refugees = Math.round(p.refugees * 0.3);
        p.unrest = clamp(p.unrest + 5, 0, 100);
        legit(cx, 2);
        return 'خُصّصت أراضٍ للنازحين على أطراف القرى. سيصيرون رعايا بعد جيل.';
      } },
      { id: 'aid', label: 'مخيمات وطعام مؤقت', desc: `نحو ${gold(cost(c, 300))}`, cost: cost(c, 300), ai: 0.8, run: (cx, dd) => {
        spendGold(cx, cost(cx, 300));
        const p = cx.state.provinces[dd.prov];
        p.food += dd.n * 2;
        p.unrest = Math.max(0, p.unrest - 5);
        return 'أقيمت المخيمات ووزّع الخبز. المشكلة مؤجلة لا محلولة.';
      } },
      { id: 'close', label: 'إغلاق الحدود وإعادتهم', desc: 'قسوة تحمي الأقوات', ai: 0.5, run: (cx, dd) => {
        cx.f.policies.openBorders = false;
        groupShock(cx, 'clergy', -6);
        groupShock(cx, 'farmers', 4);
        legit(cx, -3);
        return 'أُغلقت الممرات، وعاد كثيرون من حيث أتوا. بعضهم لم يصل.';
      } },
    ],
  },
  {
    id: 'religiousTension',
    cat: 'society',
    cooldown: months(24),
    why: (c, d) => `الاضطراب في ${provName(c.state.provinces[d.prov])} ${num(c.state.provinces[d.prov].unrest)} من مئة؛ الفتنة المذهبية تنتشر أسرع من الجيوش.`,
    chance: (c) => (own(c).some((p) => p.faith !== c.f.faith && p.unrest > 30) ? 0.05 : 0),
    setup: (c) => {
      const p = own(c).find((x) => x.faith !== c.f.faith && x.unrest > 30);
      return p ? { prov: p.id } : null;
    },
    title: () => 'توتر بين المذاهب',
    body: (c, d) => `اشتباكات بين أتباع مذهب الدولة وأهل ${provName(c.state.provinces[d.prov])} الذين يتبعون مذهبًا آخر. كل طرف يتهم الآخر بالاعتداء، والمنابر تزيد النار.`,
    options: () => [
      { id: 'tolerance', label: 'مرسوم التسامح', desc: 'يهدئ الإقليم ويغضب بعض رجال الدين', ai: 1, run: (cx, dd) => {
        const p = cx.state.provinces[dd.prov];
        p.unrest = Math.max(0, p.unrest - 18);
        p.loyalty = clamp(p.loyalty + 10, 0, 100);
        groupShock(cx, 'clergy', -8);
        return 'صدر مرسوم التسامح، وأُعلن أن للناس أن يصلّوا كما ورثوا.';
      } },
      { id: 'enforce', label: 'فرض مذهب الدولة', desc: 'رضا المؤسسة الدينية واحتمال التمرد', ai: 0.5, run: (cx, dd) => {
        const p = cx.state.provinces[dd.prov];
        groupShock(cx, 'clergy', 10);
        p.unrest = clamp(p.unrest + 20, 0, 100);
        if (cx.rng.chance(0.3)) p.faith = cx.f.faith;
        return 'أُرسل الدعاة ومعهم الجند. صمتت المساجد القديمة، وامتلأت الجبال بالرافضين.';
      } },
    ],
  },

  // ======================= DIPLOMACY =======================
  {
    id: 'empireDemand',
    cat: 'diplomacy',
    cooldown: months(30),
    urgent: true,
    days: 45,
    chance: (c) => {
      // a much stronger neighbour with a claim on our land and aggressive intent
      for (const n of nbOf(c)) {
        const o = c.state.factions[n];
        if (!o.alive || o.seat || isAtWar(c.state, o.id, c.f.id)) continue;
        if (o.relations[c.f.id].truceUntil > c.state.day) continue;
        const claim = o.relations[c.f.id].claimProvinces.some((p) => c.state.provinces[p].owner === c.f.id);
        if (claim && militaryPower(c.state, o.id) > militaryPower(c.state, c.f.id) * 1.6 && o.ai.aggression > 0.45 && o.relations[c.f.id].opinion < 10)
          return 0.035 * DIFFICULTY[c.state.settings.difficulty].aiAggression;
      }
      return 0;
    },
    setup: (c) => {
      for (const n of nbOf(c)) {
        const o = c.state.factions[n];
        if (!o.alive || o.seat || isAtWar(c.state, o.id, c.f.id)) continue;
        const pid = o.relations[c.f.id].claimProvinces.find((p) => c.state.provinces[p].owner === c.f.id);
        if (pid !== undefined && militaryPower(c.state, o.id) > militaryPower(c.state, c.f.id) * 1.6) return { from: o.id, prov: pid };
      }
      return null;
    },
    title: (c, d) => `إنذار من ${c.state.factions[d.from].name}`,
    body: (c, d) => {
      const o = c.state.factions[d.from];
      const r = charById(c.state, o.ruler);
      return `وصل رسول ${rulerTitle(c.state, o)} يحمل كتابًا مختومًا: «إن ${provName(c.state.provinces[d.prov])} أرض آبائنا، اغتُصبت منا في زمن الضعف. ردّوها إلينا بالحسنى قبل أن ${g(r, 'نستردها', 'نستردها')} بالسيف.» الرسول ينتظر الجواب، وعيون جواسيسنا تقول إن جيوشهم تتحرك قرب الحدود. تقديرات قوتهم متضاربة.`;
    },
    options: (c, d) => [
      { id: 'surrender', label: 'التنازل عن الإقليم حفظًا للسلام', desc: 'نتجنب الحرب الآن، ونفقد أرضًا وهيبة، وقد يطمعون بالمزيد', ai: 0.6, run: (cx, dd) => {
        const p = cx.state.provinces[dd.prov];
        const o = cx.state.factions[dd.from];
        transferProvince(cx.state, p, o.id);
        if (!p.cores.includes(o.id)) p.cores.push(o.id);
        cx.f.relations[o.id].claimProvinces.push(p.id);
        o.relations[cx.f.id].claimProvinces = o.relations[cx.f.id].claimProvinces.filter((x) => x !== p.id);
        addMemory(o.relations[cx.f.id], cx.state.day, 'yielded', 12, 0.2);
        legit(cx, -8);
        prestige(cx, -12);
        groupShock(cx, 'nobles', -10);
        groupShock(cx, 'soldiers', -8);
        o.relations[cx.f.id].truceUntil = cx.state.day + 3 * DAYS_PER_YEAR;
        cx.f.relations[o.id].truceUntil = o.relations[cx.f.id].truceUntil;
        // weakness invites further demands
        schedule(cx, months(cx.rng.int(20, 40)), 'furtherDemand', { from: o.id });
        return `سُلّم الإقليم لرسل ${o.short}. ساد السلام، وساد معه صمت ثقيل في المجلس.`;
      } },
      { id: 'reject', label: 'رفض المطلب وتعبئة الجيش', desc: 'نحفظ الأرض والهيبة، ونخاطر بحرب قد لا نربحها', ai: 1, run: (cx, dd) => {
        const o = cx.state.factions[dd.from];
        for (const a of armiesOf(cx.state, cx.f.id)) a.mobilized = true;
        groupShock(cx, 'soldiers', 6);
        prestige(cx, 4);
        addMemory(o.relations[cx.f.id], cx.state.day, 'defiance', -15, 0.2);
        const war = cx.rng.chance(0.45 + o.ai.aggression * 0.4);
        if (war) {
          schedule(cx, cx.rng.int(15, 60), 'demandWar', { from: o.id, prov: dd.prov });
          return 'مزّق المجلس الكتاب أمام الرسول. الطبول تُقرع في المعسكرات، والحرب قريبة.';
        }
        schedule(cx, months(cx.rng.int(6, 18)), 'demandWar', { from: o.id, prov: dd.prov, maybe: true });
        return 'رُدّ الرسول خائبًا. لم يتحرك جيشهم بعد — ربما يتريّثون، وربما يستعدون.';
      } },
      { id: 'mediation', label: 'طلب وساطة دولية', desc: 'نكسب الوقت، والنتيجة رهن ميل الوسيط', ai: 0.8, run: (cx, dd) => {
        const o = cx.state.factions[dd.from];
        const mediators = cx.state.factions.filter((m) => m.alive && m.id !== o.id && m.id !== cx.f.id && !m.seat && m.prestige > 45);
        if (!mediators.length) return 'لم يجد الديوان من يقبل الوساطة.';
        const m = mediators.sort((a, b) => b.prestige - a.prestige)[0];
        const lean = m.relations[cx.f.id].opinion - m.relations[o.id].opinion + cx.rng.normal(0, 15);
        if (lean > 10) {
          o.relations[cx.f.id].truceUntil = cx.state.day + 2 * DAYS_PER_YEAR;
          addMemory(o.relations[m.id], cx.state.day, 'mediationAgainst', -10, 0.2);
          return `قضى ${m.name} بأن يبقى الإقليم في يدنا، وألزم ${o.short} بهدنة عامين. لكن الأحكام لا تُنهي الأطماع.`;
        }
        if (lean < -10) {
          const p = cx.state.provinces[dd.prov];
          transferProvince(cx.state, p, o.id);
          prestige(cx, -6);
          return `مال ${m.name} إلى ${o.short} وقضى بتسليم الإقليم. خسرنا الأرض بالحكم بدل السيف.`;
        }
        o.relations[cx.f.id].truceUntil = cx.state.day + DAYS_PER_YEAR;
        gainGold(cx, 0);
        return `اقترح ${m.name} تقاسم ريع الإقليم سنة حتى يُنظر في الأمر. أُجّل النزاع ولم يُحسم.`;
      } },
      { id: 'economic', label: 'عرض اتفاق اقتصادي بديل', desc: 'جزية سنوية أو مكوس مخفّضة بدل الأرض', ai: 0.9, run: (cx, dd) => {
        const o = cx.state.factions[dd.from];
        const accept = cx.rng.chance(0.35 + o.ai.greed * 0.4 - o.ai.aggression * 0.2);
        if (accept) {
          addTreaty(cx.state, 'tributary', o.id, cx.f.id, { until: cx.state.day + 5 * DAYS_PER_YEAR, terms: { tribute: cost(cx, 90), note: 'بدل الإقليم المتنازع عليه' } });
          addTreaty(cx.state, 'trade', o.id, cx.f.id);
          groupShock(cx, 'nobles', -5);
          prestige(cx, -4);
          return `قبل ${o.short} جزية سنوية ومكوسًا مخفّضة لخمس سنوات. الأرض بقيت، والخزينة ستدفع.`;
        }
        addMemory(o.relations[cx.f.id], cx.state.day, 'evasion', -8, 0.2);
        schedule(cx, months(cx.rng.int(2, 8)), 'demandWar', { from: o.id, prov: dd.prov, maybe: true });
        return `ردّ ${o.short} العرض بازدراء: «لا نبيع أرض آبائنا بالدنانير».`;
      } },
    ],
  },
  {
    id: 'borderIncident',
    cat: 'diplomacy',
    cooldown: months(18),
    why: () => 'حادث حدودي صغير قد يكبر: الرد القوي يحفظ الهيبة ويخاطر بالحرب، واللين يحفظ السلام ويغري الطامعين.',
    chance: (c) => (nbOf(c).some((n) => c.f.relations[n].opinion < -20 && !isAtWar(c.state, n, c.f.id)) ? 0.03 : 0),
    setup: (c) => {
      const ns = nbOf(c).filter((n) => c.f.relations[n].opinion < -20 && !isAtWar(c.state, n, c.f.id));
      return ns.length ? { other: c.rng.pick(ns), ourFault: c.rng.chance(0.4) } : null;
    },
    title: () => 'حادثة على الحدود',
    body: (c, d) => `اشتبكت دورية من حرس الحدود مع رجال من ${c.state.factions[d.other].name}، وسقط قتلى من الطرفين. ${d.ourFault ? 'تقارير سرية تقول إن رجالنا هم من بدأوا.' : 'الرواية الرسمية تقول إنهم عبروا إلى أرضنا.'} كلا البلاطين يطالب بالاعتذار.`,
    options: () => [
      { id: 'apologize', label: 'الاعتذار ودفع الدية', desc: 'نحفظ السلام ونخسر شيئًا من الهيبة', ai: 0.8, run: (cx, dd) => {
        const o = cx.state.factions[dd.other];
        spendGold(cx, cost(cx, 150));
        addMemory(o.relations[cx.f.id], cx.state.day, 'apology', 15, 0.3);
        prestige(cx, -3);
        return 'وصلت الدية والاعتذار. هدأت الحدود.';
      } },
      { id: 'demand', label: 'المطالبة باعتذارهم', desc: 'لا تنازل، والتوتر يتصاعد', ai: 0.9, run: (cx, dd) => {
        const o = cx.state.factions[dd.other];
        const yields = cx.rng.chance(militaryPower(cx.state, cx.f.id) > militaryPower(cx.state, o.id) ? 0.55 : 0.2);
        if (yields) {
          prestige(cx, 4);
          return `اعتذر ${o.short} على مضض. ارتفع رأس العرش، وانخفضت مودّتهم.`;
        }
        addMemory(o.relations[cx.f.id], cx.state.day, 'insult', -15, 0.25);
        cx.f.relations[o.id].opinion -= 10;
        return `رفض ${o.short}، وتبادل البلاطان رسائل جافة. الحدود متوترة.`;
      } },
      { id: 'retaliate', label: 'غارة انتقامية', desc: 'رسالة قوة قد تكون شرارة حرب', ai: 0.3, run: (cx, dd) => {
        const o = cx.state.factions[dd.other];
        addMemory(o.relations[cx.f.id], cx.state.day, 'raid', -30, 0.2);
        groupShock(cx, 'soldiers', 4);
        if (cx.rng.chance(0.3 + o.ai.aggression * 0.3)) schedule(cx, cx.rng.int(20, 90), 'demandWar', { from: o.id, prov: -1 });
        return 'عبرت سرية الحدود وأحرقت مخفرًا. الرد قادم، لا نعرف متى.';
      } },
    ],
  },
  {
    id: 'spyCaught',
    cat: 'diplomacy',
    cooldown: months(16),
    why: () => 'جاسوس مقبوض عليه ورقة في يد العرش: يمكن أن تُستعمل للضغط أو للتفاوض، أو تُشعل خلافًا.',
    tone: 'mystery',
    chance: (c) => (c.state.factions.some((o) => o.alive && o.spyMissions.some((m) => m.target === c.f.id)) ? 0.08 : 0.005),
    setup: (c) => {
      const o = c.state.factions.find((x) => x.alive && x.spyMissions.some((m) => m.target === c.f.id));
      if (o) return { other: o.id };
      const ns = nbOf(c);
      return ns.length ? { other: c.rng.pick(ns) } : null;
    },
    title: () => 'جاسوس في القبضة',
    body: (c, d) => `قبض رجال صاحب الخبر على رجل يحمل رسائل مشفرة، اعترف تحت الضغط بأنه يعمل لصالح ${c.state.factions[d.other].name}.`,
    options: () => [
      { id: 'execute', label: 'إعدامه علنًا', desc: 'رسالة ردع، وغضب في بلاطهم', ai: 0.6, run: (cx, dd) => {
        const o = cx.state.factions[dd.other];
        addMemory(o.relations[cx.f.id], cx.state.day, 'spyExecuted', -12, 0.3);
        for (const m of o.spyMissions) if (m.target === cx.f.id) m.agents = Math.max(0, m.agents - 1);
        prestige(cx, 2);
        return 'عُلّق الجاسوس على باب المدينة، وتراجعت شبكتهم.';
      } },
      { id: 'turn', label: 'تجنيده عميلًا مزدوجًا', desc: 'معلومات عنهم… إن صدق', ai: 0.9, run: (cx, dd) => {
        cx.f.intel[dd.other] = clamp(cx.f.intel[dd.other] + 0.15, 0, 1);
        return 'وافق الرجل على العمل لنا. سيرسل لهم ما نريد، ويحمل إلينا ما يعرف.';
      } },
      { id: 'exchange', label: 'مبادلته سرًا', desc: 'نحفظ العلاقات', ai: 0.7, run: (cx, dd) => {
        const o = cx.state.factions[dd.other];
        addMemory(o.relations[cx.f.id], cx.state.day, 'discreet', 6, 0.3);
        return 'أُعيد الرجل بصمت، وعرف بلاطهم أنّا نعرف.';
      } },
    ],
  },
  {
    id: 'piracy',
    cat: 'military',
    cooldown: months(20),
    chance: (c) => (own(c).some((p) => p.coastal && p.buildings.port > 0) && c.f.fleet.ships < 6 ? 0.03 : 0.005),
    title: () => 'قراصنة على السواحل',
    body: () => 'سفن قراصنة تغير على مراكب الصيد والتجارة قرب موانئنا، وبعض التجار يطالبون بالحماية أو يهددون بنقل تجارتهم.',
    options: (c) => [
      { id: 'ships', label: 'بناء سفن حربية', desc: `نحو ${gold(cost(c, 600))}`, cost: cost(c, 600), ai: 1, run: (cx) => {
        const paid = spendGold(cx, cost(cx, 600));
        const n = Math.floor(paid / (70 * cx.f.priceLevel));
        cx.f.fleet.ships += n;
        return `بُنيت ${num(n)} سفن حربية لحراسة السواحل.`;
      } },
      { id: 'tribute', label: 'دفع إتاوة للقراصنة', desc: 'حل سريع ومهين', ai: 0.5, run: (cx) => {
        spendGold(cx, cost(cx, 250));
        prestige(cx, -3);
        return 'قبض القراصنة المال ووعدوا بالابتعاد — إلى حين.';
      } },
      { id: 'ignore', label: 'تجاهلهم', desc: 'التجارة البحرية ستعاني', ai: 0.3, run: (cx) => {
        addModifier(cx.f, 'piracy', cx.state.day + months(12));
        mconf(cx, -6);
        return 'استمرت الغارات، وتحولت قوافل البحر إلى موانئ أخرى.';
      } },
    ],
  },
  {
    id: 'festival',
    cat: 'society',
    cooldown: months(12),
    why: (c) => `الاحتفالات ترفع رضا الناس والشرعية (${num(c.f.legitimacy)})، والخزينة ${gold(c.f.treasury)}.`,
    tone: 'opportunity',
    chance: (c) => (Math.floor(c.state.day / 30) % 12 === 8 && c.f.treasury > cost(c, 800) ? 0.25 : 0),
    title: () => 'موسم الأعياد',
    body: () => 'اقترب موسم الأعياد. الناس ينتظرون كرم العرش كما اعتادوا، ووزير المال ينتظر عكس ذلك.',
    options: (c) => [
      { id: 'grand', label: 'احتفالات كبرى', desc: `نحو ${gold(cost(c, 600))}`, cost: cost(c, 600), ai: 0.8, run: (cx) => {
        spendGold(cx, cost(cx, 600));
        for (const gk of GROUPS) groupShock(cx, gk, 4);
        legit(cx, 3);
        addModifier(cx.f, 'celebration', cx.state.day + months(4));
        return 'امتلأت الساحات بالموائد والقناديل، وتغنّى الشعراء بكرم العرش.';
      } },
      { id: 'modest', label: 'احتفال متواضع', desc: `نحو ${gold(cost(c, 150))}`, cost: cost(c, 150), ai: 1, run: (cx) => {
        spendGold(cx, cost(cx, 150));
        groupShock(cx, 'farmers', 2);
        return 'احتفال بسيط يليق بالظروف.';
      } },
      { id: 'skip', label: 'إلغاء الاحتفالات', desc: 'نوفّر المال ونخيب الآمال', ai: 0.4, run: (cx) => {
        groupShock(cx, 'artisans', -4);
        groupShock(cx, 'farmers', -3);
        return 'أُلغيت الاحتفالات. قال الناس: عرش بخيل.';
      } },
    ],
  },
  {
    id: 'unemployment',
    cat: 'society',
    cooldown: months(18),
    why: (c) => `${pct(c.f.unemployment)} من حرفيي المدن بلا عمل؛ البطالة تجرّ السرقات والاضطراب، وتحرم الخزينة من رسوم الحِرف.`,
    chance: (c) => (c.f.unemployment > 0.18 ? (c.f.unemployment > 0.28 ? 0.15 : 0.09) : 0),
    title: () => 'بطالة في المدن',
    body: (c) => `ورش مغلقة وعمّال في الطرقات. نحو ${pct(c.f.unemployment)} من حرفيي المدن بلا عمل، والسرقات تتزايد.`,
    options: (c) => [
      { id: 'works', label: 'أشغال عامة', desc: `نحو ${gold(cost(c, 500))} لترميم الطرق والأسوار`, cost: cost(c, 500), ai: 1, run: (cx) => {
        spendGold(cx, cost(cx, 500));
        addModifier(cx.f, 'publicWorks', cx.state.day + months(6));
        const cap = cx.state.provinces[cx.f.capital];
        cap.prosperity = clamp(cap.prosperity + 0.05, 0, 1);
        cx.f.unemployment = Math.max(0, cx.f.unemployment - 0.06);
        groupShock(cx, 'artisans', 8);
        return 'عادت المعاول إلى الأيدي، وارتفعت الأسوار المرممة.';
      } },
      { id: 'army', label: 'تجنيد العاطلين', desc: 'جند أكثر ونفقات أكثر', ai: 0.7, run: (cx) => {
        const a = armiesOf(cx.state, cx.f.id)[0];
        const cap = cx.state.provinces[cx.f.capital];
        const n = Math.min(Math.round(cap.pop.artisans * 0.03), 1500);
        if (a && n > 0) {
          cap.pop.artisans -= n;
          a.units.infantry += n;
        }
        groupShock(cx, 'artisans', 3);
        return `انضم ${num(n)} من العاطلين إلى الجيش.`;
      } },
      { id: 'nothing', label: 'ترك الأمر', desc: 'الاضطراب يزداد', ai: 0.3, run: (cx) => {
        cx.state.provinces[cx.f.capital].unrest += 10;
        return 'لم يتدخل الديوان، وامتلأت الأزقة بالغاضبين.';
      } },
    ],
  },
  // ======================= MORE NATURE & ECONOMY =======================
  {
    id: 'harshWinter',
    cat: 'nature',
    cooldown: months(12),
    chance: (c) => (Math.floor(c.state.day / 30) % 12 === 0 && own(c).some((p) => p.terrain === 'mountains' || p.terrain === 'hills') ? 0.18 * sev(c) : 0),
    setup: (c) => {
      const cold = own(c).filter((p) => p.terrain === 'mountains' || p.terrain === 'hills');
      return cold.length ? { provs: cold.map((p) => p.id) } : null;
    },
    title: () => 'شتاء قارس في الجبال',
    body: (c, d) => `ثلوج لم يعرفها الشيوخ منذ عقود أغلقت مسالك ${num(d.provs.length)} أقاليم جبلية. الحطب نفد، والقرى المعزولة تحرق أبوابها لتتدفأ.`,
    options: (c) => [
      { id: 'fuel', label: 'قوافل الحطب والمؤن', desc: `نحو ${gold(cost(c, 350))}`, cost: cost(c, 350), ai: 1, run: (cx, dd) => {
        spendGold(cx, cost(cx, 350));
        for (const id of dd.provs) cx.state.provinces[id].loyalty = clamp(cx.state.provinces[id].loyalty + 6, 0, 100);
        return 'شقت القوافل الثلج بصعوبة، ووصلت إلى معظم القرى.';
      } },
      { id: 'nothing', label: 'الجبال تعرف كيف تنجو', desc: 'وفيات واستياء', ai: 0.5, run: (cx, dd) => {
        for (const id of dd.provs) {
          const p = cx.state.provinces[id];
          const before = popTotal(p);
          p.pop.farmers = Math.round(p.pop.farmers * 0.992);
          cx.state.demo.deaths += before - popTotal(p);
          p.unrest = clamp(p.unrest + 8, 0, 100);
        }
        return 'ذاب الثلج في الربيع عن قبور جديدة.';
      } },
    ],
  },
  {
    id: 'granaryRot',
    cat: 'nature',
    cooldown: months(18),
    chance: (c) => (c.f.granary > 50000 && own(c).every((p) => p.buildings.granary < 2) ? 0.03 : 0),
    title: () => 'السوس في الأهراء',
    body: (c) => `فتح الخزّانون أهراء الدولة فوجدوا السوس والرطوبة قد نخرا جزءًا كبيرًا من ${num(c.f.granary)} حصة مخزونة.`,
    options: (c) => [
      { id: 'save', label: 'تجفيف الحبوب ونقلها فورًا', desc: `نحو ${gold(cost(c, 200))}؛ ننقذ معظمها`, cost: cost(c, 200), ai: 1, run: (cx) => {
        spendGold(cx, cost(cx, 200));
        cx.f.granary *= 0.88;
        return 'أُنقذ معظم المخزون، وضاع قليله.';
      } },
      { id: 'sell', label: 'بيع ما يمكن بيعه بأي سعر', desc: 'مال قليل وخسارة المخزون', ai: 0.6, run: (cx) => {
        const sold = cx.f.granary * 0.5;
        cx.f.granary -= sold + cx.f.granary * 0.2;
        gainGold(cx, sold * BASE_GRAIN_PRICE * cx.f.priceLevel * 0.4, 'grainSale');
        return 'بيعت الحبوب المصابة لتجار العلف بثمن بخس.';
      } },
      { id: 'nothing', label: 'تركها كما هي', desc: 'يضيع نحو نصفها', ai: 0.2, run: (cx) => {
        cx.f.granary *= 0.55;
        return 'انتشر السوس، وضاع نصف ما ادخرته الدولة.';
      } },
    ],
  },
  {
    id: 'marketFire',
    cat: 'nature',
    cooldown: months(36),
    chance: () => 0.006,
    setup: (c) => ({ prov: c.f.capital }),
    title: () => 'حريق في سوق العاصمة',
    body: (c) => `اندلع حريق في سوق ${c.state.provinces[c.f.capital].settlement.name} الكبير، والتهم دكاكين العطارين والوراقين قبل أن يُحاصر.`,
    options: (c) => [
      { id: 'rebuild', label: 'إعادة بناء السوق على نفقة العرش', desc: `نحو ${gold(cost(c, 600))}`, cost: cost(c, 600), ai: 1, run: (cx) => {
        spendGold(cx, cost(cx, 600));
        groupShock(cx, 'merchants', 8);
        return 'عاد السوق أجمل مما كان، ونُقش اسم العرش على بوابته الجديدة.';
      } },
      { id: 'relief', label: 'إعفاء التجار المتضررين من المكوس', desc: 'دخل أقل هذا العام', ai: 0.8, run: (cx) => {
        cx.f.taxes.trade = Math.max(0.02, cx.f.taxes.trade - 0.02);
        groupShock(cx, 'merchants', 6);
        return 'أعفي المتضررون، وبنوا دكاكينهم بأيديهم.';
      } },
      { id: 'nothing', label: 'ليصلح التجار ما أفسدته النار', desc: 'التجار يخسرون', ai: 0.3, run: (cx) => {
        cx.f.merchantCapital *= 0.92;
        const cap = cx.state.provinces[cx.f.capital];
        cap.prosperity = clamp(cap.prosperity - 0.06, 0.02, 1);
        groupShock(cx, 'merchants', -8);
        return 'بقي الرماد في السوق أشهرًا.';
      } },
    ],
  },
  {
    id: 'caravanVenture',
    cat: 'economy',
    cooldown: months(30),
    tone: 'opportunity',
    chance: (c) => (c.f.treasury > cost(c, 1500) ? 0.02 : 0),
    title: () => 'قافلة إلى بلاد بعيدة',
    body: () => 'تاجر جوّال يعرض على الديوان شراكة في قافلة كبرى إلى ممالك ما وراء البحر والرمال. يعد بأرباح مضاعفة، ولا يضمن عودة الجمال.',
    options: (c) => [
      { id: 'invest', label: 'المشاركة بحصة كبيرة', desc: `نحو ${gold(cost(c, 1200))}`, cost: cost(c, 1200), ai: 0.8, run: (cx) => {
        const paid = spendGold(cx, cost(cx, 1200));
        schedule(cx, months(cx.rng.int(10, 16)), 'caravanReturn', { paid, luck: cx.rng.float() });
        return 'خرجت القافلة تحمل الرايات وأحلام الربح.';
      } },
      { id: 'small', label: 'حصة صغيرة', desc: `نحو ${gold(cost(c, 300))}`, cost: cost(c, 300), ai: 1, run: (cx) => {
        const paid = spendGold(cx, cost(cx, 300));
        schedule(cx, months(cx.rng.int(10, 16)), 'caravanReturn', { paid, luck: cx.rng.float() });
        return 'شاركنا بقدر لا يضر إن ضاع.';
      } },
      { id: 'decline', label: 'الاعتذار', desc: 'لا ربح ولا خسارة', ai: 0.7, run: () => 'مضى التاجر يبحث عن شريك آخر.' },
    ],
  },
  {
    id: 'guildPetition',
    cat: 'economy',
    cooldown: months(20),
    chance: (c) => (c.f.taxes.trade > 0.09 && c.f.groups.merchants.loyalty < 55 ? 0.06 : 0.01),
    title: () => 'عريضة نقابة التجار',
    body: (c) => `نقابة التجار تقول إن المكوس (${pct(c.f.taxes.trade)}) تدفع القوافل إلى طرق الممالك المجاورة. يعرضون قرضًا ميسّرًا للعرش إن خُففت.`,
    options: (c) => [
      { id: 'lower', label: 'تخفيف المكوس مقابل قرض ميسّر', desc: 'مكوس أقل، وقرض بفائدة منخفضة', ai: 1, run: (cx) => {
        cx.f.taxes.trade = Math.max(0.03, cx.f.taxes.trade - 0.025);
        const amt = cost(cx, 1500);
        if (cx.f.merchantCapital > amt) {
          cx.f.merchantCapital -= amt;
          credit(cx.f, 'loan', amt);
          cx.f.loans.push({ id: nextId(cx.state), lender: { kind: 'merchants', id: -1, name: 'نقابة التجار' }, principal: amt, rate: 0.04, startDay: cx.state.day, dueDay: cx.state.day + months(36), missed: 0 });
        }
        groupShock(cx, 'merchants', 10);
        mconf(cx, 8);
        return 'خُففت المكوس، وقدمت النقابة قرضًا بفائدة رمزية.';
      } },
      { id: 'charter', label: 'منحهم امتيازات بدل تخفيض المكوس', desc: 'محاكم تجارية وإعفاءات', ai: 0.8, run: (cx) => {
        cx.f.policies.merchantCharter = true;
        groupShock(cx, 'merchants', 6);
        groupShock(cx, 'farmers', -3);
        return 'صدرت امتيازات التجار، وتململ الفلاحون من التمييز.';
      } },
      { id: 'refuse', label: 'رفض العريضة', desc: 'الخزينة أولًا', ai: 0.5, run: (cx) => {
        groupShock(cx, 'merchants', -8);
        mconf(cx, -6);
        return 'رُدت العريضة. بعض القوافل غيّرت طريقها.';
      } },
    ],
  },
  {
    id: 'silverShortage',
    cat: 'economy',
    cooldown: months(30),
    chance: (c) => (c.f.treasury < cost(c, 800) && c.f.coinPurity > 0.8 ? 0.04 : 0),
    title: () => 'شحّ الفضة',
    body: () => 'دار السك تشكو قلة الفضة، والأسواق تتعامل بالمقايضة في بعض الأقاليم. وزير المال يقترح خلط الدينار بمعدن أرخص.',
    options: (c) => [
      { id: 'debase', label: 'خلط الدينار', desc: 'مال الآن، وغلاء لاحقًا', ai: 0.6, run: (cx) => {
        const amt = cost(cx, 700);
        cx.f.coinPurity = clamp(cx.f.coinPurity - 0.08, 0.5, 1);
        gainGold(cx, 0);
        credit(cx.f, 'seigniorage', amt);
        mconf(cx, -10);
        return `سُك الدينار الجديد، ودخل الخزينة ${gold(amt)}. التجار يزنون العملة الآن قبل قبولها.`;
      } },
      { id: 'austerity', label: 'تقشف في نفقات البلاط والأشغال', desc: 'لا ضرر على العملة', ai: 1, run: (cx) => {
        cx.f.spending.court = Math.max(0.5, cx.f.spending.court - 0.3);
        cx.f.spending.maintenance = Math.max(0.6, cx.f.spending.maintenance - 0.2);
        groupShock(cx, 'nobles', -5);
        return 'شُدّت الأحزمة في القصر. الأعيان يتهامسون عن بخل العرش.';
      } },
    ],
  },
  {
    id: 'tradeFair',
    cat: 'economy',
    cooldown: months(24),
    tone: 'opportunity',
    chance: (c) => (c.f.merchantConfidence > 55 && c.f.treasury > cost(c, 900) ? 0.03 : 0),
    title: () => 'موسم السوق الكبرى',
    body: (c) => `يقترح التجار إقامة سوق كبرى في ${c.state.provinces[c.f.capital].settlement.name} يُدعى إليها تجار الممالك جميعًا.`,
    options: (c) => [
      { id: 'host', label: 'إقامة السوق الكبرى', desc: `نحو ${gold(cost(c, 700))} الآن، وتجارة أنشط لاحقًا`, cost: cost(c, 700), ai: 1, run: (cx) => {
        spendGold(cx, cost(cx, 700));
        mconf(cx, 10);
        const cap = cx.state.provinces[cx.f.capital];
        cap.prosperity = clamp(cap.prosperity + 0.08, 0, 1);
        prestige(cx, 4);
        return 'توافد التجار من كل صوب، وعرفت الممالك اسم عاصمتنا.';
      } },
      { id: 'decline', label: 'ليس الآن', desc: '', ai: 0.5, run: () => 'أُجلت السوق إلى عام آخر.' },
    ],
  },

  // ======================= MORE POLITICS & COURT =======================
  {
    id: 'taxRevolt',
    cat: 'politics',
    cooldown: months(12),
    urgent: true,
    chance: (c) => (own(c).some((p) => p.unrest > 55 && !p.rebels) && c.f.taxes.land + c.f.taxes.poll * 3 > 0.2 ? 0.12 : 0),
    setup: (c) => {
      const p = own(c).filter((x) => x.unrest > 55 && !x.rebels).sort((a, b) => b.unrest - a.unrest)[0];
      return p ? { prov: p.id } : null;
    },
    title: () => 'جباة يُطردون من القرى',
    body: (c, d) => `أهل ${provName(c.state.provinces[d.prov])} طردوا جباة الخراج بالعصي، وأقسموا ألا يدفعوا درهمًا حتى يُرفع عنهم الظلم. الأمر لم يصبح ثورة بعد.`,
    options: (c) => [
      { id: 'lower', label: 'تخفيف الضرائب عن الإقليم', desc: 'نخسر جزءًا من الدخل ونكسب الولاء', ai: 1, run: (cx, dd) => {
        const p = cx.state.provinces[dd.prov];
        p.unrest = Math.max(0, p.unrest - 22);
        p.loyalty = clamp(p.loyalty + 8, 0, 100);
        cx.f.taxes.land = Math.max(0.03, cx.f.taxes.land - 0.005);
        return 'عاد الجباة بوجوه أخرى ومطالب أخف.';
      } },
      { id: 'troops', label: 'إرسال الجند لفرض الجباية', desc: 'هيبة… أو شرارة', ai: 0.6, run: (cx, dd) => {
        const p = cx.state.provinces[dd.prov];
        if (cx.rng.chance(0.45)) {
          p.rebels = { strength: Math.round(popTotal(p) * 0.015), cause: 'peasant', leader: -1, progress: 15, since: cx.state.day };
          return 'دخل الجند القرى، فحمل الفلاحون المناجل. صارت ثورة.';
        }
        p.unrest = Math.max(0, p.unrest - 10);
        groupShock(cx, 'farmers', -6);
        return 'دُفعت الضرائب تحت السيوف، وبقي الغضب تحت الرماد.';
      } },
      { id: 'notables', label: 'التفاوض مع وجهاء الإقليم', desc: 'نتيجة رهن مهارة الديوان', ai: 0.9, run: (cx, dd) => {
        const p = cx.state.provinces[dd.prov];
        const ok = cx.rng.chance(0.4 + ministerFactorFor(cx, 'justice') * 0.2);
        if (ok) {
          p.unrest = Math.max(0, p.unrest - 15);
          return 'اتفق القاضي مع الوجهاء على جدول للدفع وعفو عن المعتدين.';
        }
        p.unrest = clamp(p.unrest + 5, 0, 100);
        return 'فشلت المفاوضات، وخرج الوجهاء أكثر عنادًا.';
      } },
    ],
  },
  {
    id: 'noblesFeud',
    cat: 'politics',
    cooldown: months(20),
    chance: (c) => (c.state.characters.filter((x) => x.alive && x.faction === c.f.id && x.role === 'noble').length >= 2 ? 0.02 : 0),
    setup: (c) => {
      const n = c.state.characters.filter((x) => x.alive && x.faction === c.f.id && x.role === 'noble');
      if (n.length < 2) return null;
      return { a: n[0].id, b: n[1].id };
    },
    title: () => 'ثأر بين بيتين',
    body: (c, d) => `قُتل رجل من أتباع ${charName(charById(c.state, d.a))} على يد رجال ${charName(charById(c.state, d.b))}. البيتان يحشدان الأتباع، وكلٌّ يطلب حكم العرش لصالحه.`,
    options: () => [
      { id: 'arbitrate', label: 'تحكيم القاضي ودفع الدية', desc: 'عدل قد لا يرضي أحدًا', ai: 1, run: (cx, dd) => {
        const good = cx.rng.chance(0.5 + ministerFactorFor(cx, 'justice') * 0.25);
        for (const id of [dd.a, dd.b]) addMemory(charById(cx.state, id)!, cx.state.day, 'arbitrated', good ? 4 : -6, 0.3);
        legit(cx, good ? 3 : 0);
        return good ? 'قبل البيتان حكم القاضي، ودُفعت الدية في مجلس العرش.' : 'صدر الحكم، وخرج البيتان غير راضيين.';
      } },
      { id: 'sideA', label: 'الانحياز إلى البيت الأول', desc: 'حليف ممتن وخصم لدود', ai: 0.5, run: (cx, dd) => {
        addMemory(charById(cx.state, dd.a)!, cx.state.day, 'favored', 20, 0.2);
        addMemory(charById(cx.state, dd.b)!, cx.state.day, 'wronged', -30, 0.1);
        return 'مال العرش إلى البيت الأول. البيت الثاني لن ينسى.';
      } },
      { id: 'ignore', label: 'تركهم يتقاتلون', desc: 'اضطراب في الأقاليم', ai: 0.4, run: (cx) => {
        for (const p of own(cx).slice(0, 3)) p.unrest = clamp(p.unrest + 8, 0, 100);
        groupShock(cx, 'nobles', -4);
        return 'سالت الدماء بين البيتين أشهرًا قبل أن يتعبا.';
      } },
    ],
  },
  {
    id: 'heirQuestion',
    cat: 'court',
    cooldown: months(36),
    why: () => 'إن رحل العاهل وولي العهد صغير جاءت الوصاية؛ والخلافة المضطربة أخطر لحظات أي عرش.',
    tone: 'personal',
    chance: (c) => {
      const h = charById(c.state, c.f.heir);
      return h && ageOf(h, c.state.day) < 12 && c.state.characters.some((x) => x.alive && x.faction === c.f.id && x.family === c.f.dynasty && ageOf(x, c.state.day) >= 20 && x.id !== c.f.ruler) ? 0.03 : 0;
    },
    setup: (c) => {
      const adult = c.state.characters.find((x) => x.alive && x.faction === c.f.id && x.family === c.f.dynasty && ageOf(x, c.state.day) >= 20 && x.id !== c.f.ruler);
      return adult ? { adult: adult.id, heir: c.f.heir } : null;
    },
    title: () => 'سؤال الوراثة',
    body: (c, d) => `ولي العهد ${charName(charById(c.state, d.heir))} طفل صغير. بعض الأعيان يهمسون: ماذا لو رحل العاهل غدًا؟ ويقترحون تسمية ${charName(charById(c.state, d.adult))} وليًا للعهد بدلًا منه.`,
    options: () => [
      { id: 'keep', label: 'الإبقاء على ولي العهد الصغير', desc: 'وفاء للأصول، ومخاطرة الوصاية', ai: 1, run: (cx, dd) => {
        const a = charById(cx.state, dd.adult);
        if (a) addMemory(a, cx.state.day, 'passedOver', -12, 0.15);
        return 'ثبت العرش على الأصول. الكبار في الأسرة يحسبون السنين.';
      } },
      { id: 'designate', label: 'تسمية القريب البالغ وليًا للعهد', desc: 'استقرار الخلافة وجرح في البيت', ai: 0.6, run: (cx, dd) => {
        cx.f.heir = dd.adult;
        const a = charById(cx.state, dd.adult);
        if (a) {
          a.role = 'heir';
          a.secret = a.secret === 'pretender' ? 'none' : a.secret;
          addMemory(a, cx.state.day, 'designated', 30, 0.1);
        }
        legit(cx, -3);
        return 'صدر المرسوم بولاية العهد للقريب البالغ.';
      } },
    ],
  },
  {
    id: 'poetSatire',
    cat: 'society',
    cooldown: months(24),
    chance: (c) => (c.f.legitimacy < 50 ? 0.04 : 0.01),
    title: () => 'قصيدة هجاء',
    body: () => 'شاعر ذائع الصيت نظم قصيدة يهجو فيها العرش، والصبيان يرددونها في الأزقة. يقول فيها إن التاج أثقل من الرأس الذي يحمله.',
    options: (c) => [
      { id: 'imprison', label: 'سجن الشاعر', desc: 'تسكت القصيدة… أو تشتهر', ai: 0.4, run: (cx) => {
        groupShock(cx, 'scholars', -10);
        legit(cx, cx.rng.chance(0.5) ? -4 : 1);
        return 'سُجن الشاعر، وصارت القصيدة تُروى همسًا في كل بيت.';
      } },
      { id: 'reward', label: 'استدعاؤه ومكافأته', desc: `نحو ${gold(cost(c, 120))}؛ قد يمدح بدل أن يهجو`, cost: cost(c, 120), ai: 1, run: (cx) => {
        spendGold(cx, cost(cx, 120));
        legit(cx, 3);
        groupShock(cx, 'scholars', 4);
        return 'خرج الشاعر من المجلس بصرّة دنانير، ونظم قصيدة مدح بعد أسبوع.';
      } },
      { id: 'ignore', label: 'الترفع عن الرد', desc: 'الشعر يمر، أو يبقى', ai: 0.7, run: (cx) => {
        legit(cx, -2);
        return 'تجاهل العرش القصيدة. بعض الناس رأوا فيه حلمًا، وبعضهم ضعفًا.';
      } },
    ],
  },
  {
    id: 'studentProtest',
    cat: 'society',
    cooldown: months(24),
    chance: (c) => (own(c).some((p) => p.buildings.madrasa > 0) && c.f.groups.scholars.loyalty < 40 ? 0.05 : 0),
    title: () => 'طلاب المدرسة في الشوارع',
    body: () => 'طلاب المدرسة الكبرى أضربوا عن الدروس وخرجوا يطالبون بإطلاق أستاذ اعتُقل بسبب خطبة، وبزيادة أوقاف العلم.',
    options: (c) => [
      { id: 'concede', label: 'إطلاق الأستاذ وزيادة الأوقاف', desc: 'رضا العلماء وكلفة', cost: cost(c, 200), ai: 0.9, run: (cx) => {
        spendGold(cx, cost(cx, 200));
        cx.f.spending.education = Math.min(2, cx.f.spending.education + 0.2);
        groupShock(cx, 'scholars', 12);
        return 'عاد الطلاب إلى حلقاتهم، وعاد الأستاذ إلى كرسيه.';
      } },
      { id: 'crackdown', label: 'تفريقهم بالقوة', desc: 'هدوء مؤقت وحقد طويل', ai: 0.4, run: (cx) => {
        groupShock(cx, 'scholars', -15, 18);
        legit(cx, -3);
        return 'فُرّق الطلاب، وأُغلقت المدرسة شهرًا.';
      } },
      { id: 'dialogue', label: 'مجلس حوار مع كبار العلماء', desc: 'وسط بين الأمرين', ai: 1, run: (cx) => {
        groupShock(cx, 'scholars', 5);
        return 'جلس العرش مع العلماء، واتُّفق على أمور وأُجّلت أخرى.';
      } },
    ],
  },
  {
    id: 'folkHero',
    cat: 'society',
    cooldown: months(30),
    chance: (c) => (c.f.poverty > 0.35 ? 0.03 : 0.005),
    setup: (c) => {
      const p = own(c).filter((x) => x.id !== c.f.capital).sort((a, b) => b.unrest - a.unrest)[0];
      return p ? { prov: p.id } : null;
    },
    title: () => 'لص الفقراء',
    body: (c, d) => `في ${provName(c.state.provinces[d.prov])} عصابة يقودها رجل يسلب قوافل الأعيان ويوزع ما يأخذ على الفقراء. صار الناس ينشدون له الأغاني.`,
    options: () => [
      { id: 'hunt', label: 'مطاردته وتعليقه عبرة', desc: 'الأعيان يرضون والعامة يحزنون', ai: 0.6, run: (cx, dd) => {
        groupShock(cx, 'nobles', 5);
        groupShock(cx, 'farmers', -6);
        cx.state.provinces[dd.prov].unrest = clamp(cx.state.provinces[dd.prov].unrest + 6, 0, 100);
        return 'قُبض عليه بعد أشهر من المطاردة، وصار قبره مزارًا.';
      } },
      { id: 'pardon', label: 'العفو عنه وتجنيد رجاله', desc: 'جند جدد وغضب الأعيان', ai: 0.7, run: (cx, dd) => {
        const a = cx.state.armies.find((x) => x.faction === cx.f.id);
        if (a) a.units.scouts += 150;
        const p = cx.state.provinces[dd.prov];
        p.pop.farmers = Math.max(0, p.pop.farmers - 150);
        groupShock(cx, 'farmers', 5);
        groupShock(cx, 'nobles', -6);
        return 'دخل الرجل وأتباعه في خدمة العرش طلائعَ على الحدود.';
      } },
      { id: 'ignore', label: 'تجاهله', desc: 'القوافل تعاني', ai: 0.3, run: (cx) => {
        mconf(cx, -4);
        return 'استمر الرجل في عمله، واتسعت أسطورته.';
      } },
    ],
  },
  {
    id: 'clergyScholars',
    cat: 'society',
    cooldown: months(30),
    chance: () => 0.012,
    title: () => 'خلاف المنبر والمدرسة',
    body: () => 'كبار الفقهاء يطالبون بإخراج كتب الفلك والطب اليوناني من مناهج المدارس، والعلماء يرون في ذلك نكسة للعقل. الطرفان يريدان كلمة العرش.',
    options: () => [
      { id: 'clergy', label: 'الانحياز إلى الفقهاء', desc: 'المؤسسة الدينية ترضى', ai: 0.6, run: (cx) => {
        groupShock(cx, 'clergy', 10);
        groupShock(cx, 'scholars', -12);
        return 'أُخرجت الكتب من المناهج، وهاجر بعض العلماء إلى ممالك أخرى.';
      } },
      { id: 'scholars', label: 'الانحياز إلى العلماء', desc: 'العلم يزدهر والمنابر تعاتب', ai: 0.6, run: (cx) => {
        groupShock(cx, 'scholars', 10);
        groupShock(cx, 'clergy', -10);
        return 'بقيت الكتب، وأضيف إليها شرح جديد بأمر العرش.';
      } },
      { id: 'compromise', label: 'لجنة مشتركة', desc: 'لا يرضى أحد تمامًا', ai: 1, run: (cx) => {
        groupShock(cx, 'scholars', 2);
        groupShock(cx, 'clergy', 2);
        return 'تشكلت لجنة، ومضت السنون في المداولة.';
      } },
    ],
  },

  // ======================= MORE MILITARY =======================
  {
    id: 'veterans',
    cat: 'military',
    cooldown: months(24),
    chance: (c) => (c.state.wars.some((w) => w.ended && c.state.day - w.ended < 120 && (w.attackers.includes(c.f.id) || w.defenders.includes(c.f.id))) ? 0.2 : 0),
    title: () => 'قدامى المحاربين',
    body: () => 'عاد الجند من الحرب، ومعهم الجرحى والأرامل. وفد منهم يطالب بمعاشات أو أرض، ويذكّر بما بذلوه.',
    options: (c) => [
      { id: 'pensions', label: 'معاشات للجرحى والأرامل', desc: `نحو ${gold(cost(c, 400))}`, cost: cost(c, 400), ai: 1, run: (cx) => {
        spendGold(cx, cost(cx, 400));
        groupShock(cx, 'soldiers', 10);
        legit(cx, 2);
        return 'خُصصت المعاشات، وهتف الجند للعرش في ساحة العرض.';
      } },
      { id: 'land', label: 'منحهم أراضي على الحدود', desc: 'الأعيان يخسرون أرضًا', ai: 0.7, run: (cx) => {
        groupShock(cx, 'soldiers', 8);
        groupShock(cx, 'nobles', -6);
        return 'وُزعت أراضٍ على الحدود، وصار المحاربون فلاحين يحرسون التخوم.';
      } },
      { id: 'refuse', label: 'الاعتذار لضيق الخزينة', desc: 'الجند يتذكرون', ai: 0.4, run: (cx) => {
        groupShock(cx, 'soldiers', -10);
        return 'انصرف الوفد صامتًا. في الحرب القادمة سيكون حماسهم أقل.';
      } },
    ],
  },
  {
    id: 'armorers',
    cat: 'military',
    cooldown: months(36),
    chance: () => 0.01,
    title: () => 'صنّاع الدروع',
    body: () => 'جماعة من صنّاع الدروع والسيوف هربوا من حرب في بلاد بعيدة، ويعرضون صنعتهم على العرش مقابل ورش وأمان.',
    options: (c) => [
      { id: 'hire', label: 'إيواؤهم وتمويل ورشهم', desc: `نحو ${gold(cost(c, 500))}؛ عتاد أفضل للجيش`, cost: cost(c, 500), ai: 1, run: (cx) => {
        spendGold(cx, cost(cx, 500));
        for (const a of armiesOf(cx.state, cx.f.id)) a.equipment = clamp(a.equipment + 0.12, 0, 1);
        const cap = cx.state.provinces[cx.f.capital];
        cap.buildings.workshop = Math.min(3, cap.buildings.workshop + 1);
        return 'اشتعلت الأفران في دور الصناعة، وتحسّن عتاد الجند.';
      } },
      { id: 'decline', label: 'صرفهم بلطف', desc: '', ai: 0.4, run: () => 'مضى الصنّاع إلى مملكة أخرى. ربما مملكة خصم.' },
    ],
  },
  {
    id: 'mercenaries',
    cat: 'military',
    cooldown: months(24),
    chance: (c) => (warsOf(c.state, c.f.id).length > 0 ? 0.08 : 0.01),
    title: () => 'سرية مرتزقة',
    body: (c) => `قائد مرتزقة يعرض سريّته (نحو ${num(1500)} مقاتل محنّك) مقابل ${gold(cost(c, 1100))} مقدمًا ورواتب كاملة. ولاؤهم لمن يدفع.`,
    options: (c) => [
      { id: 'hire', label: 'استئجار السرية', desc: 'رجال جاهزون الآن، وولاء رقيق', cost: cost(c, 1100), ai: 0.8, run: (cx) => {
        const paid = spendGold(cx, cost(cx, 1100));
        if (paid < cost(cx, 1100) * 0.9) return 'لم تكفِ الخزينة، فانصرف المرتزقة.';
        const cap = cx.state.provinces[cx.f.capital];
        const a = cx.state.armies.find((x) => x.faction === cx.f.id && x.location === cap.id);
        if (a) {
          // hired men from beyond the map: recorded as immigrants
          a.units.infantry += 900;
          a.units.cavalry += 400;
          a.units.archers += 200;
          cx.state.demo.immigrated += 1500;
          a.loyalty = clamp(a.loyalty - 0.1, 0, 1);
          a.experience = clamp(a.experience + 0.05, 0, 1);
          return 'دخل المرتزقة العاصمة بخيولهم وأعلامهم الغريبة.';
        }
        refundGold(cx, paid);
        return 'لا جيش في العاصمة يضمّهم إليه؛ ردّ الديوان المال.';
      } },
      { id: 'decline', label: 'رفض العرض', desc: '', ai: 0.6, run: () => 'مضى المرتزقة يبحثون عن حرب أخرى — ربما عند خصومنا.' },
    ],
  },
  {
    id: 'deserterBands',
    cat: 'military',
    cooldown: months(18),
    chance: (c) => (armiesOf(c.state, c.f.id).some((a) => a.arrears > 1) ? 0.1 : 0),
    setup: (c) => {
      const p = own(c).filter((x) => x.id !== c.f.capital).sort((a, b) => b.unrest - a.unrest)[0];
      return p ? { prov: p.id } : null;
    },
    title: () => 'عصابات الفارّين',
    body: (c, d) => `جند فرّوا من الجيش لتأخر رواتبهم صاروا عصابات تنهب قرى ${provName(c.state.provinces[d.prov])}.`,
    options: () => [
      { id: 'amnesty', label: 'عفو عام لمن يعود', desc: 'يعود بعضهم، ويُكافأ الهاربون', ai: 1, run: (cx, dd) => {
        const a = cx.state.armies.find((x) => x.faction === cx.f.id);
        const p = cx.state.provinces[dd.prov];
        const n = Math.min(400, Math.round(p.pop.farmers * 0.005));
        if (a && n > 0) {
          p.pop.farmers -= n;
          a.units.infantry += n;
        }
        groupShock(cx, 'soldiers', 3);
        return `عاد ${num(n)} من الفارّين إلى الصفوف بعد العفو.`;
      } },
      { id: 'hunt', label: 'مطاردتهم', desc: 'هيبة وكلفة', ai: 0.7, run: (cx, dd) => {
        spendGold(cx, cost(cx, 150));
        cx.state.provinces[dd.prov].unrest = Math.max(0, cx.state.provinces[dd.prov].unrest - 8);
        return 'طوردت العصابات في الوديان حتى تفرقت.';
      } },
      { id: 'ignore', label: 'تجاهلهم', desc: 'القرى تدفع الثمن', ai: 0.3, run: (cx, dd) => {
        const p = cx.state.provinces[dd.prov];
        p.devastation = clamp(p.devastation + 0.1, 0, 1);
        p.unrest = clamp(p.unrest + 10, 0, 100);
        return 'استمر النهب، ولعن الناس الجيش والعرش معًا.';
      } },
    ],
  },

  // ======================= MORE DIPLOMACY =======================
  {
    id: 'asylum',
    cat: 'diplomacy',
    cooldown: months(36),
    chance: (c) => (nbOf(c).some((n) => c.state.factions[n].stability < 40) ? 0.02 : 0.004),
    setup: (c) => {
      const ns = nbOf(c).filter((n) => c.state.factions[n].alive);
      if (!ns.length) return null;
      const n = ns.sort((a, b) => c.state.factions[a].stability - c.state.factions[b].stability)[0];
      return { from: n };
    },
    title: () => 'أمير لاجئ',
    body: (c, d) => `أمير من بيت ${c.state.factions[d.from].name} فرّ من بلاطه بعد خلاف مع العاهل، ويطلب اللجوء. يقول إن له في بلاده أنصارًا وحقًا في العرش.`,
    options: () => [
      { id: 'grant', label: 'منحه اللجوء', desc: 'ورقة في يدنا وعداوة جارنا', ai: 0.8, run: (cx, dd) => {
        const o = cx.state.factions[dd.from];
        addMemory(o.relations[cx.f.id], cx.state.day, 'harboredPretender', -25, 0.15);
        const border = cx.state.provinces.filter((p) => p.owner === o.id && p.neighbors.some((n) => cx.state.provinces[n].owner === cx.f.id));
        if (border.length) {
          const p = cx.rng.pick(border);
          if (!cx.f.relations[o.id].claimProvinces.includes(p.id)) cx.f.relations[o.id].claimProvinces.push(p.id);
        }
        prestige(cx, 2);
        return `استقر الأمير في قصر للضيافة. في بلاط ${o.short} غضب، وفي يدنا ورقة.`;
      } },
      { id: 'refuse', label: 'الاعتذار', desc: 'نتجنب المشاكل', ai: 0.8, run: () => 'غادر الأمير إلى بلاط آخر.' },
      { id: 'handover', label: 'تسليمه إلى بلاده', desc: 'ود جارنا، وسمعة باردة', ai: 0.4, run: (cx, dd) => {
        const o = cx.state.factions[dd.from];
        addMemory(o.relations[cx.f.id], cx.state.day, 'handedOver', 25, 0.15);
        legit(cx, -2);
        return `سُلّم الأمير إلى رسل ${o.short}. لم يُعرف بعدها ما حلّ به.`;
      } },
    ],
  },
  {
    id: 'passage',
    cat: 'diplomacy',
    cooldown: months(24),
    chance: (c) => (nbOf(c).some((n) => warsOf(c.state, n).length > 0 && !isAtWar(c.state, n, c.f.id)) ? 0.04 : 0),
    setup: (c) => {
      const n = nbOf(c).find((x) => warsOf(c.state, x).length > 0 && !isAtWar(c.state, x, c.f.id));
      if (n === undefined) return null;
      const war = warsOf(c.state, n)[0];
      const enemy = (war.attackers.includes(n) ? war.defenders : war.attackers)[0];
      return { from: n, enemy };
    },
    title: (c, d) => `${c.state.factions[d.from].short} يطلب الميرة`,
    body: (c, d) => `${c.state.factions[d.from].name} في حرب مع ${c.state.factions[d.enemy]?.name ?? 'خصم'}، ويطلب شراء الحبوب والعلف منا لجيوشه.`,
    options: (c) => [
      { id: 'sell', label: 'البيع بسعر مرتفع', desc: 'مال، وعداوة الطرف الآخر', ai: 0.8, run: (cx, dd) => {
        const amt = Math.min(cx.f.granary * 0.25, 60000);
        cx.f.granary -= amt;
        gainGold(cx, amt * BASE_GRAIN_PRICE * cx.f.priceLevel * 1.6, 'grainSale');
        addMemory(cx.state.factions[dd.from].relations[cx.f.id], cx.state.day, 'supplied', 10, 0.3);
        const e = cx.state.factions[dd.enemy];
        if (e) addMemory(e.relations[cx.f.id], cx.state.day, 'suppliedEnemy', -15, 0.3);
        return `بيعت ${num(amt)} حصة بربح وفير.`;
      } },
      { id: 'refuse', label: 'الحياد التام', desc: '', ai: 0.8, run: () => 'أعلن الديوان حياده، وردّ الرسول.' },
    ],
  },
  {
    id: 'envoyInsult',
    cat: 'diplomacy',
    cooldown: months(30),
    chance: (c) => (nbOf(c).some((n) => c.f.relations[n].opinion < -30) ? 0.025 : 0),
    setup: (c) => {
      const n = nbOf(c).find((x) => c.f.relations[x].opinion < -30);
      return n === undefined ? null : { from: n };
    },
    title: () => 'سفير متعجرف',
    body: (c, d) => `سفير ${c.state.factions[d.from].name} سخر في مجلس العرش من ${c.f.name} أمام الأعيان، وقال إن ممالك الرمل لا تستحق السفراء.`,
    options: () => [
      { id: 'expel', label: 'طرد السفير', desc: 'كرامة، وقطيعة', ai: 0.8, run: (cx, dd) => {
        prestige(cx, 4);
        addMemory(cx.state.factions[dd.from].relations[cx.f.id], cx.state.day, 'expelled', -15, 0.3);
        return 'طُرد السفير قبل غروب الشمس.';
      } },
      { id: 'apology', label: 'المطالبة باعتذار رسمي', desc: '', ai: 0.8, run: (cx, dd) => {
        const o = cx.state.factions[dd.from];
        if (militaryPower(cx.state, cx.f.id) > militaryPower(cx.state, o.id) * 0.8 && cx.rng.chance(0.6)) {
          prestige(cx, 3);
          return `وصل اعتذار ${o.short} مكتوبًا.`;
        }
        prestige(cx, -2);
        return `تجاهل ${o.short} المطالبة.`;
      } },
      { id: 'ignore', label: 'الصبر عليه', desc: 'الأعيان يرون ضعفًا', ai: 0.4, run: (cx) => {
        groupShock(cx, 'nobles', -4);
        return 'ابتلع المجلس الإهانة.';
      } },
    ],
  },
  {
    id: 'embargoThreat',
    cat: 'diplomacy',
    cooldown: months(30),
    chance: (c) => (c.f.taxes.trade > 0.1 && nbOf(c).some((n) => militaryPower(c.state, n) > militaryPower(c.state, c.f.id) * 1.4) ? 0.025 : 0),
    setup: (c) => {
      const n = nbOf(c).find((x) => militaryPower(c.state, x) > militaryPower(c.state, c.f.id) * 1.4);
      return n === undefined ? null : { from: n };
    },
    title: (c, d) => `${c.state.factions[d.from].short} يهدد بالحظر`,
    body: (c, d) => `${c.state.factions[d.from].name} يطالب بخفض المكوس على تجاره، وإلا أغلق حدوده في وجه قوافلنا.`,
    options: () => [
      { id: 'comply', label: 'خفض المكوس لهم', desc: 'دخل أقل وسلام تجاري', ai: 0.8, run: (cx, dd) => {
        cx.f.taxes.trade = Math.max(0.03, cx.f.taxes.trade - 0.02);
        addTreaty(cx.state, 'trade', cx.f.id, dd.from);
        prestige(cx, -2);
        return 'خُفضت المكوس ووُقّع اتفاق تجاري.';
      } },
      { id: 'refuse', label: 'الرفض', desc: 'نخاطر بالحظر', ai: 0.6, run: (cx, dd) => {
        const o = cx.state.factions[dd.from];
        if (cx.rng.chance(0.55)) {
          o.relations[cx.f.id].embargo = true;
          return `نفّذ ${o.short} تهديده وأغلق الحدود.`;
        }
        return `لم ينفّذ ${o.short} تهديده… بعد.`;
      } },
    ],
  },

  // ======================= 3.0: PEACEFUL TIMES — opportunities, people, culture =======================
  // The director favours these after calm months; each still needs real conditions.
  {
    id: 'poetPatronage',
    cat: 'society',
    tone: 'opportunity',
    cooldown: months(30),
    chance: (c) => (!warsOf(c.state, c.f.id).length && c.f.treasury > cost(c, 300) ? 0.02 + (c.f.legitimacy < 55 ? 0.01 : 0) : 0),
    setup: (c) => {
      const poet = courtiers(c, (x) => x.role === 'scholar' || x.stats.int >= 14).sort((a, b) => b.stats.int - a.stats.int)[0];
      return { char: poet?.id ?? -1 };
    },
    why: (c) => `رضا العلماء ${num(c.f.groups.scholars.loyalty)} من مئة، والشرعية ${num(c.f.legitimacy)}؛ الشعر يحفظ أسماء الملوك وزلّاتهم معًا.`,
    title: () => 'شاعر يطلب رعاية العرش',
    body: (c, d) => {
      const ch = charById(c.state, d.char);
      const who = ch ? `${charName(ch)}، المعروف في البلاط بحسن البيان،` : 'شاعر من أهل البادية ذاع اسمه في الأسواق';
      return `${who} يقف بباب الديوان بقصيدة في ${c.state.provinces[c.f.capital].settlement.name} وأهلها، ويسأل أن يكون شاعر البلاط. القصيدة جميلة، والشاعر يعرف قيمتها.`;
    },
    options: (c) => [
      { id: 'patron', label: 'تعيينه شاعرًا للبلاط', desc: `نحو ${gold(cost(c, 240))}؛ مديح يسافر إلى الممالك`, cost: cost(c, 240), ai: 0.8, run: (cx, d) => {
        spendGold(cx, cost(cx, 240));
        legit(cx, 2);
        prestige(cx, 1);
        groupShock(cx, 'scholars', 5);
        const ch = charById(cx.state, d.char);
        if (ch) addMemory(ch, cx.state.day, 'patronage', 15, 0.2);
        if (cx.rng.chance(0.3)) {
          for (const n of nbOf(cx)) opinionShift(cx, n, 2, 'ode');
          return 'صارت القصيدة تُنشد في أسواق الجيران، وذُكر العرش فيها بالكرم والحكمة.';
        }
        return 'أخذ الشاعر مكانه في مجالس البلاط، وصار يُنشد في كل مناسبة.';
      } },
      { id: 'gift', label: 'صرّة دنانير لقصيدة واحدة', desc: `نحو ${gold(cost(c, 60))}`, cost: cost(c, 60), ai: 1, run: (cx) => {
        spendGold(cx, cost(cx, 60));
        legit(cx, 1);
        groupShock(cx, 'scholars', 2);
        return 'خرج الشاعر راضيًا بصرّته، ووعد بقصيدة أخرى في العيد.';
      } },
      { id: 'decline', label: 'الاعتذار بلطف', desc: 'لا كلفة، وقد يحمل قصيدته إلى بلاط آخر', ai: 0.6, run: (cx) => {
        groupShock(cx, 'scholars', -2);
        if (cx.rng.chance(0.3)) {
          legit(cx, -1);
          return 'حمل الشاعر قصيدته إلى بلاط آخر، وقيل إنه غيّر اسم الممدوح فيها.';
        }
        return 'انصرف الشاعر بأدب، ولم يُسمع عنه بعدها.';
      } },
    ],
  },
  {
    id: 'foreignScholar',
    cat: 'society',
    tone: 'opportunity',
    cooldown: months(36),
    chance: (c) => (!warsOf(c.state, c.f.id).length && farRealm(c) !== undefined && c.state.provinces[c.f.capital].literacy < 0.7 ? 0.018 : 0),
    setup: (c) => {
      const o = farRealm(c);
      return o === undefined ? null : { from: o };
    },
    why: (c) => `القراءة في العاصمة ${pct(c.state.provinces[c.f.capital].literacy)}؛ العلماء يرفعون التعليم ويخرّجون الكتّاب والأطباء.`,
    title: () => 'عالِم من بلاد بعيدة',
    body: (c, d) => `وصل إلى ${c.state.provinces[c.f.capital].settlement.name} عالم من ${c.state.factions[d.from].name}، يحمل كتبًا في الفلك والطب والحساب لم يرَ أهل البلاد مثلها، ويسأل إن كان في المملكة من يرعى العلم. بعض الفقهاء يتوجّسون من كتبه.`,
    options: (c) => [
      { id: 'host', label: 'استضافته في العاصمة وفتح مجلس له', desc: `نحو ${gold(cost(c, 400))}`, cost: cost(c, 400), ai: 0.8, run: (cx, d) => {
        spendGold(cx, cost(cx, 400));
        const cap = cx.state.provinces[cx.f.capital];
        cap.literacy = clamp(cap.literacy + 0.02, 0, 1);
        groupShock(cx, 'scholars', 6);
        groupShock(cx, 'clergy', -2);
        opinionShift(cx, d.from, 5, 'scholar');
        return 'اجتمع طلاب العلم حول الضيف، ونُسخت كتبه في خزانة العاصمة.';
      } },
      { id: 'madrasa', label: 'إلحاقه بمدرسة في الأقاليم', desc: `نحو ${gold(cost(c, 150))}`, cost: cost(c, 150), ai: 1, run: (cx) => {
        spendGold(cx, cost(cx, 150));
        const p = own(cx).filter((x) => x.buildings.madrasa > 0).sort((a, b) => a.literacy - b.literacy)[0] ?? cx.state.provinces[cx.f.capital];
        p.literacy = clamp(p.literacy + 0.015, 0, 1);
        groupShock(cx, 'scholars', 3);
        return `استقر العالم في ${provName(p)}، يعلّم في المدرسة ويطبّب الفقراء.`;
      } },
      { id: 'decline', label: 'شكره وتوديعه', desc: 'لا كلفة', ai: 0.5, run: (cx) => {
        groupShock(cx, 'scholars', -3);
        return 'مضى العالم بكتبه إلى بلاد أخرى.';
      } },
    ],
  },
  {
    id: 'waterWheel',
    cat: 'economy',
    tone: 'opportunity',
    cooldown: months(48),
    chance: (c) => (riverFarm(c) ? 0.015 : 0),
    setup: (c) => {
      const p = riverFarm(c);
      return p ? { prov: p.id } : null;
    },
    why: (c, d) => `الري في ${provName(c.state.provinces[d.prov])} عند المستوى ${num(c.state.provinces[d.prov].buildings.irrigation)}؛ كل قناة جديدة تعني خبزًا أكثر في سنوات الجفاف.`,
    title: () => 'ناعورة لم يُرَ مثلها',
    body: (c, d) => {
      const m = charById(c.state, c.f.council.agriculture);
      return `صانع من ${provName(c.state.provinces[d.prov])} صنع نموذجًا لناعورة ترفع الماء إلى الحقول العالية بنصف الجهد، ويطلب مالًا ليبني واحدة كاملة. ${m ? `${m.name}، ناظر الزراعة، لم يحسم رأيه` : 'لا ناظر للزراعة يحكم فيها'}: قد تكون فتحًا، وقد تكون خشبًا يدور بلا ماء.`;
    },
    options: (c) => [
      { id: 'fund', label: 'تمويل بناء الناعورة', desc: `نحو ${gold(cost(c, 500))}؛ النجاح غير مضمون`, cost: cost(c, 500), ai: 0.9, run: (cx, d) => {
        spendGold(cx, cost(cx, 500));
        const m = charById(cx.state, cx.f.council.agriculture);
        const odds = clamp(0.45 + ((m?.alive ? m.stats.ste : 6) - 10) / 40, 0.2, 0.75);
        const p = cx.state.provinces[d.prov];
        if (cx.rng.chance(odds) && p.owner === cx.f.id) {
          p.buildings.irrigation = Math.min(BUILDING_INFO.irrigation.max, p.buildings.irrigation + 1);
          p.prosperity = clamp(p.prosperity + 0.04, 0, 1);
          groupShock(cx, 'farmers', 4);
          groupShock(cx, 'artisans', 3);
          return `دارت الناعورة، وارتفع الماء إلى حقول لم تعرفه من قبل في ${provName(p)}. صار الصانع يُستدعى إلى القرى.`;
        }
        groupShock(cx, 'artisans', 1);
        return 'انكسر محور الناعورة في أول فيضان. تعلم الصانع شيئًا، وخسرت الخزينة مالها.';
      } },
      { id: 'buy', label: 'شراء الفكرة لورش الدولة', desc: `نحو ${gold(cost(c, 150))}؛ أبطأ وأرخص`, cost: cost(c, 150), ai: 1, run: (cx, d) => {
        spendGold(cx, cost(cx, 150));
        groupShock(cx, 'artisans', 2);
        const p = cx.state.provinces[d.prov];
        if (cx.rng.chance(0.3) && p.owner === cx.f.id) {
          p.buildings.irrigation = Math.min(BUILDING_INFO.irrigation.max, p.buildings.irrigation + 1);
          return 'بعد شهور من التجريب في ورش الدولة، عملت الناعورة كما وعد صانعها.';
        }
        return 'وُضع النموذج في ورش الدولة، والكتّاب يكتبون عنه التقارير.';
      } },
      { id: 'decline', label: 'صرفه', desc: 'لا كلفة', ai: 0.5, run: (cx) => {
        groupShock(cx, 'artisans', -2);
        return 'حمل الصانع نموذجه وعاد إلى قريته.';
      } },
    ],
  },
  {
    id: 'huntInvitation',
    cat: 'diplomacy',
    tone: 'personal',
    cooldown: months(36),
    chance: (c) => (!warsOf(c.state, c.f.id).length && friendlyNeighbor(c) !== undefined ? 0.02 : 0),
    setup: (c) => {
      const o = friendlyNeighbor(c);
      return o === undefined ? null : { from: o };
    },
    why: (c, d) => `رأي ${c.state.factions[d.from].short} فينا ${num(c.state.factions[d.from].relations[c.f.id].opinion)}؛ الود مع الجيران يقلّل خطر الحرب ويفتح أبواب التجارة.`,
    title: (c, d) => `${c.state.factions[d.from].short} يدعو إلى رحلة صيد`,
    body: (c, d) => `دعا عاهل ${c.state.factions[d.from].name} العرشَ إلى رحلة صيد بالصقور في بواديه. الصيد عند الملوك سياسة: من يركب معك اليوم قد يقف معك غدًا.`,
    options: (c) => [
      { id: 'go', label: 'الذهاب بموكب ملكي', desc: `نحو ${gold(cost(c, 300))}؛ ود كبير، ورحلة لا تخلو من خطر`, cost: cost(c, 300), ai: 0.8, run: (cx, d) => {
        spendGold(cx, cost(cx, 300));
        opinionShift(cx, d.from, 12, 'hunt');
        cx.state.factions[d.from].relations[cx.f.id].trust = clamp(cx.state.factions[d.from].relations[cx.f.id].trust + 5, 0, 100);
        prestige(cx, 1);
        const r = charById(cx.state, cx.f.ruler);
        if (r && cx.rng.chance(0.06)) {
          r.health = clamp(r.health - 0.15, 0.05, 1);
          return 'كان الصيد موفقًا والضيافة كريمة، لكن العاهل سقط عن فرسه وعاد بكتف مخلوعة.';
        }
        return `عاد العاهل بصقر هدية من مضيفه، وبكلمات ود قيلت على نار البادية.`;
      } },
      { id: 'send', label: 'إيفاد ولي العهد أو أحد الأعيان', desc: `نحو ${gold(cost(c, 80))}`, cost: cost(c, 80), ai: 1, run: (cx, d) => {
        spendGold(cx, cost(cx, 80));
        opinionShift(cx, d.from, 5, 'hunt');
        const h = charById(cx.state, cx.f.heir);
        if (h && h.alive && ageOf(h, cx.state.day) >= 14) {
          if (cx.rng.chance(0.4)) h.stats.dip = Math.min(20, h.stats.dip + 1);
          addMemory(h, cx.state.day, 'hunt', 6, 0.2);
          return `ركب ولي العهد ${h.name} مع مضيفه، وعاد أكثر معرفة بأحوال الجيران.`;
        }
        return 'ذهب وفد من الأعيان، فأحسن المضيف استقبالهم.';
      } },
      { id: 'decline', label: 'الاعتذار', desc: 'لا كلفة؛ قد يُفهم جفاءً', ai: 0.5, run: (cx, d) => {
        opinionShift(cx, d.from, -6, 'snub');
        return 'اعتذر العرش بمشاغل الحكم. قال المضيف إنه يفهم، ولم يبدُ عليه ذلك.';
      } },
    ],
  },
  {
    id: 'heirEducation',
    cat: 'court',
    tone: 'personal',
    cooldown: months(30),
    chance: (c) => (youngRoyal(c) ? 0.04 : 0),
    setup: (c) => {
      const h = youngRoyal(c);
      return h ? { heir: h.id } : null;
    },
    why: (c, d) => (d.heir === c.f.heir ? 'ولي العهد سيرث العرش؛ ما يتعلمه اليوم سيحكم به المملكة غدًا.' : 'أبناء البيت الحاكم ولاة الغد وقادته؛ وقد يصير أحدهم وارث العرش.'),
    title: (c, d) => (d.heir === c.f.heir ? 'تعليم ولي العهد' : 'تعليم أحد أبناء البيت الحاكم'),
    body: (c, d) => {
      const h = charById(c.state, d.heir)!;
      return `بلغ ${d.heir === c.f.heir ? 'ولي العهد' : h.gender === 'f' ? 'الأميرة' : 'الأمير'} ${h.name} ${num(ageOf(h, c.state.day))} سنة، وحان وقت اختيار من يعلّمه. العلماء والقادة ورجال البلاط كلٌّ يرى أن طريقه هو الأصلح.`;
    },
    options: (c) => [
      { id: 'scholars', label: 'مجالس العلماء والكتب', desc: `نحو ${gold(cost(c, 200))}`, cost: cost(c, 200), ai: 1, run: (cx, d) => {
        spendGold(cx, cost(cx, 200));
        const h = charById(cx.state, d.heir);
        if (!h || !h.alive) return 'لم يعد للأمر موضع.';
        cx.f.lastAction['heirEdu_' + h.id] = cx.state.day;
        h.stats.int = Math.min(20, h.stats.int + cx.rng.int(1, 2));
        groupShock(cx, 'scholars', 3);
        return `صار ${h.name} يقضي نهاره بين الكتب، ويناقش شيوخه في الفلك والفقه.`;
      } },
      { id: 'soldiers', label: 'التدريب مع فرسان الحرس', desc: `نحو ${gold(cost(c, 150))}`, cost: cost(c, 150), ai: 0.9, run: (cx, d) => {
        spendGold(cx, cost(cx, 150));
        const h = charById(cx.state, d.heir);
        if (!h || !h.alive) return 'لم يعد للأمر موضع.';
        cx.f.lastAction['heirEdu_' + h.id] = cx.state.day;
        h.stats.mar = Math.min(20, h.stats.mar + cx.rng.int(1, 2));
        groupShock(cx, 'soldiers', 3);
        return `تعلّم ${h.name} الفروسية والرمي، والجند يتحدثون عن شجاعته.`;
      } },
      { id: 'court', label: 'إبقاؤه في مجالس الحكم', desc: 'لا كلفة؛ يتعلم بالمجالسة', ai: 0.8, run: (cx, d) => {
        const h = charById(cx.state, d.heir);
        if (!h || !h.alive) return 'لم يعد للأمر موضع.';
        cx.f.lastAction['heirEdu_' + h.id] = cx.state.day;
        if (cx.rng.chance(0.5)) h.stats.dip = Math.min(20, h.stats.dip + 1);
        else h.stats.ste = Math.min(20, h.stats.ste + 1);
        groupShock(cx, 'nobles', 2);
        return `جلس ${h.name} صامتًا في مجالس الديوان، يسمع ويحفظ.`;
      } },
    ],
  },
  {
    id: 'pilgrimCaravan',
    cat: 'society',
    tone: 'opportunity',
    cooldown: months(30),
    chance: (c) => (!warsOf(c.state, c.f.id).length && own(c).length >= 2 ? 0.018 : 0),
    setup: (c) => {
      const p = own(c).filter((x) => x.id !== c.f.capital).sort((a, b) => b.unrest - a.unrest)[0] ?? c.state.provinces[c.f.capital];
      return { prov: p.id, from: farRealm(c) ?? -1 };
    },
    why: (c) => `رضا المؤسسة الدينية ${num(c.f.groups.clergy.loyalty)} من مئة؛ حماية الحجاج ترفع مكانة العرش عند الناس والعلماء.`,
    title: () => 'قافلة حجاج تطلب الحماية',
    body: (c, d) => `قافلة كبيرة من الحجاج${d.from >= 0 ? ` من ${c.state.factions[d.from].name}` : ''} تطلب عبور أراضينا في طريقها إلى المزارات، وتخشى قطاع الطرق في ${provName(c.state.provinces[d.prov])}.`,
    options: (c) => [
      { id: 'escort', label: 'حراستها بفرقة من الجند', desc: `نحو ${gold(cost(c, 150))}`, cost: cost(c, 150), ai: 1, run: (cx) => {
        spendGold(cx, cost(cx, 150));
        groupShock(cx, 'clergy', 6);
        legit(cx, 2);
        prestige(cx, 1);
        const a = armiesOf(cx.state, cx.f.id).sort((x, y) => armySize(y) - armySize(x))[0];
        if (a) a.fatigue = clamp(a.fatigue + 0.05, 0, 1);
        return 'سارت القافلة آمنة تحت رايات العرش، ودعا الحجاج للعاهل في كل منزل.';
      } },
      { id: 'fee', label: 'فرض رسم عبور', desc: `يدخل الخزينة نحو ${gold(cost(c, 120))}`, ai: 0.6, run: (cx) => {
        gainGold(cx, cost(cx, 120), 'windfall');
        groupShock(cx, 'clergy', -5);
        mconf(cx, 1);
        return 'دفع الحجاج الرسم وهم يتهامسون عن عرش يأخذ من عابري السبيل.';
      } },
      { id: 'free', label: 'السماح بالعبور دون حراسة', desc: 'لا كلفة؛ والطريق غير آمن', ai: 0.5, run: (cx) => {
        if (cx.rng.chance(0.3)) {
          legit(cx, -2);
          groupShock(cx, 'clergy', -3);
          return 'نُهبت القافلة في الطريق، وحمّل الناس العرش جزءًا من الذنب.';
        }
        return 'عبرت القافلة بسلام، والحمد لله.';
      } },
    ],
  },
  {
    id: 'distantGift',
    cat: 'diplomacy',
    tone: 'opportunity',
    cooldown: months(36),
    chance: (c) => (farRealm(c) !== undefined ? 0.012 * (c.f.prestige > 50 ? 1.6 : 1) : 0),
    setup: (c) => {
      const o = farRealm(c);
      return o === undefined ? null : { from: o };
    },
    why: (c, d) => `رأي ${c.state.factions[d.from].short} فينا ${num(c.state.factions[d.from].relations[c.f.id].opinion)}؛ الهدايا بين الملوك لغة سياسية، وما نرده يُقرأ في الممالك كلها.`,
    title: (c, d) => `هدية من ${c.state.factions[d.from].short}`,
    body: (c, d) => `وصل رسول من ${c.state.factions[d.from].name} البعيدة يحمل خيولًا أصيلة وأقمشة وعطورًا، ورسالة ود من عاهلها. لا يطلب شيئًا، وهذا بالذات ما يجعل الرد مهمًا.`,
    options: (c) => [
      { id: 'generous', label: 'ردّ الهدية بأكرم منها', desc: `نحو ${gold(cost(c, 350))}`, cost: cost(c, 350), ai: 0.8, run: (cx, d) => {
        spendGold(cx, cost(cx, 350));
        opinionShift(cx, d.from, 12, 'gift');
        const r = cx.state.factions[d.from].relations[cx.f.id];
        r.trust = clamp(r.trust + 5, 0, 100);
        prestige(cx, 2);
        return 'عاد الرسول محمّلًا بهدايا العرش، وصار اسمنا يُذكر بالكرم في بلاط بعيد.';
      } },
      { id: 'modest', label: 'ردّ هدية لائقة', desc: `نحو ${gold(cost(c, 100))}`, cost: cost(c, 100), ai: 1, run: (cx, d) => {
        spendGold(cx, cost(cx, 100));
        opinionShift(cx, d.from, 5, 'gift');
        return 'رُدّت الهدية بمثلها، وكُتبت رسالة شكر بليغة.';
      } },
      { id: 'keep', label: 'قبولها بالشكر وحده', desc: 'تدخل الخيول والأقمشة الخزينة؛ وقد يُفهم بخلًا', ai: 0.4, run: (cx, d) => {
        gainGold(cx, cost(cx, 70), 'windfall');
        opinionShift(cx, d.from, -6, 'ingratitude');
        prestige(cx, -1);
        return 'بيعت الخيول في السوق، وكُتبت رسالة شكر قصيرة. قيل في البلاط البعيد إن عرشنا يأخذ ولا يعطي.';
      } },
    ],
  },
  {
    id: 'royalManuscript',
    cat: 'society',
    tone: 'opportunity',
    cooldown: months(48),
    chance: (c) => (!warsOf(c.state, c.f.id).length && c.f.treasury > cost(c, 500) ? 0.012 + (c.f.groups.scholars.loyalty > 60 ? 0.008 : 0) : 0),
    setup: (c) => {
      const s = courtiers(c, (x) => x.role === 'scholar').sort((a, b) => b.stats.int - a.stats.int)[0];
      return { char: s?.id ?? -1 };
    },
    why: () => 'ذاكرة المملكة المكتوبة ترفع هيبتها، وتبقى بعد أن تُنسى الأيام.',
    title: () => 'مخطوطة ملكية',
    body: (c, d) => {
      const ch = charById(c.state, d.char);
      return `${ch ? `${charName(ch)}، أبرع خطاطي البلاط،` : 'خطاط مشهور من أهل العاصمة'} يعرض أن يكتب للعرش نسخة مذهّبة من أخبار المملكة وأنساب ملوكها، تُحفظ في خزانة الكتب وتُهدى نسخ منها إلى الملوك.`;
    },
    options: (c) => [
      { id: 'grand', label: 'مخطوطة مذهّبة ونسخ للملوك', desc: `نحو ${gold(cost(c, 450))}`, cost: cost(c, 450), ai: 0.7, run: (cx) => {
        spendGold(cx, cost(cx, 450));
        prestige(cx, 3);
        legit(cx, 2);
        groupShock(cx, 'scholars', 4);
        for (const n of nbOf(cx)) opinionShift(cx, n, 2, 'manuscript');
        return 'أمضى الخطاط عامًا في عمله، وصارت المخطوطة حديث المجالس في الممالك.';
      } },
      { id: 'modest', label: 'نسخة واحدة لخزانة الكتب', desc: `نحو ${gold(cost(c, 100))}`, cost: cost(c, 100), ai: 1, run: (cx) => {
        spendGold(cx, cost(cx, 100));
        groupShock(cx, 'scholars', 2);
        legit(cx, 1);
        return 'وُضعت المخطوطة في خزانة الكتب، يقرؤها طلاب العلم.';
      } },
      { id: 'decline', label: 'تأجيل الفكرة', desc: 'لا كلفة', ai: 0.6, run: (cx) => {
        groupShock(cx, 'scholars', -1);
        return 'طوى الخطاط أوراقه، وقال إن الأيام ستكتب نفسها على كل حال.';
      } },
    ],
  },
  {
    id: 'officerProposal',
    cat: 'military',
    tone: 'personal',
    cooldown: months(36),
    chance: (c) => (youngOfficer(c) ? 0.022 : 0),
    setup: (c) => {
      const ch = youngOfficer(c);
      return ch ? { char: ch.id } : null;
    },
    why: (c) => `تدريب جيوشنا في المتوسط ${pct(avgTraining(c))}؛ الضباط الموهوبون قادة الغد، وتجاوز كبار القادة يجرح كبرياءهم.`,
    title: () => 'ضابط شاب يعرض خطة',
    body: (c, d) => {
      const ch = charById(c.state, d.char)!;
      return `${charName(ch)}، ضابط في ${num(ageOf(ch, c.state.day))} من عمره، ${ch.pers.prudence < 0.4 ? 'شجاع ومتهوّر بعض الشيء' : 'شجاع وحذر'}، يعرض خطة لتدريب الفرسان على الاستطلاع والكرّ والفرّ. كبار القادة يرونه متعجّلًا، والجند معجبون به.`;
    },
    options: (c) => [
      { id: 'adopt', label: 'اعتماد خطته في الجيوش', desc: `نحو ${gold(cost(c, 250))}`, cost: cost(c, 250), ai: 0.9, run: (cx, d) => {
        spendGold(cx, cost(cx, 250));
        const ch = charById(cx.state, d.char);
        for (const a of armiesOf(cx.state, cx.f.id)) a.training = clamp(a.training + 0.04, 0, 1);
        if (ch) {
          ch.loyalty = clamp(ch.loyalty + 8, 0, 100);
          addMemory(ch, cx.state.day, 'heeded', 15, 0.2);
        }
        for (const o of courtiers(cx, (x) => x.role === 'commander' && ageOf(x, cx.state.day) > 45)) addMemory(o, cx.state.day, 'passedOver', -6, 0.3);
        groupShock(cx, 'soldiers', 2);
        if (ch && ch.pers.prudence < 0.35 && cx.rng.chance(0.3)) {
          for (const a of armiesOf(cx.state, cx.f.id)) a.morale = clamp(a.morale - 0.03, 0, 1);
          return 'طُبقت الخطة، وتحسن تدريب الجند، لكن حادثًا في التدريب أثار تذمرهم من تعجّل الضابط.';
        }
        return 'طُبقت الخطة في المعسكرات، وصار الفرسان أسرع حركة وأدق استطلاعًا.';
      } },
      { id: 'command', label: 'منحه قيادة فرقة ليُثبت نفسه', desc: 'لا كلفة؛ ثقة كبيرة في رجل شاب', ai: 0.7, run: (cx, d) => {
        const ch = charById(cx.state, d.char);
        if (!ch || !ch.alive) return 'لم يعد للأمر موضع.';
        ch.loyalty = clamp(ch.loyalty + 10, 0, 100);
        addMemory(ch, cx.state.day, 'trusted', 18, 0.2);
        const a = armiesOf(cx.state, cx.f.id).find((x) => x.commander < 0);
        if (a && ch.armyId === undefined && !ch.office) {
          a.commander = ch.id;
          ch.armyId = a.id;
          if (ch.role !== 'heir' && ch.role !== 'consort' && ch.role !== 'family') ch.role = 'commander';
          return `تسلّم ${ch.name} قيادة ${a.name}. الأيام ستقول إن كان الحماس يكفي.`;
        }
        ch.reputation = clamp(ch.reputation + 5, 0, 100);
        return `لا جيش بلا قائد الآن، فكُتب اسم ${ch.name} أولَ المرشحين لأي قيادة قادمة.`;
      } },
      { id: 'thank', label: 'شكره وصرفه', desc: 'لا كلفة؛ قد يشعر بالخيبة', ai: 0.5, run: (cx, d) => {
        const ch = charById(cx.state, d.char);
        if (ch) addMemory(ch, cx.state.day, 'dismissed', -10, 0.25);
        return 'انصرف الضابط بأدب، وطوى خطته في صدره.';
      } },
    ],
  },
  {
    id: 'merchantDispute',
    cat: 'economy',
    tone: 'personal',
    cooldown: months(30),
    chance: (c) => (c.f.merchantConfidence > 30 && own(c).some((p) => p.buildings.market > 0) && merchantHouses(c) ? 0.02 : 0),
    setup: (c) => {
      const h = merchantHouses(c);
      return h ? { a: h[0], b: h[1] } : null;
    },
    why: (c) => `ثقة التجار ${num(c.f.merchantConfidence)} من مئة؛ العدل في العقود يجذب التجارة، والمحاباة تطردها.`,
    title: () => 'خصومة بين بيتين',
    body: (c, d) => `تنازع ${famName(c, d.a)} و${famName(c, d.b)} على حق استيراد الحرير عبر ${c.state.provinces[c.f.capital].settlement.name}، وكل بيت يحمل عقدًا يقول إن الحق له. التجار ينتظرون حكم العرش ليعرفوا كم تساوي العقود في هذه المملكة.`,
    options: (c, d) => [
      { id: 'judge', label: 'إحالتها إلى قاضي القضاة', desc: 'العدل يتوقف على القاضي', ai: 1, run: (cx) => {
        const q = ministerFactorFor(cx, 'justice');
        if (q + cx.rng.float() * 0.8 > 0.3) {
          mconf(cx, 5);
          return 'حكم القاضي بعد أسابيع من البينات، فرضي الخاسر قبل الرابح بعدل الحكم.';
        }
        mconf(cx, -4);
        if (cx.f.corruption > 0.3 && cx.rng.chance(0.4)) corrupt(cx, 0.01);
        return 'طال النظر وتضاربت الشهادات، وخرج الحكم بما ظنه الناس ميلًا إلى الأقوى.';
      } },
      { id: 'split', label: 'قسمة الحق بينهما', desc: 'لا يرضي أحدًا تمامًا', ai: 0.8, run: (cx) => {
        mconf(cx, 1);
        groupShock(cx, 'merchants', -2);
        return 'قُسم الحق بين البيتين، وتصالحا على مضض.';
      } },
      { id: 'favor', label: `الحكم لـ${famName(c, d.a)}`, desc: `يدفعون للخزينة نحو ${gold(cost(c, 150))}؛ وتهتز الثقة`, ai: 0.4, run: (cx) => {
        gainGold(cx, cost(cx, 150), 'windfall');
        mconf(cx, -6);
        corrupt(cx, 0.01);
        groupShock(cx, 'merchants', -3);
        return 'صدر الحكم بما أراد البيت الأقرب إلى العرش، وفهم التجار الرسالة.';
      } },
    ],
  },
  {
    id: 'courtWedding',
    cat: 'court',
    tone: 'personal',
    cooldown: months(36),
    chance: (c) => (couple(c) ? 0.02 : 0),
    setup: (c) => {
      const p = couple(c);
      return p ? { a: p[0], b: p[1] } : null;
    },
    why: () => 'المصاهرات تربط بيوت الأعيان بالعرش، أو تفتح بينها خصومات قديمة.',
    title: () => 'عرس في البلاط',
    body: (c, d) => {
      const a = charById(c.state, d.a)!;
      const b = charById(c.state, d.b)!;
      return `${charName(a)} و${charName(b)} يطلبان مباركة العرش لزواجهما. البيتان ${famName(c, a.family)} و${famName(c, b.family)} يتطلعان إلى ما سيقدمه العاهل.`;
    },
    options: (c) => [
      { id: 'lavish', label: 'إقامة العرس في القصر', desc: `نحو ${gold(cost(c, 300))}`, cost: cost(c, 300), ai: 0.8, run: (cx, d) => {
        spendGold(cx, cost(cx, 300));
        const ok2 = marry(cx, d.a, d.b, 8, 15);
        if (!ok2) return 'لم يعد للأمر موضع.';
        groupShock(cx, 'nobles', 3);
        legit(cx, 1);
        return 'أُقيم العرس في القصر، وطال السمر حتى الفجر. البيتان يذكران كرم العاهل.';
      } },
      { id: 'bless', label: 'مباركة وهدية', desc: `نحو ${gold(cost(c, 40))}`, cost: cost(c, 40), ai: 1, run: (cx, d) => {
        spendGold(cx, cost(cx, 40));
        const ok2 = marry(cx, d.a, d.b, 3, 6);
        return ok2 ? 'تمّ الزواج بمباركة العرش.' : 'لم يعد للأمر موضع.';
      } },
      { id: 'forbid', label: 'رفض الزواج', desc: 'لا كلفة؛ جرح لبيتين', ai: 0.3, run: (cx, d) => {
        for (const id of [d.a, d.b]) {
          const ch = charById(cx.state, id);
          if (!ch) continue;
          addMemory(ch, cx.state.day, 'forbidden', -20, 0.15);
          ch.loyalty = clamp(ch.loyalty - 6, 0, 100);
        }
        return 'لم يتم الزواج بأمر العرش، وفي البيتين من لن ينسى.';
      } },
    ],
  },
  {
    id: 'ancientRuins',
    cat: 'society',
    tone: 'mystery',
    cooldown: months(72),
    chance: (c) => (own(c).some((p) => p.terrain === 'desert' || p.terrain === 'hills' || p.terrain === 'steppe') ? 0.01 : 0),
    setup: (c) => {
      const p = own(c).filter((x) => x.terrain === 'desert' || x.terrain === 'hills' || x.terrain === 'steppe').sort((a, b) => a.id - b.id)[0];
      return p ? { prov: p.id } : null;
    },
    why: () => 'الماضي قد يحمل ذهبًا أو علمًا، أو لا شيء؛ والقرار كلفة مؤكدة مقابل احتمال.',
    title: () => 'أطلال تحت الرمال',
    body: (c, d) => `كشفت ريح الشتاء في ${provName(c.state.provinces[d.prov])} عن أعمدة منقوشة لمدينة قديمة لا يذكر أحد اسمها. الرعاة يتحدثون عن كنوز، والعلماء عن نقوش لا تُقرأ.`,
    options: (c) => [
      { id: 'dig', label: 'إرسال العلماء والعمّال للتنقيب', desc: `نحو ${gold(cost(c, 300))}؛ والنتيجة مجهولة`, cost: cost(c, 300), ai: 0.8, run: (cx) => {
        spendGold(cx, cost(cx, 300));
        const r = cx.rng.float();
        if (r < 0.25) {
          const amt = cost(cx, Math.round(cx.rng.range(400, 1100)));
          gainGold(cx, amt, 'windfall');
          prestige(cx, 2);
          return `وجد المنقبون جرارًا من النقود القديمة والحلي، فدخل الخزينة ${gold(amt)}، وصار الموقع حديث الممالك.`;
        }
        if (r < 0.7) {
          groupShock(cx, 'scholars', 5);
          prestige(cx, 2);
          return 'لم يجدوا ذهبًا، لكنهم نسخوا نقوشًا تحكي عن ملوك حكموا هذه الأرض قبل ألف عام. العلماء لا يتحدثون عن غيرها.';
        }
        return 'حفروا أسابيع فلم يجدوا إلا حجارة وعظامًا. عاد العمّال بأجورهم، وعادت الرمال إلى مكانها.';
      } },
      { id: 'locals', label: 'ترك الأهالي يأخذون ما يجدون', desc: 'لا كلفة؛ يضيع ما قد يكون علمًا', ai: 0.6, run: (cx) => {
        groupShock(cx, 'farmers', 2);
        groupShock(cx, 'scholars', -3);
        return 'تفرّق الرعاة بين الأعمدة يبحثون عن الكنوز، وبيعت بعض النقوش في الأسواق حجارةً للبناء.';
      } },
      { id: 'seal', label: 'إغلاق الموقع وحراسته', desc: `نحو ${gold(cost(c, 40))}؛ للنظر فيه لاحقًا`, cost: cost(c, 40), ai: 0.7, run: (cx) => {
        spendGold(cx, cost(cx, 40));
        return 'أُقيم حرس على الأطلال حتى يأمر العرش فيها بأمر.';
      } },
    ],
  },

];

export const TEMPLATE_BY_ID = new Map(TEMPLATES.map((t) => [t.id, t]));

// ------------------------------------------------------------ scheduled consequences

export function runScheduled(state: GameState, rng: Rng) {
  const due = state.scheduled.filter((s) => s.day <= state.day);
  state.scheduled = state.scheduled.filter((s) => s.day > state.day);
  for (const s of due) {
    const f = state.factions[s.faction];
    if (!f || !f.alive) continue;
    const c: Ctx = { state, f, rng };
    switch (s.kind) {
      case 'endRationing':
        f.policies.rationing = false;
        break;
      case 'mineYield': {
        if (s.data.rich) {
          const amt = Math.round(s.data.invested * rng.range(2.2, 4));
          gainGold(c, amt, 'windfall');
          addEvent(state, 'mine.rich', [f.id], [f.id], { amount: amt, prov: s.data.prov });
        } else addEvent(state, 'mine.poor', [f.id], [f.id], { prov: s.data.prov });
        break;
      }
      case 'caravanReturn': {
        const luck = s.data.luck as number;
        if (luck < 0.3) addEvent(state, 'caravan.lost', [f.id], [f.id], { paid: s.data.paid });
        else {
          const ret = Math.round(s.data.paid * (luck < 0.7 ? 1.3 : 2.4));
          credit(f, 'windfall', ret);
          addEvent(state, 'caravan.returned', [f.id], [f.id], { paid: s.data.paid, ret });
        }
        break;
      }
      case 'mineRoyalty':
        gainGold(c, s.data.amount, 'windfall');
        break;
      case 'soldiersPromise':
        if (!warsOf(state, f.id).length) {
          groupShock(c, 'soldiers', -12);
          addEvent(state, 'promise.broken', [f.id], [f.id], { group: 'soldiers' });
        }
        break;
      case 'pretenderReturns': {
        const ch = charById(state, s.data.char);
        if (ch && ch.alive) {
          ch.exiled = false;
          if (rng.chance(0.4)) {
            ch.loyalty = Math.min(ch.loyalty, 20);
            state.plots.push({ id: nextId(state), kind: 'coup', faction: f.id, leader: ch.id, members: [], target: f.ruler, backer: rng.chance(0.5) ? neighborsOfFaction(state, f.id)[0] ?? -1 : -1, progress: 30, start: state.day, discovered: [], warnings: 0 });
          }
          addEvent(state, 'pretender.returned', [f.id], [f.id], { char: ch.id });
        }
        break;
      }
      case 'furtherDemand': {
        const o = state.factions[s.data.from];
        if (!o?.alive) break;
        const weak = militaryPower(state, o.id) > militaryPower(state, f.id) * 1.5;
        if (weak && o.ai.aggression > 0.4) {
          const border = state.provinces.filter((p) => p.owner === f.id && p.neighbors.some((n) => state.provinces[n].owner === o.id) && p.id !== f.capital);
          if (border.length) {
            const p = rng.pick(border);
            if (!o.relations[f.id].claimProvinces.includes(p.id)) o.relations[f.id].claimProvinces.push(p.id);
            if (!p.cores.includes(o.id)) p.cores.push(o.id);
            o.relations[f.id].truceUntil = 0;
            addEvent(state, 'claim.new', [o.id, f.id], 'public', { from: o.id, prov: p.id }, { important: true });
          }
        }
        break;
      }
      case 'checkPromise': {
        const ch = charById(state, s.data.char);
        if (!ch || !ch.alive) break;
        let kept = true;
        if (s.data.promise === 'lowerTax') kept = f.taxes.land < s.data.landTax - 0.005;
        if (s.data.promise === 'office') kept = !!ch.office;
        if (s.data.promise === 'councilSeat') kept = !!ch.office || hasModifier(f, 'nobleCouncil', state.day);
        if (s.data.promise === 'land') kept = ch.wealth > 600 || ch.role === 'noble';
        if (!kept) {
          addMemory(ch, state.day, 'brokenPromise', -30, 0.15);
          addEvent(state, 'promise.broken', [f.id], [f.id], { char: ch.id, promise: s.data.promise });
        } else addMemory(ch, state.day, 'keptPromise', 12, 0.2);
        break;
      }
      case 'demandWar': {
        const o = state.factions[s.data.from];
        if (!o?.alive || isAtWar(state, o.id, f.id)) break;
        if (s.data.maybe && perceivedPower(state, o.id, f.id) * 1.2 > militaryPower(state, o.id)) break;
        const res = declareWar(state, rng, o.id, f.id, 'conquest', s.data.prov >= 0 ? [s.data.prov] : []);
        void res;
        break;
      }
    }
  }
}

// ------------------------------------------------------------ generation & resolution

// ------------------------------------------------------------ the adventure director (3.0)
//
// For the two crowns only (other realms are unchanged), the director paces what
// reaches the throne. It never invents an event: every candidate still has to
// pass its template's own conditions, setup, cooldown and probability. It only
// scales those probabilities from the realm's real recent history:
// - a crown already under strain gets fewer *optional* new troubles (disasters
//   driven by reality — famine, plague, drought, urgent matters — are never held back);
// - after a calm stretch, opportunities, personal and cultural moments are likelier;
// - the same kind of matter rarely comes twice in a row;
// - a problem the crown dealt with recently comes back only if things got clearly worse.

let DIRECTOR = true;
/** Tests and comparisons: turn the director off to see the raw generator. */
export function setDirector(on: boolean) {
  DIRECTOR = on;
}
export function directorOn() {
  return DIRECTOR;
}

export function toneOf(t: Template | undefined): NonNullable<Template['tone']> {
  return t?.tone ?? 'crisis';
}

export interface Pacing {
  tension: number; // 0..100, from real conditions
  calmMonths: number; // months since the last crisis reached the throne (0 at war)
  negMul: number; // multiplier on optional new troubles
  posMul: number; // multiplier on opportunities and personal moments
}

const GRAVE_EVENTS = new Set(['battle', 'war.declared', 'capital.fallen', 'siege.start', 'occupation', 'coup.success', 'coup.failed', 'plot.discovered', 'revolt', 'revolt.start', 'assassination', 'bankruptcy', 'default']);

export function pacing(state: GameState, f: Faction): Pacing {
  let tension = 0;
  const pending = state.decisions.filter((d) => d.faction === f.id && !d.resolved);
  tension += pending.length * 10 + pending.filter((d) => d.urgent).length * 12;
  const atWar = warsOf(state, f.id).length > 0;
  if (atWar) tension += 25;
  let famine = false;
  let plague = false;
  let rebels = false;
  for (const p of state.provinces) {
    if (p.owner !== f.id) continue;
    if (p.famine >= 1) famine = true;
    if (p.disease > 0.02) plague = true;
    if (p.rebels) rebels = true;
  }
  if (famine) tension += 15;
  if (plague) tension += 10;
  if (rebels) tension += 15;
  if (f.stability < 35) tension += 10;
  // crises that reached the throne in the last three months, and grave news
  let lastCrisis = -1e9;
  for (const d of state.decisions) {
    if (d.faction !== f.id) continue;
    if (toneOf(TEMPLATE_BY_ID.get(d.template)) !== 'crisis' && d.template !== 'callToArms') continue;
    if (d.created > lastCrisis) lastCrisis = d.created;
    if (state.day - d.created <= 90) tension += 6;
  }
  for (let i = state.events.length - 1; i >= 0; i--) {
    const e = state.events[i];
    if (state.day - e.day > 90) break;
    if (GRAVE_EVENTS.has(e.type) && e.factions.includes(f.id)) tension += 5;
  }
  tension = clamp(tension, 0, 100);
  const calmMonths = atWar ? 0 : Math.max(0, Math.floor((state.day - lastCrisis) / 30));
  const negMul = tension >= 55 ? 0.3 : tension >= 35 ? 0.55 : tension >= 18 ? 0.8 : 1;
  const posMul = tension >= 35 ? 0.6 : calmMonths >= 2 ? 1 + 0.35 * Math.min(calmMonths, 6) : calmMonths >= 1 ? 1.25 : 1;
  return { tension, calmMonths, negMul, posMul };
}

const CATS = ['nature', 'economy', 'politics', 'court', 'military', 'society', 'diplomacy'] as const;
function lastCategory(f: Faction): string | null {
  let best: string | null = null;
  let day = -1e9;
  for (const k of CATS) {
    const d = f.lastAction['evcat_' + k];
    if (d !== undefined && d > day) {
      day = d;
      best = k;
    }
  }
  return best;
}

function humanSeatOf(state: GameState, fid: number) {
  const seat = seatOfFaction(state, fid);
  return seat && !state.players[seat].ai ? seat : null;
}

/** The director's adjusted monthly probability for one template (humans only). */
function directed(c: Ctx, t: Template, base: number, P: Pacing): number {
  const { state, f } = c;
  let p = base;
  const tone = toneOf(t);
  const reality = t.urgent || t.cat === 'nature';
  if (tone === 'crisis' && !reality) p *= P.negMul;
  else if (tone === 'mystery') p *= (1 + P.negMul) / 2;
  else if (tone === 'opportunity' || tone === 'personal') p *= P.posMul;
  // the same kind of matter rarely comes twice running: the kind of the last matter
  // that reached the throne is held back for a season (reality-driven matters excepted)
  if (!reality) {
    const sinceCat = state.day - (f.lastAction['evcat_' + t.cat] ?? -1e9);
    if (sinceCat < 45) p *= 0.25;
    else if (sinceCat < 150 && lastCategory(f) === t.cat) p *= 0.4;
  }
  // a matter the crown dealt with recently returns only if things clearly got worse
  const solved = f.lastAction['solved_' + t.id];
  if (solved !== undefined && state.day - solved < 360) {
    const then = f.lastAction['solvedP_' + t.id] ?? 0;
    let now = 0;
    try {
      now = t.chance(c);
    } catch {
      now = 0;
    }
    if (now < Math.max(0.05, then * 1.8)) p *= 0.3;
  }
  return p;
}

export function eventsStep(state: GameState, rng: Rng, dt: number) {
  const rate = DIFFICULTY[state.settings.difficulty].eventRate;
  for (const f of state.factions) {
    if (!f.alive || f.status === 'exile' || f.status === 'fallen') continue;
    if (!state.provinces.some((p) => p.owner === f.id)) continue;
    const c: Ctx = { state, f, rng };
    // at most one new decision per realm per month (players can have a few pending)
    const pending = state.decisions.filter((d) => d.faction === f.id && !d.resolved).length;
    if (pending >= 3) continue;
    const human = DIRECTOR && !!humanSeatOf(state, f.id);
    const P = human ? pacing(state, f) : null;
    const order = rng.shuffle([...TEMPLATES]);
    for (const t of order) {
      if (!cd(c, t.id, t.cooldown)) continue;
      if (state.decisions.some((d) => d.faction === f.id && d.template === t.id && !d.resolved)) continue;
      let p = t.chance(c) * dt * (t.cat === 'nature' ? 1 : rate);
      if (P && p > 0) p = directed(c, t, p, P);
      if (p <= 0 || !rng.chance(Math.min(0.95, p))) continue;
      const data = t.setup ? t.setup(c) : {};
      if (data === null) continue;
      f.lastAction['ev_' + t.id] = state.day;
      if (P) {
        f.lastAction['evcat_' + t.cat] = state.day;
        f.lastAction['evtone_' + toneOf(t)] = state.day;
      }
      createDecision(state, c, t, data);
      break;
    }
  }
}

/** The kind of moment a decision is, for the interface (cat: economy, court…; tone: crisis, opportunity…). */
export function templateMeta(id: string): { cat: string; tone: string } | null {
  if (id === 'callToArms') return { cat: 'diplomacy', tone: 'crisis' };
  const t = TEMPLATE_BY_ID.get(id);
  return t ? { cat: t.cat, tone: toneOf(t) } : null;
}

const CAT_WHY: Record<string, (c: Ctx) => string> = {
  nature: () => 'الطبيعة لا تنتظر أحدًا: ما يُعدّ له اليوم يخفف الخسارة غدًا.',
  economy: (c) => `الخزينة ${gold(c.f.treasury)}، وثقة التجار ${num(c.f.merchantConfidence)} من مئة؛ القرار يمس المال والأسواق.`,
  politics: (c) => `الاستقرار ${num(c.f.stability)} والشرعية ${num(c.f.legitimacy)}؛ ميزان القوى داخل المملكة على المحك.`,
  court: (c) => `ولاء رجال البلاط يصنع الاستقرار أو يهدمه؛ الشرعية الآن ${num(c.f.legitimacy)}.`,
  military: (c) => `ولاء الجند ${num(c.f.groups.soldiers.loyalty)} من مئة؛ الجيش درع المملكة وقد يكون خطرًا عليها.`,
  society: (c) => `الاستقرار ${num(c.f.stability)}؛ رضا الناس يحدد هدوء الأقاليم.`,
  diplomacy: (c) => `هيبتنا ${num(c.f.prestige)} من مئة؛ ما نفعله يقرأه الجيران جميعًا.`,
};

/** "Why it matters", from the template when it says so, otherwise from its field and the realm's real figures. */
export function decisionWhy(state: GameState, decision: Pick<Decision, 'id' | 'template' | 'faction'>): string | null {
  const real = state.decisions.find((x) => x.id === decision.id) ?? (decision as Decision);
  const f = state.factions[real.faction];
  if (!f) return null;
  const c: Ctx = { state, f, rng: new Rng([1, 2, 3, 4]) };
  if (real.template === 'callToArms') return 'حليف يستنجد بنا بموجب العهد؛ النصرة تكلّف جندًا ومالًا، والخذلان يكلّف الثقة.';
  const t = TEMPLATE_BY_ID.get(real.template);
  if (!t) return null;
  try {
    if (t.why) return t.why(c, real.data ?? {});
    return CAT_WHY[t.cat]?.(c) ?? null;
  } catch {
    return CAT_WHY[t.cat]?.(c) ?? null;
  }
}

export function createDecision(state: GameState, c: Ctx, t: Template, data: any): Decision {
  const opts = t.options(c, data);
  const d: Decision = {
    id: nextId(state),
    faction: c.f.id,
    template: t.id,
    title: t.title(c, data),
    body: t.body(c, data),
    options: opts.map((o): DecisionOption => ({ id: o.id, label: o.label, desc: o.desc, cost: o.cost, aiWeight: o.ai })),
    created: state.day,
    expires: state.day + (t.days ?? (t.urgent ? 30 : 60)),
    data,
    urgent: t.urgent,
  };
  state.decisions.push(d);
  const seat = seatOfFaction(state, c.f.id);
  const human = seat && !state.players[seat].ai;
  if (!human) {
    const choice = aiChoose(c, d, opts);
    resolveDecision(state, c.rng, d, choice);
  } else {
    addEvent(state, 'decision.new', [c.f.id], [c.f.id], { decision: d.id, title: d.title, urgent: !!t.urgent });
  }
  return d;
}

export function aiChoose(c: Ctx, d: Decision, opts: Opt[]): string {
  const f = c.f;
  return (
    c.rng.weighted(opts, (o) => {
      let w = o.ai;
      if (o.cost && o.cost > f.treasury) w *= 0.15;
      if (o.id === 'reject' || o.id === 'retaliate' || o.id === 'demand') w *= 0.6 + f.ai.aggression;
      if (o.id === 'surrender' || o.id === 'apologize') w *= 1.4 - f.ai.aggression;
      if (o.id === 'mediation' || o.id === 'economic') w *= 0.6 + f.ai.diplomacy;
      return w;
    })?.id ?? opts[opts.length - 1].id
  );
}

export function resolveDecision(state: GameState, rng: Rng, d: Decision, optionId: string, custom?: string, note?: string): string {
  if (d.resolved) return '';
  invalidateOwnCache();
  const t = TEMPLATE_BY_ID.get(d.template);
  const f = state.factions[d.faction];
  if (!t || !f) {
    d.resolved = { option: optionId, day: state.day, custom };
    return '';
  }
  const c: Ctx = { state, f, rng };
  const opts = t.options(c, d.data);
  const opt = opts.find((o) => o.id === optionId) ?? opts[opts.length - 1];
  // the director remembers matters a crown actually dealt with (not let lapse)
  if (note !== 'expired' && opts.length > 1 && opt.id !== opts[opts.length - 1].id && humanSeatOf(state, f.id)) {
    let p = 0;
    try {
      p = t.chance(c);
    } catch {
      p = 0;
    }
    f.lastAction['solved_' + t.id] = state.day;
    f.lastAction['solvedP_' + t.id] = Math.round(p * 1000) / 1000;
  }
  const outcome = opt.run(c, d.data);
  d.resolved = { option: opt.id, day: state.day, custom };
  addEvent(state, 'decision.result', [f.id], seatOfFaction(state, f.id) ? [f.id] : [f.id], { decision: d.id, title: d.title, option: opt.label, outcome, custom: custom ?? null, note: note ?? null, template: t.id });
  return outcome;
}

/** Decisions the player let lapse: the last option (usually inaction) applies. */
export function expireDecisions(state: GameState, rng: Rng) {
  for (const d of state.decisions) {
    if (d.resolved || d.expires > state.day) continue;
    if (d.template === 'callToArms') {
      d.resolved = { option: 'refuse', day: state.day };
      continue;
    }
    const t = TEMPLATE_BY_ID.get(d.template);
    if (!t) {
      d.resolved = { option: 'expired', day: state.day };
      continue;
    }
    const f = state.factions[d.faction];
    const opts = t.options({ state, f, rng }, d.data);
    resolveDecision(state, rng, d, opts[opts.length - 1].id, undefined, 'expired');
  }
  // archive: drop old resolved decisions
  if (state.decisions.length > 400) state.decisions = state.decisions.filter((d) => !d.resolved || state.day - d.resolved.day < 720);
}

export { GROUP_AR, ageOf, enemiesOf, hasModifier };
