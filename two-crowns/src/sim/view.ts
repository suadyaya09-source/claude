// Fog of war. Builds what one crown is allowed to know. Never includes
// hidden motivations, plots not yet discovered, AI plans, RNG state, other
// realms' exact figures, or the other player's private papers.

import { briefing, decisionBrief, type Briefing, type DecisionBrief } from './briefing';
import { activitiesView } from './activities';
import { mysteriesView } from './mystery';
import { ambitionsView } from './ambitions';
import { legacyView } from './legacy';
import { standingOf } from './standing';
import { warReports } from './delegation';
import { BUILDING_INFO, DAYS_PER_YEAR, DIFFICULTY, GOVERNMENTS, KIND_AR, KIND_TITLE, MONTH_NAMES, TERRAIN } from './constants';
import { hashNormal } from './rng';
import type { StandingPolicies, Action, Building, Character, Decision, Faction, GameState, Group, Klass, Letter, Seat, Units } from './types';
import { BUILDINGS, GROUPS, KLASSES, PORTFOLIOS, UNIT_TYPES } from './types';
import {
  ageOf, alliesOf, armySize, charById, clamp, dateStr, debtOf, enemiesOf, factionArmy, factionPop, hasTreaty, isAtWar,
  monthOf, neighborsOfFaction, otherSeat, popTotal, rulerTitle, seasonOf, warsOf, yearOf, SEASON_AR,
} from './util';
import { creditworthiness, foodPrice, expectedAnnualYield, loanOffer } from './economy';
import { groupTargets } from './society';
import { councilAdvice, type Advice } from './council';
import { candidatesFor } from './characters';
import { narrate, type Narrated } from './narrative';
import { SECRET_AR, applyAction } from './actions';
import { Rng } from './rng';
import { turnDays } from './turn';
import { PROJECT_INFO } from './bilateral';
import { BASE_GRAIN_PRICE } from './constants';
import { customsView } from './custom';

export interface CharView {
  id: number;
  name: string;
  full: string;
  gender: 'm' | 'f';
  age: number;
  role: string;
  office?: string;
  faction: number;
  family: string;
  stats: Character['stats'];
  traits: string[];
  reputation: number;
  wealthEst: string;
  health: string;
  loyaltyEst: string; // as assessed by our spymaster
  loyaltyNum?: number; // only for our own court, noisy
  alive: boolean;
  imprisoned: boolean;
  exiled: boolean;
  secret?: string; // only when exposed to the viewer
  beliefs?: { hawk: string; reform: string; central: string };
  portrait: number;
  armyId?: number;
  spouse?: string;
  died?: string;
  /** public milestones of this life (appointments, graduation, victories, disgrace) */
  bio?: { date: string; text: string }[];
  /** the royal creation that produced this person, if any */
  origin?: string;
}

export interface ProvView {
  id: number;
  name: string;
  town: string;
  kind: string;
  terrain: string;
  x: number;
  y: number;
  owner: number;
  controller: number;
  river: boolean;
  coastal: boolean;
  cores: number[];
  claimedByMe: boolean;
  walls: number;
  port: number;
  siege?: { by: number; progress: number };
  rebels?: { cause: string; strength: number };
  vis: 'own' | 'ally' | 'near' | 'far';
  age: number; // days since our information was current
  popEst: number;
  unrestEst: number | null;
  foodMonths: number | null;
  famine: boolean;
  disease: boolean;
  prosperity: number | null;
  trade: number | null;
  stability: number | null;
  devastation: number;
  // own provinces only
  pop?: Record<Klass, number>;
  loyalty?: number;
  buildings?: Record<Building, number>;
  construction?: { building: Building; daysLeft: number };
  literacy?: number;
  health?: number;
  hunger?: number;
  refugees?: number;
  yieldYear?: number;
  rain: number;
  hist: { day: number; owner: number }[];
}

export interface ArmyView {
  delegated?: boolean;
  id: number;
  faction: number;
  name: string;
  location: number;
  mine: boolean;
  controllable: boolean;
  size: number;
  sizeEst: boolean;
  reliability: number;
  units?: Units;
  wounded?: number;
  training?: number;
  experience?: number;
  morale?: number;
  equipment?: number;
  supply?: number;
  fatigue?: number;
  loyalty?: number;
  readiness?: number;
  mobilized?: boolean;
  commander?: number;
  commanderName?: string;
  path?: number[];
  stance?: string;
  joint?: boolean;
  arrears?: number;
  wage?: number;
}

export interface FactionView {
  id: number;
  name: string;
  short: string;
  kind: string;
  kindAr: string;
  color: string;
  emblem: Faction['emblem'];
  seat?: Seat;
  alive: boolean;
  status: string;
  ruler: string;
  rulerAge: number;
  rulerId: number;
  heir: string | null;
  capital: number;
  government: string;
  provinces: number;
  intel: number;
  opinionOfThem: number;
  theirOpinion: string; // as reported by our diplomats
  trust: string;
  atWar: boolean;
  truceUntil: string | null;
  embargo: boolean;
  treaties: { id: number; type: string; secret: boolean; until: string | null }[];
  armyEst: number;
  armyErr: number;
  treasuryEst: string;
  stabilityEst: string;
  popEst: number;
  aggressiveExpansion: string;
  neighbor: boolean;
  claimsOnUs: number[];
  ourClaims: number[];
  overlord: number;
  culture: number;
  faith: number;
}

export interface PlayerView {
  meta: {
    id: string;
    turn: number;
    day: number;
    date: string;
    year: number;
    month: string;
    season: string;
    difficulty: string;
    difficultyAr: string;
    settings: GameState['settings'];
    over: boolean;
    endReason?: string;
    turnDays: number;
    geoVersion: string;
    rewindsLeft: number;
    worldPrice: number;
  };
  me: { seat: Seat; title: string; faction: number; defeated: boolean; defeatReason?: string; ready: boolean; pace: string; autoAdvance: boolean; orders: { oid: string; action: Action; preview: string; ok: boolean }[] };
  partner: { seat: Seat; title: string; faction: number; defeated: boolean; ready: boolean; ai: boolean; pace: string; autoAdvance: boolean };
  realm: any;
  provinces: ProvView[];
  armies: ArmyView[];
  factions: FactionView[];
  court: CharView[];
  foreignRulers: CharView[];
  council: { portfolio: string; minister: number; candidates: number[] }[];
  advice: Advice[];
  decisions: Decision[];
  decisionsDone: { id: number; title: string; option: string; day: string }[];
  inbox: any[];
  proposals: any[];
  intel: { id: number; day: number; date: string; about: number; kind: string; text: string; reliability: number; age: number; sharedBy?: Seat }[];
  wars: any[];
  plots: any[];
  bilateral: any;
  chronicle: Narrated[];
  news: Narrated[];
  customs: ReturnType<typeof customsView>;
  // 3.0
  briefing: Briefing;
  decisionBriefs: Record<number, DecisionBrief>;
  activities: ReturnType<typeof activitiesView>;
  mysteries: ReturnType<typeof mysteriesView>;
  ambitions: ReturnType<typeof ambitionsView>;
  legacy: ReturnType<typeof legacyView>;
  standing: StandingPolicies;
  warReports: ReturnType<typeof warReports>;
  tradeRoutes: { id: number; name: string; path: number[]; disrupted: boolean }[];
  climate: { zone: number; rain: number; drought: number }[];
  end?: any;
}

function cat(v: number, labels: [number, string][]): string {
  for (const [t, l] of labels) if (v <= t) return l;
  return labels[labels.length - 1][1];
}
const LOYALTY_CAT: [number, string][] = [
  [20, 'ساخط'],
  [40, 'متذمّر'],
  [60, 'متردد'],
  [80, 'موالٍ'],
  [101, 'مخلص'],
];
const HEALTH_CAT: [number, string][] = [
  [0.25, 'مريض جدًا'],
  [0.5, 'عليل'],
  [0.75, 'بصحة متوسطة'],
  [1.01, 'معافى'],
];

function beliefWord(v: number, neg: string, mid: string, pos: string) {
  return v < -0.3 ? neg : v > 0.3 ? pos : mid;
}

export function charView(state: GameState, c: Character, viewer: Faction, own: boolean): CharView {
  const spy = charById(state, viewer.council.intelligence);
  const spyQ = spy && spy.alive ? spy.stats.itg : 4;
  const noise = hashNormal(state.seed, 'loy', c.id, viewer.id, Math.floor(state.day / 90)) * (28 - spyQ);
  const assessed = clamp(c.loyalty + noise, 0, 100);
  const fam = state.families[c.family];
  const sp = c.spouse >= 0 ? state.characters[c.spouse] : undefined;
  const isRuler = state.factions.some((f) => f.ruler === c.id);
  return {
    id: c.id,
    name: c.name,
    full: `${c.name} ${c.gender === 'm' ? 'بن' : 'بنت'} ${c.father} ${c.nisba}`,
    gender: c.gender,
    age: ageOf(c, c.alive ? state.day : c.died ?? state.day),
    role: c.role,
    office: c.office,
    faction: c.faction,
    family: fam?.name ?? '',
    stats: own || isRuler ? c.stats : { int: 0, mar: 0, dip: 0, ste: 0, itg: 0 },
    traits: c.traits,
    reputation: Math.round(c.reputation),
    wealthEst: c.wealth > 5000 ? 'ثري جدًا' : c.wealth > 1500 ? 'ميسور' : c.wealth > 300 ? 'متوسط الحال' : 'قليل المال',
    health: cat(c.health, HEALTH_CAT),
    loyaltyEst: c.id === viewer.ruler ? '—' : own ? cat(assessed, LOYALTY_CAT) : '؟',
    loyaltyNum: own && c.id !== viewer.ruler ? Math.round(assessed / 5) * 5 : undefined,
    alive: c.alive,
    imprisoned: c.imprisonedBy >= 0,
    exiled: c.exiled,
    secret: c.exposedTo.includes(viewer.id) && c.secret !== 'none' ? SECRET_AR[c.secret] : undefined,
    beliefs: own ? { hawk: beliefWord(c.beliefs.hawk, 'يميل إلى السلم', 'معتدل', 'يميل إلى الحرب'), reform: beliefWord(c.beliefs.reform, 'محافظ', 'وسطي', 'إصلاحي'), central: beliefWord(c.beliefs.central, 'يفضّل سلطة الأقاليم', 'وسطي', 'مركزي') } : undefined,
    portrait: c.portrait,
    armyId: own ? c.armyId : undefined,
    spouse: sp ? sp.name : undefined,
    died: c.alive ? undefined : dateStr(state, c.died ?? state.day),
    bio: (c.bio ?? []).slice(-12).map((b) => ({ date: dateStr(state, b.day), text: b.text })),
    origin: c.origin ? state.customs?.find((x) => x.id === c.origin!.custom)?.spec.name : undefined,
  };
}

export function buildView(state: GameState, seat: Seat, opts: { chronicleLimit?: number } = {}): PlayerView {
  const slot = state.players[seat];
  const pslot = state.players[otherSeat(seat)];
  const me = state.factions[slot.faction];
  const fid = me.id;
  const partnerF = state.factions[pslot.faction];
  const fog = DIFFICULTY[state.settings.difficulty].fog;
  const month = Math.floor(state.day / 30);
  const allies = new Set(alliesOf(state, fid));
  const union = hasTreaty(state, fid, partnerF.id, 'union') || hasTreaty(state, fid, partnerF.id, 'federation');
  const nearSet = new Set<number>();
  for (const p of state.provinces) {
    if (p.owner === fid || p.controller === fid) {
      nearSet.add(p.id);
      for (const n of p.neighbors) nearSet.add(n);
    }
  }
  for (const a of state.armies) if (a.faction === fid) {
    nearSet.add(a.location);
    for (const n of state.provinces[a.location].neighbors) nearSet.add(n);
  }
  const intelOf = (o: number) => (o === fid ? 1 : o < 0 ? 0.2 : me.intel[o] ?? 0.1);

  // ---------- provinces
  const provinces: ProvView[] = [];
  for (const p of state.provinces) {
    if (p.terrain === 'sea') continue;
    const own = p.owner === fid;
    const allyProv = p.owner >= 0 && (allies.has(p.owner) || (union && p.owner === partnerF.id));
    const vis: ProvView['vis'] = own ? 'own' : allyProv ? 'ally' : nearSet.has(p.id) ? 'near' : 'far';
    const intel = own ? 1 : allyProv ? Math.max(0.7, intelOf(p.owner)) : vis === 'near' ? Math.max(0.45, intelOf(p.owner)) : intelOf(p.owner);
    const err = own ? 0 : hashNormal(state.seed, 'pv', p.id, fid, Math.floor(month / 3)) * (1 - intel) * 0.4 * fog;
    const age = own ? 0 : Math.round((1 - intel) * 180);
    const pop = popTotal(p);
    const pv: ProvView = {
      id: p.id,
      name: p.name,
      town: p.settlement.name,
      kind: p.settlement.kind,
      terrain: p.terrain,
      x: p.x,
      y: p.y,
      owner: p.owner,
      controller: p.controller,
      river: p.river,
      coastal: p.coastal,
      cores: p.cores,
      claimedByMe: p.cores.includes(fid) && p.owner !== fid,
      walls: p.buildings.walls,
      port: p.buildings.port,
      siege: p.siege ? { by: p.siege.by, progress: own || p.siege.by === fid ? Math.round(p.siege.progress) : Math.round(p.siege.progress / 25) * 25 } : undefined,
      rebels: p.rebels && (own || vis !== 'far') ? { cause: p.rebels.cause, strength: own ? p.rebels.strength : Math.round((p.rebels.strength * (1 + err)) / 100) * 100 } : undefined,
      vis,
      age,
      popEst: Math.round((pop * (1 + err)) / 1000) * 1000,
      unrestEst: intel > 0.4 ? Math.round(clamp(p.unrest + err * 40, 0, 100)) : null,
      foodMonths: intel > 0.5 ? Math.round((p.food / Math.max(1, pop)) * 10) / 10 : null,
      famine: p.famine >= 1 && (own || intel > 0.3 || vis !== 'far'),
      disease: p.disease > 0.01 && (own || intel > 0.3 || vis !== 'far'),
      prosperity: intel > 0.35 ? Math.round(clamp(p.prosperity + err * 0.3, 0, 1) * 100) : null,
      trade: intel > 0.45 ? Math.round(p.trade * (1 + err)) : null,
      stability: own ? Math.round(me.stability) : null,
      devastation: Math.round(p.devastation * 100),
      rain: Math.round(state.climate[p.climate].rain * 100) / 100,
      hist: p.ownerHistory,
    };
    if (own) {
      pv.pop = { ...p.pop };
      pv.loyalty = Math.round(p.loyalty);
      pv.buildings = { ...p.buildings };
      pv.construction = p.construction ? { building: p.construction.building, daysLeft: Math.round(p.construction.daysLeft) } : undefined;
      pv.literacy = Math.round(p.literacy * 1000) / 10;
      pv.health = Math.round(p.health * 100);
      pv.hunger = Math.round(p.hungerShare * 100);
      pv.refugees = p.refugees;
      pv.yieldYear = Math.round(expectedAnnualYield(state, p, me));
      pv.unrestEst = Math.round(p.unrest);
    }
    provinces.push(pv);
  }

  // ---------- armies
  const armies: ArmyView[] = [];
  for (const a of state.armies) {
    const n = armySize(a);
    if (n === 0 && a.wounded === 0) continue;
    const mine = a.faction === fid;
    const jointCtl = a.joint && hasTreaty(state, fid, a.faction, 'jointCommand');
    if (mine || jointCtl) {
      const cmd = charById(state, a.commander);
      let wage = 0;
      for (const u of UNIT_TYPES) wage += a.units[u] * (u === 'infantry' ? 0.16 : u === 'archers' ? 0.21 : u === 'cavalry' ? 0.5 : u === 'guards' ? 0.95 : u === 'siege' ? 0.6 : 0.35);
      armies.push({
        id: a.id, faction: a.faction, name: a.name, location: a.location, mine, controllable: true, size: n, sizeEst: false, reliability: 1,
        units: { ...a.units }, wounded: a.wounded, training: r2(a.training), experience: r2(a.experience), morale: r2(a.morale), equipment: r2(a.equipment), supply: r2(a.supply),
        fatigue: r2(a.fatigue), loyalty: r2(a.loyalty), readiness: r2(a.readiness), mobilized: a.mobilized, commander: a.commander, commanderName: cmd?.name, path: a.path, stance: a.stance, joint: a.joint, delegated: !!a.delegated, arrears: r2(a.arrears),
        wage: Math.round(wage * me.priceLevel * (a.mobilized ? 1 : 0.7)),
      });
      continue;
    }
    const allyArmy = allies.has(a.faction) || (union && a.faction === partnerF.id);
    const visible = allyArmy || nearSet.has(a.location) || intelOf(a.faction) > 0.6;
    if (!visible) continue;
    const intel = allyArmy ? 0.85 : Math.max(nearSet.has(a.location) ? 0.5 : 0.3, intelOf(a.faction));
    const err = hashNormal(state.seed, 'av', a.id, fid, month) * (1 - intel) * 0.5 * fog;
    armies.push({ id: a.id, faction: a.faction, name: allyArmy ? a.name : 'جيش', location: a.location, mine: false, controllable: false, size: Math.max(100, Math.round((n * (1 + err)) / 100) * 100), sizeEst: true, reliability: r2(intel), stance: allyArmy ? a.stance : undefined, path: allyArmy ? a.path : undefined });
  }

  // ---------- factions
  const nbs = new Set(neighborsOfFaction(state, fid));
  const factions: FactionView[] = state.factions.map((o) => {
    const intel = intelOf(o.id);
    const r = charById(state, o.ruler);
    const err = o.id === fid ? 0 : hashNormal(state.seed, 'fa', o.id, fid, Math.floor(month / 2)) * (1 - intel) * 0.5 * fog;
    const theirOp = o.relations[fid]?.opinion ?? 0;
    const opErr = hashNormal(state.seed, 'op', o.id, fid, month) * (1 - intel) * 40;
    const treaties = state.treaties
      .filter((t) => t.until > state.day && ((t.a === o.id && t.b === fid) || (t.b === o.id && t.a === fid) || (!t.secret && (t.a === o.id || t.b === o.id))))
      .map((t) => ({ id: t.id, type: t.type, secret: t.secret, until: t.until < 1e8 ? dateStr(state, t.until) : null, other: t.a === o.id ? t.b : t.a, a: t.a, b: t.b }));
    const tre = o.id === fid ? me.treasury : o.treasury * (1 + err * 2);
    const heir = charById(state, o.heir);
    return {
      id: o.id,
      name: o.name,
      short: o.short,
      kind: o.kind,
      kindAr: KIND_AR[o.kind],
      color: o.color,
      emblem: o.emblem,
      seat: o.seat,
      alive: o.alive,
      status: o.status,
      ruler: rulerTitle(state, o),
      rulerAge: r ? ageOf(r, state.day) : 0,
      rulerId: o.ruler,
      heir: heir && heir.alive ? heir.name : null,
      capital: o.capital,
      government: GOVERNMENTS[o.government].ar,
      provinces: state.provinces.filter((p) => p.owner === o.id).length,
      intel: r2(intel),
      opinionOfThem: Math.round(me.relations[o.id]?.opinion ?? 0),
      theirOpinion: o.id === fid ? '—' : cat(clamp(theirOp + opErr, -100, 100), [[-50, 'عدائي'], [-15, 'متوجس'], [15, 'محايد'], [50, 'ودود'], [101, 'صديق حميم']]),
      trust: o.id === fid ? '—' : cat(clamp((o.relations[fid]?.trust ?? 50) + opErr * 0.5, 0, 100), [[25, 'لا يثقون بنا'], [50, 'حذرون'], [75, 'يثقون بنا'], [101, 'ثقة راسخة']]),
      atWar: isAtWar(state, fid, o.id),
      truceUntil: me.relations[o.id] && me.relations[o.id].truceUntil > state.day ? dateStr(state, me.relations[o.id].truceUntil) : null,
      embargo: !!me.relations[o.id]?.embargo,
      treaties,
      armyEst: o.id === fid ? factionArmy(state, fid) : Math.round((factionArmy(state, o.id) * (1 + err)) / 500) * 500,
      armyErr: Math.round((1 - intel) * 50 * fog),
      treasuryEst: o.id === fid ? String(Math.round(me.treasury)) : intel < 0.35 ? 'مجهول' : tre > 30000 ? 'خزائن ممتلئة' : tre > 8000 ? 'ميسورة' : tre > 1500 ? 'محدودة' : 'شبه فارغة',
      stabilityEst: intel < 0.3 ? 'مجهول' : cat(o.stability + err * 30, [[30, 'مضطربة'], [50, 'قلقة'], [70, 'مستقرة'], [101, 'راسخة']]),
      popEst: Math.round((factionPop(state, o.id) * (1 + err * 0.5)) / 10000) * 10000,
      aggressiveExpansion: cat(o.aggressiveExpansion, [[15, 'هادئ'], [40, 'متوسع'], [65, 'توسعي مقلق'], [101, 'خطر على الجميع']]),
      neighbor: nbs.has(o.id),
      claimsOnUs: o.relations[fid]?.claimProvinces.filter((p) => state.provinces[p].owner === fid) ?? [],
      ourClaims: me.relations[o.id]?.claimProvinces.filter((p) => state.provinces[p].owner === o.id) ?? [],
      overlord: o.overlord,
      culture: o.culture,
      faith: o.faith,
    } as FactionView;
  });

  // ---------- court & characters
  const court = state.characters.filter((c) => c.faction === fid && (c.alive || (c.died ?? 0) > state.day - DAYS_PER_YEAR * 2)).map((c) => charView(state, c, me, true));
  const foreignRulers = state.factions.filter((o) => o.id !== fid).map((o) => charById(state, o.ruler)).filter((c): c is Character => !!c).map((c) => charView(state, c, me, false));
  const council = PORTFOLIOS.map((p) => ({ portfolio: p, minister: me.council[p], candidates: candidatesFor(state, me, p).map((c) => c.id) }));

  // ---------- economy summary for the realm
  const fp = foodPrice(state, me);
  let foodStock = me.granary;
  let pop = 0;
  for (const p of state.provinces) if (p.owner === fid) {
    foodStock += p.food;
    pop += popTotal(p);
  }
  const ruler = charById(state, me.ruler);
  const heir = charById(state, me.heir);
  const realm = {
    id: fid,
    name: me.name,
    short: me.short,
    color: me.color,
    emblem: me.emblem,
    kind: me.kind,
    government: me.government,
    governmentAr: GOVERNMENTS[me.government].ar,
    status: me.status,
    alive: me.alive,
    ruler: ruler ? charView(state, ruler, me, true) : null,
    heir: heir && heir.alive ? charView(state, heir, me, true) : null,
    succession: me.succession,
    capital: me.capital,
    treasury: Math.round(me.treasury),
    ledger: Object.keys(me.ledger.income).length || Object.keys(me.ledger.expense).length ? me.ledger : me.ledgerPrev,
    ledgerPrev: me.ledgerPrev,
    ledgerYear: me.ledgerYear,
    loans: me.loans.map((l) => ({ ...l, due: dateStr(state, l.dueDay), monthly: Math.round((l.principal * l.rate) / 12) })),
    debt: Math.round(debtOf(me)),
    arrears: me.arrears,
    taxes: me.taxes,
    maxTax: GOVERNMENTS[me.government].maxTax,
    spending: me.spending,
    policies: me.policies,
    priceLevel: r2(me.priceLevel),
    inflation: me.inflation,
    coinPurity: r2(me.coinPurity),
    merchantConfidence: Math.round(me.merchantConfidence),
    corruption: r2(me.corruption),
    legitimacy: Math.round(me.legitimacy),
    prestige: Math.round(me.prestige),
    stability: Math.round(me.stability),
    warExhaustion: Math.round(me.warExhaustion),
    aggressiveExpansion: Math.round(me.aggressiveExpansion),
    granary: Math.round(me.granary),
    foodStock: Math.round(foodStock),
    foodMonths: Math.round((foodStock / Math.max(1, pop)) * 10) / 10,
    foodPrice: Math.round(fp * 1000) / 1000,
    foodIndex: r2(fp / (BASE_GRAIN_PRICE * me.priceLevel)),
    merchantCapital: Math.round(me.merchantCapital),
    creditworthiness: r2(creditworthiness(state, me)),
    loanRate: loanOffer(state, me, 'merchants', 1000, 24).rate,
    groups: me.groups,
    groupTargets: groupTargets(state, me),
    manpower: Math.round(me.manpower),
    fleet: me.fleet,
    gdp: Math.round(me.gdp),
    gdpGrowth: me.gdpPrev ? r2((me.gdp - me.gdpPrev) / me.gdpPrev) : 0,
    unemployment: r2(me.unemployment),
    poverty: r2(me.poverty),
    inequality: r2(me.inequality),
    pop,
    history: me.history,
    overlord: me.overlord,
    exileHost: me.exileHost,
    restorationSupport: Math.round(me.restorationSupport),
    prisoners: Object.entries(me.prisoners).map(([k, v]) => ({ faction: Number(k), n: v })),
    spyMissions: me.spyMissions,
    modifiers: me.modifiers.filter((m) => m.until > state.day && !m.id.startsWith('grp_') && !m.id.startsWith('drill_')).map((m) => ({ id: m.id, until: m.until < 1e8 ? dateStr(state, m.until) : null })),
    armyTotal: factionArmy(state, fid),
    provincesCount: state.provinces.filter((p) => p.owner === fid).length,
  };

  // ---------- wars, plots, intel, decisions, inbox
  const myWars = warsOf(state, fid).map((w) => ({ ...w, mySide: w.attackers.includes(fid) ? 'attackers' : 'defenders', start: dateStr(state, w.start) }));
  const otherWars = state.wars.filter((w) => !w.ended && !w.attackers.includes(fid) && !w.defenders.includes(fid)).map((w) => ({ id: w.id, name: w.name, attackers: w.attackers, defenders: w.defenders, start: dateStr(state, w.start), mySide: null }));
  const plots = state.plots
    .filter((p) => p.faction === fid && p.discovered.includes(fid))
    .map((p) => ({ id: p.id, kind: p.kind, leader: p.leader, members: p.members, progress: Math.round(p.progress / 10) * 10, backer: p.backer >= 0 && me.intel[p.backer] > 0.5 ? p.backer : -1 }));
  const intel = state.intel
    .filter((r) => r.faction === fid)
    .slice(-150)
    .map((r) => ({ id: r.id, day: r.day, date: dateStr(state, r.day), about: r.about, kind: r.kind, text: r.text, reliability: Math.round(r.reliability * 100) / 100, age: state.day - r.day, sharedBy: r.sharedBy }));
  // decision payloads can hold hidden truths (e.g. whether an accused minister is guilty): never sent
  const decisions = state.decisions.filter((d) => d.faction === fid && !d.resolved).map((d) => ({ ...d, data: {} }));
  const decisionsDone = state.decisions
    .filter((d) => d.faction === fid && d.resolved)
    .slice(-30)
    .map((d) => ({ id: d.id, title: d.title, option: d.options.find((o) => o.id === d.resolved!.option)?.label ?? d.resolved!.option, day: dateStr(state, d.resolved!.day) }));
  const inbox = state.inbox.filter((i) => i.faction === fid).slice(-80).map((i) => ({ ...i, date: dateStr(state, i.day) }));
  const proposals = state.proposals.filter((p) => (p.from === fid || p.to === fid) && (p.status === 'pending' || state.day - p.day < 180)).slice(-60);

  // ---------- chronicle (only what we may know)
  const limit = opts.chronicleLimit ?? 350;
  const visible = state.events.filter((e) => e.vis === 'public' || e.vis.includes(fid));
  const chronicle = visible.slice(-limit).map((e) => narrate(state, e, fid));
  const news = visible.filter((e) => e.vis === 'public').slice(-400).map((e) => narrate(state, e, fid)).filter((n) => n.headline).slice(-40);

  // ---------- the two crowns
  const B = state.bilateral;
  const letters: Letter[] = B.letters.filter((l) => l.from === seat || l.to === seat).slice(-120);
  const bilateral = {
    bond: Math.round(B.bond),
    trust: Math.round(B.trust),
    interdependence: Math.round(B.interdependence),
    standing: B.standing,
    letters,
    projects: B.projects.map((p) => ({ ...p, ar: PROJECT_INFO[p.kind].ar, desc: PROJECT_INFO[p.kind].desc })),
    moments: B.moments.slice(-40).map((m) => ({ ...m, date: dateStr(state, m.day) })),
    summit: B.summit,
    sharedVictories: B.sharedVictories,
    treaties: state.treaties.filter((t) => t.until > state.day && ((t.a === fid && t.b === partnerF.id) || (t.b === fid && t.a === partnerF.id))).map((t) => t.type),
    partnerRuler: (() => {
      const pr = charById(state, partnerF.ruler);
      return pr ? charView(state, pr, me, false) : null;
    })(),
    myRuler: ruler ? { id: ruler.id, spouse: ruler.spouse } : null,
  };

  const advice = me.alive && me.status !== 'exile' ? councilAdvice(state, me) : [];
  const view: PlayerView = {
    meta: {
      id: state.id,
      turn: state.turn,
      day: state.day,
      date: dateStr(state),
      year: yearOf(state),
      month: MONTH_NAMES[monthOf(state.day)],
      season: SEASON_AR[seasonOf(state.day)],
      difficulty: state.settings.difficulty,
      difficultyAr: DIFFICULTY[state.settings.difficulty].ar,
      settings: state.settings,
      over: state.over,
      endReason: state.endReason,
      turnDays: turnDays(state),
      geoVersion: state.geoVersion,
      rewindsLeft: Math.max(0, DIFFICULTY[state.settings.difficulty].rewinds - me.rewinds),
      worldPrice: r2(foodPrice(state, me) / Math.max(0.001, BASE_GRAIN_PRICE * me.priceLevel)),
    },
    me: {
      seat, title: slot.title, faction: fid, defeated: slot.defeated, defeatReason: slot.defeatReason, ready: slot.ready, pace: slot.pace, autoAdvance: slot.autoAdvance,
      orders: slot.orders.map((o) => {
        const r = applyAction(state, new Rng([1, 2, 3, 4]), fid, o.action, true);
        return { oid: o.oid, action: o.action, preview: r.msg, ok: r.ok };
      }),
    },
    partner: { seat: pslot.seat, title: pslot.title, faction: pslot.faction, defeated: pslot.defeated, ready: pslot.ready, ai: pslot.ai, pace: pslot.pace, autoAdvance: pslot.autoAdvance },
    realm,
    provinces,
    armies,
    factions,
    court,
    foreignRulers,
    council,
    advice,
    decisions,
    decisionsDone,
    inbox,
    proposals,
    intel,
    wars: [...myWars, ...otherWars],
    plots,
    bilateral,
    chronicle,
    news,
    customs: customsView(state, fid),
    briefing: briefing(state, seat, advice),
    decisionBriefs: Object.fromEntries(decisions.map((d) => [d.id, decisionBrief(state, d, fid)])),
    activities: activitiesView(state, seat),
    mysteries: mysteriesView(state, fid),
    ambitions: ambitionsView(state, seat),
    legacy: legacyView(state),
    standing: standingOf(state, seat),
    warReports: me.alive ? warReports(state, fid) : [],
    tradeRoutes: state.tradeRoutes.map((r) => ({ id: r.id, name: r.name, path: r.path, disrupted: r.disrupted })),
    climate: state.climate.map((c, i) => ({ zone: i, rain: r2(c.rain), drought: c.droughtYears })),
  };
  if (state.over || slot.defeated) view.end = endReport(state, seat);
  return view;
}

function r2(v: number) {
  return Math.round(v * 100) / 100;
}

/** The historical account written when a crown falls or the campaign ends. */
export function endReport(state: GameState, seat: Seat) {
  const out: any = { reason: state.endReason ?? state.players[seat].defeatReason, years: Math.round((state.day / DAYS_PER_YEAR) * 10) / 10, realms: [] as any[], stats: state.stats, bilateral: { bond: Math.round(state.bilateral.bond), trust: Math.round(state.bilateral.trust), moments: state.bilateral.moments.length, letters: state.bilateral.letters.length, sharedVictories: state.bilateral.sharedVictories } };
  for (const s of ['saud', 'lina'] as Seat[]) {
    const f = state.factions[state.players[s].faction];
    const first = f.history[0];
    const last = f.history[f.history.length - 1];
    const causes: string[] = [];
    if (f.creditDefaults) causes.push(`تخلّف عن سداد الديون ${f.creditDefaults} مرة`);
    const lostWars = state.wars.filter((w) => w.ended && (w.attackers.includes(f.id) || w.defenders.includes(f.id)) && ((w.attackers.includes(f.id) && w.score < -30) || (w.defenders.includes(f.id) && w.score > 30))).length;
    if (lostWars) causes.push(`خسر ${lostWars} حروب`);
    const coups = state.events.filter((e) => (e.type === 'coup.success' || e.type === 'revolution') && e.factions.includes(f.id)).length;
    if (coups) causes.push('أطاح به انقلاب أو ثورة');
    const famines = state.events.filter((e) => e.type === 'famine' && e.factions.includes(f.id)).length;
    if (famines) causes.push(`عانى ${famines} مجاعات`);
    out.realms.push({
      seat: s,
      name: f.name,
      title: state.players[s].title,
      alive: f.alive,
      status: f.status,
      defeated: state.players[s].defeated,
      defeatReason: state.players[s].defeatReason,
      provinces: state.provinces.filter((p) => p.owner === f.id).length,
      start: first,
      end: last,
      prestige: Math.round(f.prestige),
      legitimacy: Math.round(f.legitimacy),
      causes,
      decisions: state.decisions.filter((d) => d.faction === f.id && d.resolved).length,
    });
  }
  return out;
}

export { TERRAIN, BUILDINGS, KLASSES, GROUPS, KIND_TITLE, BUILDING_INFO, enemiesOf };
export type { Group };
