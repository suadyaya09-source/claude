// The crisis generator. Templates fire with probabilities that depend on the
// actual state of a realm (drought, debt, unrest, angry nobles, an ambitious
// empire...). Each offers options with real trade-offs, uncertain outcomes and
// delayed consequences. NPC realms face the very same templates.

import { DAYS_PER_YEAR, DIFFICULTY, GROUP_AR } from './constants';
import { credit, pay } from './ledger';
import type { Rng } from './rng';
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
function zoneDry(c: Ctx): Province | undefined {
  const dry = own(c).filter((p) => c.state.climate[p.climate].rain < -0.85);
  return dry.sort((a, b) => popTotal(b) - popTotal(a))[0];
}

// ------------------------------------------------------------ templates

export const TEMPLATES: Template[] = [
  // ======================= NATURE =======================
  {
    id: 'drought',
    cat: 'nature',
    cooldown: months(10),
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
    cooldown: months(18),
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
    cooldown: months(12),
    chance: (c) => (c.f.unemployment > 0.18 ? 0.15 : 0),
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

export function eventsStep(state: GameState, rng: Rng, dt: number) {
  const rate = DIFFICULTY[state.settings.difficulty].eventRate;
  for (const f of state.factions) {
    if (!f.alive || f.status === 'exile' || f.status === 'fallen') continue;
    if (!state.provinces.some((p) => p.owner === f.id)) continue;
    const c: Ctx = { state, f, rng };
    // at most one new decision per realm per month (players can have a few pending)
    const pending = state.decisions.filter((d) => d.faction === f.id && !d.resolved).length;
    if (pending >= 3) continue;
    const order = rng.shuffle([...TEMPLATES]);
    for (const t of order) {
      if (!cd(c, t.id, t.cooldown)) continue;
      if (state.decisions.some((d) => d.faction === f.id && d.template === t.id && !d.resolved)) continue;
      const p = t.chance(c) * dt * (t.cat === 'nature' ? 1 : rate);
      if (p <= 0 || !rng.chance(Math.min(0.95, p))) continue;
      const data = t.setup ? t.setup(c) : {};
      if (data === null) continue;
      f.lastAction['ev_' + t.id] = state.day;
      createDecision(state, c, t, data);
      break;
    }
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
