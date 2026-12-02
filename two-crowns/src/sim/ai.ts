// Rulers of the NPC realms (and an AI crown in solo mode, and the test bots).
// They act only through applyAction, so they obey exactly the same economic,
// military and political constraints as the human players. Difficulty changes
// how well they reason and how aggressive they are — never their resources.

import { BUILDING_INFO, DIFFICULTY, GOVERNMENTS } from './constants';
import { applyAction, maxTax, buildCost } from './actions';
import type { Rng } from './rng';
import type { Action, Army, Building, Faction, GameState, Proposal } from './types';
import {
  armiesOf, armySize, clamp, debtOf, enemiesOf, findPath, hasTreaty, isAtWar, neighborsOfFaction, popTotal, seatOfFaction,
  warsOf, nextId, factionPop, addEvent, defendersOf, alliesOf, bfsDistances,
} from './util';
import { npcAppointments } from './characters';
import { coalitionPower, evaluateProposal, executeProposal, militaryPower, perceivedPower, suggestTerms } from './diplomacy';
import { creditworthiness, foodPrice } from './economy';
import { hasAccess, hostile, accessMask } from './military';
import { addIntel } from './characters';
import { BASE_GRAIN_PRICE } from './constants';

export interface AIProfile {
  name: string;
  taxBias: number;
  borrow: number; // 0 never, 1 normal, 2 reckless
  armyTarget: number;
  aggression: number | null; // null = personality
  diplomacy: number; // 0 isolation, 1 normal
  build: number;
  partner: 'cooperate' | 'hostile' | 'neutral';
  random: boolean;
}

export const DEFAULT_PROFILE: AIProfile = { name: 'adaptive', taxBias: 0, borrow: 1, armyTarget: 1, aggression: null, diplomacy: 1, build: 1, partner: 'neutral', random: false };

export const PROFILES: Record<string, AIProfile> = {
  adaptive: DEFAULT_PROFILE,
  aggressive: { ...DEFAULT_PROFILE, name: 'aggressive', armyTarget: 1.8, aggression: 0.95, borrow: 1.3 },
  peaceful: { ...DEFAULT_PROFILE, name: 'peaceful', armyTarget: 0.8, aggression: 0.05, build: 1.6, diplomacy: 1.3 },
  extremeTax: { ...DEFAULT_PROFILE, name: 'extremeTax', taxBias: 0.2 },
  borrowing: { ...DEFAULT_PROFILE, name: 'borrowing', borrow: 3 },
  neglectMilitary: { ...DEFAULT_PROFILE, name: 'neglectMilitary', armyTarget: 0.15, aggression: 0.05 },
  isolation: { ...DEFAULT_PROFILE, name: 'isolation', diplomacy: 0 },
  cooperation: { ...DEFAULT_PROFILE, name: 'cooperation', partner: 'cooperate', diplomacy: 1.2 },
  conflict: { ...DEFAULT_PROFILE, name: 'conflict', partner: 'hostile', aggression: 0.8 },
  irrational: { ...DEFAULT_PROFILE, name: 'irrational', random: true },
};

type Act = (a: Action) => boolean;

export function aiTurn(state: GameState, rng: Rng, fid: number, profile: AIProfile = DEFAULT_PROFILE) {
  const f = state.factions[fid];
  if (!f || !f.alive || f.status === 'fallen') return;
  const act: Act = (a) => applyAction(state, rng, fid, a).ok;
  if (profile.random) return randomTurn(state, rng, f, act);
  if (f.status === 'exile') return exileTurn(state, rng, f, act);
  const isNpc = !f.seat;
  const skill = isNpc ? DIFFICULTY[state.settings.difficulty].aiSkill : 1;
  npcAppointments(state, f);
  economyAI(state, rng, f, act, profile, skill);
  militaryAI(state, rng, f, act, profile, skill);
  warAI(state, rng, f, act, profile, skill);
  if ((Math.floor(state.day / 30) + fid) % 3 === 0) diplomacyAI(state, rng, f, act, profile, skill);
  courtAI(state, rng, f, act);
  answerDecisions(state, rng, f, act);
}

function lastIncome(f: Faction) {
  let t = 0;
  for (const [k, v] of Object.entries(f.ledgerPrev.income)) if (k.endsWith('Tax')) t += v;
  return t;
}
function lastExpense(f: Faction) {
  let t = 0;
  for (const [k, v] of Object.entries(f.ledgerPrev.expense)) if (!['construction', 'recruitment', 'principal', 'gift', 'transfer', 'aid', 'ships', 'loanOut', 'project'].includes(k)) t += v;
  return t;
}

function economyAI(state: GameState, rng: Rng, f: Faction, act: Act, P: AIProfile, skill: number) {
  const inc = lastIncome(f);
  const exp = lastExpense(f);
  const balance = inc - exp;
  const reserve = exp * 3;
  const landCap = Math.min(maxTax(f, 'land'), 0.12 + f.ai.greed * 0.05 + P.taxBias);
  const tradeCap = Math.min(maxTax(f, 'trade'), 0.12 + P.taxBias);
  if (P.taxBias > 0.1) {
    act({ t: 'setTax', kind: 'land', rate: maxTax(f, 'land') });
    act({ t: 'setTax', kind: 'trade', rate: maxTax(f, 'trade') });
    act({ t: 'setTax', kind: 'poll', rate: 0.06 });
  } else if (balance < 0 || f.treasury < reserve) {
    if (f.groups.farmers.loyalty > 32 && f.taxes.land < landCap) act({ t: 'setTax', kind: 'land', rate: f.taxes.land + 0.01 });
    if (f.groups.merchants.loyalty > 32 && f.taxes.trade < tradeCap) act({ t: 'setTax', kind: 'trade', rate: f.taxes.trade + 0.01 });
    if (f.treasury < exp) {
      if (f.spending.court > 0.7) act({ t: 'setSpending', kind: 'court', level: 0.7 });
      if (f.spending.education > 0.7) act({ t: 'setSpending', kind: 'education', level: 0.7 });
    }
    const debtRatio = debtOf(f) / Math.max(1, inc * 12);
    if (P.borrow > 0 && f.treasury < exp * (P.borrow > 2 ? 6 : 1.2) && creditworthiness(state, f) > 0.3 / P.borrow && (debtRatio < 0.7 * P.borrow || P.borrow > 2)) {
      const amt = Math.round(Math.max(500, -balance * 6 * P.borrow));
      act({ t: 'loan', lender: 'merchants', amount: Math.min(amt, f.merchantCapital * 0.6), months: 24 });
    }
  } else if (f.treasury > reserve * 2.5 && skill > 0.5) {
    if (f.groups.farmers.loyalty < 45 && f.taxes.land > 0.07) act({ t: 'setTax', kind: 'land', rate: f.taxes.land - 0.01 });
    if (f.spending.court < 1) act({ t: 'setSpending', kind: 'court', level: 1 });
    if (f.spending.education < 1) act({ t: 'setSpending', kind: 'education', level: 1 });
    // repay the costliest debt
    const costly = [...f.loans].sort((a, b) => b.rate - a.rate)[0];
    if (costly && f.treasury > reserve * 3 && P.borrow < 2) act({ t: 'repay', loanId: costly.id, amount: Math.min(costly.principal, f.treasury - reserve * 2) });
  }
  // a loan falling due within four months is paid down when the treasury allows
  for (const l of f.loans) {
    if (P.borrow >= 2) break;
    if (l.dueDay - state.day < 120 && f.treasury > exp * 1.5) act({ t: 'repay', loanId: l.id, amount: Math.min(l.principal, f.treasury - exp * 1.5) });
  }
  if (false) {
    // invest
    if (rng.chance(0.35 * P.build * skill)) aiBuild(state, rng, f, act);
  }
  // famine response
  const hungry = state.provinces.filter((p) => p.owner === f.id && p.hungerShare > 0.1);
  if (hungry.length && f.treasury > 300) {
    if (f.granary > 0 && !f.policies.granaryRelief) act({ t: 'setPolicy', key: 'granaryRelief', value: true });
    if (f.granary < hungry.reduce((a, p) => a + popTotal(p), 0) * 0.5) act({ t: 'importFood', amount: Math.round(f.treasury * 0.25) });
  }
  if (f.arrears.army > 0 && f.treasury > f.arrears.army) act({ t: 'payArrears', amount: f.arrears.army });
  // grain reserve when cheap
  if (f.treasury > reserve * 2 && foodPrice(state, f) < BASE_GRAIN_PRICE * f.priceLevel * 0.9 && skill > 0.6 && rng.chance(0.3)) act({ t: 'buyGrain', amount: Math.round(f.treasury * 0.08) });
}

function aiBuild(state: GameState, rng: Rng, f: Faction, act: Act) {
  const own = state.provinces.filter((p) => p.owner === f.id && p.controller === f.id && !p.construction);
  if (!own.length) return;
  const threats = new Set(neighborsOfFaction(state, f.id).filter((n) => f.relations[n].opinion < -20 || isAtWar(state, f.id, n)));
  let best: { p: number; b: Building; score: number } | null = null;
  for (const p of own) {
    const pop = popTotal(p);
    const opts: [Building, number][] = [
      ['irrigation', (p.river || p.terrain === 'oasis' || p.terrain === 'plains' ? 1.2 : 0.4) * (pop / 80000)],
      ['granary', state.climate[p.climate].rain < -0.3 ? 1.2 : 0.4],
      ['market', (p.settlement.kind !== 'village' ? 1 : 0.2) * (p.pop.merchants / 1500)],
      ['walls', p.neighbors.some((n) => threats.has(state.provinces[n].owner)) ? 1.5 : 0.1],
      ['road', 0.35],
      ['madrasa', f.groups.scholars.loyalty < 50 ? 0.6 : 0.25],
      ['hospital', p.disease > 0.01 ? 1.2 : 0.2],
      ['workshop', p.pop.artisans / 6000],
      ['port', p.coastal ? 0.7 : 0],
      ['caravanserai', state.tradeRoutes.some((r) => r.path.includes(p.id)) ? 0.8 : 0.1],
      ['barracks', p.id === f.capital ? 0.5 : 0.05],
    ];
    for (const [b, w] of opts) {
      const info = BUILDING_INFO[b];
      if (info.needs && !info.needs(p)) continue;
      if (p.buildings[b] >= info.max) continue;
      const c = buildCost(state, f, b) * (1 + p.buildings[b] * 0.5);
      if (c > (f.treasury - lastExpense(f) * 2) * 0.5) continue;
      const score = (w * (1 + rng.float() * 0.3)) / (1 + p.buildings[b]);
      if (!best || score > best.score) best = { p: p.id, b, score };
    }
  }
  if (best) act({ t: 'build', province: best.p, building: best.b });
}

function militaryAI(state: GameState, rng: Rng, f: Faction, act: Act, P: AIProfile, skill: number) {
  const pop = factionPop(state, f.id);
  const aggression = P.aggression ?? f.ai.aggression;
  const mine = militaryPower(state, f.id);
  let threat = 0;
  for (const n of neighborsOfFaction(state, f.id)) {
    const o = state.factions[n];
    const hostileish = isAtWar(state, f.id, n) || f.relations[n].opinion < -25 || o.relations[f.id].claimProvinces.some((p) => state.provinces[p].owner === f.id);
    if (hostileish) threat = Math.max(threat, perceivedPower(state, f.id, n) * (isAtWar(state, f.id, n) ? 1.2 : 0.7));
  }
  const men = armiesOf(state, f.id).reduce((a, x) => a + armySize(x), 0);
  const inc = lastIncome(f);
  const perMan = 0.24 * f.priceLevel;
  const affordable = (inc * (0.42 + aggression * 0.15)) / perMan;
  let desired = pop * (0.006 + aggression * 0.005) * P.armyTarget;
  if (threat > mine) desired *= 1 + Math.min(1, (threat - mine) / Math.max(1, mine)) * skill;
  if (f.plan?.kind === 'prepareWar') desired *= 1.3;
  desired = Math.min(desired, Math.max(affordable, P.armyTarget > 1.5 ? affordable * 1.5 : affordable));
  if (men < desired * 0.9 && f.manpower > 200 && f.treasury > 400) {
    const want = Math.min(desired - men, f.manpower * 0.8);
    const loc = recruitSite(state, f);
    if (loc >= 0) {
      const cav = f.kind === 'tribal' || f.government === 'tribal' ? 0.4 : 0.15;
      const parts: [Action & { t: 'recruit' }][] = [];
      const lastExp = lastExpense(f);
      const budget = Math.max(0, f.treasury - lastExp * 2) * 0.5;
      const n = Math.max(0, Math.round(Math.min(want, budget / 1.6)));
      if (n > 50) {
        act({ t: 'recruit', province: loc, unit: 'infantry', count: Math.round(n * (0.72 - cav)) });
        act({ t: 'recruit', province: loc, unit: 'archers', count: Math.round(n * 0.18) });
        act({ t: 'recruit', province: loc, unit: 'cavalry', count: Math.round(n * cav * 0.6) });
        if (rng.chance(0.3)) act({ t: 'recruit', province: loc, unit: 'scouts', count: Math.round(n * 0.04) });
        if (rng.chance(0.25)) act({ t: 'recruit', province: loc, unit: 'siege', count: Math.round(n * 0.03) });
      }
      void parts;
    }
  } else if (men > affordable * 1.35 && !warsOf(state, f.id).length) {
    const army = armiesOf(state, f.id).sort((a, b) => armySize(b) - armySize(a))[0];
    if (army) act({ t: 'disband', armyId: army.id, unit: 'infantry', count: Math.round(army.units.infantry * 0.15) });
  }
  const atWar = warsOf(state, f.id).length > 0;
  for (const a of armiesOf(state, f.id)) {
    const want = atWar || f.plan?.kind === 'prepareWar' || threat > mine * 1.3;
    if (a.mobilized !== want) act({ t: 'mobilize', armyId: a.id, on: want });
  }
  // fleet
  if (f.fleet.ships < 4 && state.provinces.some((p) => p.owner === f.id && p.coastal && p.buildings.port > 0) && f.treasury > 2000 && rng.chance(0.1 * skill)) act({ t: 'buildShips', count: 3 });
}

function recruitSite(state: GameState, f: Faction): number {
  const cap = state.provinces[f.capital];
  if (cap && cap.owner === f.id && cap.controller === f.id && !cap.siege && cap.pop.farmers > 5000) return cap.id;
  const alt = state.provinces.filter((p) => p.owner === f.id && p.controller === f.id && !p.siege).sort((a, b) => b.pop.farmers - a.pop.farmers)[0];
  return alt ? alt.id : -1;
}

function localEnemyStrength(state: GameState, fid: number, pid: number): number {
  let s = 0;
  const p = state.provinces[pid];
  for (const a of state.armies) {
    if (!hostile(state, a.faction, fid)) continue;
    if (a.location === pid || p.neighbors.includes(a.location)) s += armySize(a);
  }
  return s;
}

function warAI(state: GameState, rng: Rng, f: Faction, act: Act, P: AIProfile, skill: number) {
  const wars = warsOf(state, f.id);
  if (!wars.length) {
    // peacetime: pacify ungoverned land on our borders, otherwise return home
    const wild = state.provinces.filter((p) => p.owner < 0 && p.terrain !== 'sea' && p.neighbors.some((n) => state.provinces[n].owner === f.id));
    for (const a of armiesOf(state, f.id)) {
      if (a.path.length) continue;
      const loc = state.provinces[a.location];
      if (loc.owner < 0 && loc.controller === f.id) continue; // pacifying
      if (wild.length && armySize(a) >= 600 && rng.chance(0.25 * (0.4 + (P.aggression ?? f.ai.aggression)))) {
        const target = wild.sort((x, y) => popTotal(y) - popTotal(x))[0];
        act({ t: 'move', armyId: a.id, target: target.id });
        continue;
      }
      if (loc.controller !== f.id && loc.owner !== f.id) act({ t: 'move', armyId: a.id, target: f.capital });
    }
    return;
  }
  const ctx = warContext(state, f);
  const armies = armiesOf(state, f.id).filter((a) => armySize(a) > 200 && a.stance !== 'hold');
  const temper = defaultTemper(skill);
  for (const a of armies) commandArmy(state, rng, f, a, act, ctx, temper);
  // seeking peace
  for (const w of wars) {
    const leaderSide = w.attackers.includes(f.id) ? 'attackers' : 'defenders';
    if (w[leaderSide][0] !== f.id) continue; // only the war leader negotiates
    const myScore = leaderSide === 'attackers' ? w.score : -w.score;
    const aggression = P.aggression ?? f.ai.aggression;
    const tired = f.warExhaustion > 40 + aggression * 25 || f.treasury < 150 || myScore < -45 || (state.day - w.start > 360 * 3 && rng.chance(0.2));
    const satisfied = myScore > 55 + aggression * 20;
    if (!tired && !satisfied) continue;
    if (rng.chance(0.5)) continue;
    const enemy = (leaderSide === 'attackers' ? w.defenders : w.attackers)[0];
    if (enemy === undefined) continue;
    const winner = myScore > 15 ? f.id : enemy;
    const loser = winner === f.id ? enemy : f.id;
    const terms = myScore > 15 || myScore < -30 ? suggestTerms(state, w, winner, loser) : { cede: [], reparations: 0, tribute: 0, tributeMonths: 0, white: true, tributary: false };
    const concedes = winner === f.id ? 'to' : 'from';
    proposeOrResolve(state, rng, { id: nextId(state), type: 'peace', from: f.id, to: enemy, warId: w.id, terms, concedes, day: state.day, expires: state.day + 45, status: 'pending' });
  }
}

/** What a realm at war knows when its commanders choose their moves (computed once per realm per month). */
export interface WarContext {
  enemySet: Set<number>;
  enemyAt: Float64Array;
  near: (pid: number) => number;
  besieged: GameState['provinces'];
  goals: Set<number>;
  enemyProvs: GameState['provinces'];
  allowed: (id: number) => boolean;
}

export function warContext(state: GameState, f: Faction): WarContext {
  const wars = warsOf(state, f.id);
  const enemies = enemiesOf(state, f.id);
  const enemySet = new Set(enemies);
  // access mask computed once
  const access = accessMask(state, f.id);
  const allowed = (id: number) => access[id];
  // enemy strength near each province, computed once
  const enemyAt = new Float64Array(state.provinces.length);
  for (const x of state.armies) if (enemySet.has(x.faction)) enemyAt[x.location] += armySize(x);
  const near = (pid: number) => {
    let s = enemyAt[pid];
    for (const n of state.provinces[pid].neighbors) s += enemyAt[n];
    return s;
  };
  const besieged = state.provinces.filter((p) => p.owner === f.id && (p.siege || (p.controller !== f.id && enemySet.has(p.controller))));
  const goals = new Set(wars.flatMap((w) => (w.attackers.includes(f.id) ? w.goal.provinces : [])));
  const enemyProvs = state.provinces.filter((p) => p.terrain !== 'sea' && p.controller >= 0 && enemySet.has(p.controller));
  return { enemySet, enemyAt, near, besieged, goals, enemyProvs, allowed };
}

/** A commander's temperament in numbers. The defaults are the NPC rulers' own. */
export interface CommandTemper {
  retreatAt: number; // retreat when nearby enemies exceed our strength × this
  attackRatio: number; // will attack a province held by up to our strength × this
  reliefRatio: number; // will march to relieve a siege against up to our strength × this
  assaultChance: number; // monthly chance to storm walls when much stronger
  noise?: number; // poor judgement: random weight added to target choice
  keepPath?: number; // chance to keep marching on an existing path
}
export function defaultTemper(skill: number): CommandTemper {
  return { retreatAt: 1.6 - skill * 0.3, attackRatio: 1.3, reliefRatio: 1.2, assaultChance: 0.25 * skill };
}

export interface CommandDecision {
  kind: 'keep' | 'retreat' | 'besieging' | 'assault' | 'relieve' | 'attack' | 'none';
  target?: number;
  enemy?: number; // enemy strength near the target (or near the army when retreating)
  strength?: number; // our effective strength
}

/** One army's move for the month, through real orders (the same rules as any order). */
export function commandArmy(state: GameState, rng: Rng, f: Faction, a: Army, act: Act, ctx: WarContext, t: CommandTemper): CommandDecision {
  const { enemyAt, near, besieged, goals, enemyProvs, allowed } = ctx;
  if (a.path.length && rng.chance(t.keepPath ?? 0.7)) return { kind: 'keep', target: a.path[a.path.length - 1] };
  const here = state.provinces[a.location];
  const myStr = armySize(a) * (0.6 + a.morale * 0.6);
  // retreat if badly outmatched (skilled rulers retreat sooner)
  if (near(a.location) > myStr * t.retreatAt && here.id !== f.capital) {
    act({ t: 'move', armyId: a.id, target: f.capital });
    return { kind: 'retreat', target: f.capital, enemy: near(a.location), strength: myStr };
  }
  // sieging: keep at it, assault if much stronger
  if (here.siege && here.siege.by === f.id) {
    const garrison = here.buildings.walls * 350 + popTotal(here) * 0.003;
    if (armySize(a) > garrison * 4 && here.siege.progress < 50 && rng.chance(t.assaultChance)) {
      act({ t: 'stance', armyId: a.id, stance: 'assault' });
      return { kind: 'assault', target: here.id, strength: myStr };
    }
    return { kind: 'besieging', target: here.id };
  }
  const dist = bfsDistances(state, a.location, allowed, 8);
  // relieve own besieged provinces
  const relief = besieged.filter((p) => dist[p.id] > 0 && dist[p.id] <= 6).sort((x, y) => dist[x.id] - dist[y.id])[0];
  if (relief && near(relief.id) < myStr * t.reliefRatio) {
    act({ t: 'move', armyId: a.id, target: relief.id });
    return { kind: 'relieve', target: relief.id, enemy: near(relief.id), strength: myStr };
  }
  // attack: nearest enemy province (goal provinces preferred)
  let best: { id: number; score: number } | null = null;
  for (const p of enemyProvs) {
    const d = dist[p.id];
    if (d < 0) continue;
    if (enemyAt[p.id] > myStr * t.attackRatio) continue;
    const cap = state.factions[p.owner]?.capital === p.id;
    let score = (goals.has(p.id) ? 30 : 0) + (cap ? 15 : 0) - d * 4 - p.buildings.walls * 3 + popTotal(p) / 40000 + rng.float() * 3;
    if (t.noise) score += rng.float() * t.noise;
    if (!best || score > best.score) best = { id: p.id, score };
  }
  if (best && best.id !== a.location) {
    act({ t: 'move', armyId: a.id, target: best.id });
    act({ t: 'stance', armyId: a.id, stance: 'siege' });
    return { kind: 'attack', target: best.id, enemy: enemyAt[best.id], strength: myStr };
  }
  return { kind: 'none' };
}

/** NPC→NPC proposals resolve at once; proposals to human players go to their inbox. */
export function proposeOrResolve(state: GameState, rng: Rng, p: Proposal) {
  if (state.proposals.some((x) => x.status === 'pending' && x.from === p.from && x.to === p.to && x.type === p.type)) return;
  const seat = seatOfFaction(state, p.to);
  if (seat && !state.players[seat].ai) {
    state.proposals.push(p);
    state.inbox.push({ id: nextId(state), day: state.day, faction: p.to, from: p.from, kind: 'proposal', subject: '', body: '', proposal: p, status: 'pending', expires: p.expires });
    addEvent(state, 'proposal.received', [p.from, p.to], [p.to], { proposal: p.id, type: p.type, from: p.from });
    return;
  }
  const v = evaluateProposal(state, p);
  p.status = v.accept ? 'accepted' : 'rejected';
  if (v.accept) executeProposal(state, rng, p);
  if (v.accept && p.type !== 'peace') addEvent(state, 'treaty.signed', [p.from, p.to], 'public', { type: p.type, a: p.from, b: p.to });
}

function diplomacyAI(state: GameState, rng: Rng, f: Faction, act: Act, P: AIProfile, skill: number) {
  if (P.diplomacy <= 0) {
    // isolation: no treaties at all
    for (const t of state.treaties) if (t.until > state.day && (t.a === f.id || t.b === f.id) && ['alliance', 'defensive', 'trade'].includes(t.type)) act({ t: 'breakTreaty', treatyId: t.id });
    return;
  }
  const diff = DIFFICULTY[state.settings.difficulty];
  const aggression = clamp((P.aggression ?? f.ai.aggression) * (f.seat ? 1 : diff.aiAggression), 0, 1.3);
  const mine = militaryPower(state, f.id);
  const atWar = warsOf(state, f.id).length > 0;
  const nbs = neighborsOfFaction(state, f.id);
  const partner = f.seat ? state.players[f.seat === 'saud' ? 'lina' : 'saud'].faction : -1;

  // war plans: prepare, then strike if still favourable
  if (f.plan && f.plan.until <= state.day) {
    const t = f.plan.target;
    const target = state.factions[t];
    const ratio = mine / Math.max(1, coalitionPower(state, f.id, t));
    if (f.plan.kind === 'prepareWar' && target?.alive && !isAtWar(state, f.id, t) && ratio > 1.15 && f.warExhaustion < 25 && f.relations[t].truceUntil <= state.day) {
      const claims = f.relations[t].claimProvinces.filter((p) => state.provinces[p].owner === t);
      act({ t: 'declareWar', target: t, goal: 'conquest', provinces: claims.slice(0, 2) });
    }
    f.plan = undefined;
  } else if (!f.plan && !atWar && f.warExhaustion < 15 && f.status === 'ruling') {
    const warChance = 0.12 * aggression * (0.5 + skill * 0.5);
    if (rng.chance(warChance)) {
      let best: { t: number; score: number } | null = null;
      for (const n of nbs) {
        const o = state.factions[n];
        if (!o.alive || f.relations[n].truceUntil > state.day || hasTreaty(state, f.id, n, 'alliance') || hasTreaty(state, f.id, n, 'nonaggression') || hasTreaty(state, f.id, n, 'union') || hasTreaty(state, f.id, n, 'federation')) continue;
        if (f.overlord === n || o.overlord === f.id) continue;
        if (n === partner && P.partner !== 'hostile') continue;
        const ratio = mine / Math.max(1, coalitionPower(state, f.id, n));
        const claims = f.relations[n].claimProvinces.filter((p) => state.provinces[p].owner === n).length;
        const score = (ratio - 1.3) * 40 + claims * 15 - f.relations[n].opinion * 0.3 - (claims ? 0 : 15) + (n === partner && P.partner === 'hostile' ? 40 : 0);
        if (score > 0 && (!best || score > best.score)) best = { t: n, score };
      }
      if (best) {
        f.plan = { kind: 'prepareWar', target: best.t, since: state.day, until: state.day + rng.int(60, 150) };
        // warning signs for whoever is watching
        const target = state.factions[best.t];
        if (target.intel[f.id] > 0.25 || rng.chance(0.3)) {
          const accurate = rng.chance(0.45 + target.intel[f.id] * 0.5);
          addIntel(state, best.t, f.id, 'intent', accurate ? `حشود من جند ${f.short} تتجمع قرب حدودنا، وتجّار عائدون يتحدثون عن مخازن تُملأ بالعلف والسلاح.` : `يتحدث بعض التجار عن تحركات عسكرية في ${f.short}، والمصادر لا تتفق على وجهتها.`, clamp(0.3 + target.intel[f.id] * 0.6, 0.2, 0.9), accurate, { from: f.id });
        }
      }
    }
  }

  // alliances against threats
  const threats = nbs.filter((n) => perceivedPower(state, f.id, n) > mine * 1.2 && (f.relations[n].opinion < -10 || state.factions[n].relations[f.id].claimProvinces.length > 0));
  if (threats.length && rng.chance(0.4 * P.diplomacy)) {
    const cands = state.factions.filter((o) => o.alive && o.id !== f.id && !threats.includes(o.id) && f.relations[o.id].opinion > 0 && !hasTreaty(state, f.id, o.id, 'defensive') && !hasTreaty(state, f.id, o.id, 'alliance') && !isAtWar(state, f.id, o.id));
    cands.sort((a, b) => f.relations[b.id].opinion - f.relations[a.id].opinion);
    const c = cands[0];
    if (c && (!seatOfFaction(state, c.id) || rng.chance(0.3))) proposeOrResolve(state, rng, { id: nextId(state), type: 'defensive', from: f.id, to: c.id, day: state.day, expires: state.day + 60, status: 'pending' });
  }
  // trade agreements
  if (rng.chance(0.35 * P.diplomacy)) {
    const c = nbs.map((n) => state.factions[n]).find((o) => f.relations[o.id].opinion > 10 && !hasTreaty(state, f.id, o.id, 'trade') && !isAtWar(state, f.id, o.id));
    if (c && (!seatOfFaction(state, c.id) || rng.chance(0.4))) proposeOrResolve(state, rng, { id: nextId(state), type: 'trade', from: f.id, to: c.id, day: state.day, expires: state.day + 60, status: 'pending' });
  }
  // cooperative AI crown (solo or bot): works with the partner
  if (partner >= 0 && P.partner === 'cooperate' && state.factions[partner].alive) {
    for (const type of ['trade', 'alliance', 'federation'] as Proposal['type'][]) {
      if (!hasTreaty(state, f.id, partner, type) && rng.chance(0.3)) {
        proposeOrResolve(state, rng, { id: nextId(state), type, from: f.id, to: partner, day: state.day, expires: state.day + 60, status: 'pending' });
        break;
      }
    }
    const pf = state.factions[partner];
    if (pf.treasury < 300 && f.treasury > 3000 && rng.chance(0.4)) act({ t: 'aid', to: pf.seat!, gold: Math.round(f.treasury * 0.15), food: Math.round(f.granary * 0.1) });
  }
  // improve relations with a feared neighbour
  if (threats.length && f.ai.caution > 0.5 && rng.chance(0.3)) act({ t: 'envoy', target: threats[0] });
  // throw off a weakened overlord
  if (f.overlord >= 0) {
    const ov = f.overlord;
    if (mine > perceivedPower(state, f.id, ov) * 1.1 && rng.chance(0.2 * aggression)) {
      const t = state.treaties.find((x) => x.type === 'tributary' && x.a === ov && x.b === f.id && x.until > state.day);
      if (t) act({ t: 'breakTreaty', treatyId: t.id });
    }
  }
  // espionage against the main rival
  if (f.spyMissions.length < 2 && f.treasury > 1000 && rng.chance(0.25)) {
    const rival = threats[0] ?? (f.plan ? f.plan.target : nbs[0]);
    if (rival !== undefined) act({ t: 'spy', target: rival, kind: rng.chance(0.7) ? 'network' : 'incite', agents: 2 });
  }
  void alliesOf;
  void defendersOf;
  void GOVERNMENTS;
  void debtOf;
}

function courtAI(state: GameState, rng: Rng, f: Faction, act: Act) {
  for (const p of state.plots) {
    if (p.faction !== f.id || !p.discovered.includes(f.id)) continue;
    act({ t: 'imprison', char: p.leader });
  }
  if (rng.chance(0.03)) {
    const mins = state.characters.filter((c) => c.alive && c.faction === f.id && c.office && !c.exposedTo.includes(f.id));
    if (mins.length) act({ t: 'investigate', char: rng.pick(mins).id });
  }
  // dismiss exposed embezzlers and agents
  for (const c of state.characters) if (c.alive && c.faction === f.id && c.office && c.exposedTo.includes(f.id) && (c.secret === 'embezzler' || c.secret === 'foreignAgent')) act({ t: 'imprison', char: c.id });
}

function answerDecisions(state: GameState, rng: Rng, f: Faction, act: Act) {
  // only AI-controlled player crowns have pending decisions (NPC decide on creation)
  for (const d of state.decisions) {
    if (d.faction !== f.id || d.resolved) continue;
    if (d.template === 'callToArms') {
      act({ t: 'decide', decisionId: d.id, option: rng.chance(0.3 + f.ai.honor * 0.6) ? 'honor' : 'refuse' });
      continue;
    }
    const opt = rng.weighted(d.options, (o) => (o.aiWeight ?? 1) * (o.cost && o.cost > f.treasury ? 0.15 : 1));
    if (opt) act({ t: 'decide', decisionId: d.id, option: opt.id });
  }
  // answer proposals addressed to this (AI) player crown
  for (const p of state.proposals) {
    if (p.to !== f.id || p.status !== 'pending') continue;
    const v = evaluateProposal(state, p);
    const partnerBonus = seatOfFaction(state, p.from) ? (state.bilateral.trust - 40) * 0.6 : 0;
    act({ t: 'respond', proposalId: p.id, accept: v.score + partnerBonus > 0 });
  }
}

function exileTurn(state: GameState, rng: Rng, f: Faction, act: Act) {
  if (f.treasury > 200) act({ t: 'restore', amount: Math.round(f.treasury * 0.3) });
  answerDecisions(state, rng, f, act);
}

/** The irrational ruler: random but valid orders. */
function randomTurn(state: GameState, rng: Rng, f: Faction, act: Act) {
  const own = state.provinces.filter((p) => p.owner === f.id);
  const armies = armiesOf(state, f.id);
  const n = rng.int(1, 5);
  for (let i = 0; i < n; i++) {
    const r = rng.int(0, 11);
    if (r === 0) act({ t: 'setTax', kind: rng.pick(['land', 'trade', 'poll', 'nobles'] as const), rate: rng.range(0, 0.4) });
    else if (r === 1) act({ t: 'loan', lender: 'merchants', amount: rng.int(200, 8000), months: rng.int(6, 60) });
    else if (r === 2 && own.length) act({ t: 'build', province: rng.pick(own).id, building: rng.pick(['walls', 'market', 'madrasa', 'road', 'irrigation'] as Building[]) });
    else if (r === 3 && own.length) act({ t: 'recruit', province: rng.pick(own).id, unit: rng.pick(['infantry', 'cavalry', 'archers'] as const), count: rng.int(100, 4000) });
    else if (r === 4 && armies.length) act({ t: 'move', armyId: rng.pick(armies).id, target: rng.int(0, state.provinces.length - 1) });
    else if (r === 5) {
      const t = rng.int(0, state.factions.length - 1);
      if (t !== f.id && rng.chance(0.2)) act({ t: 'declareWar', target: t, goal: 'conquest' });
    } else if (r === 6) act({ t: 'debase', amount: rng.int(100, 3000) });
    else if (r === 7) act({ t: 'setSpending', kind: rng.pick(['court', 'welfare', 'education', 'maintenance', 'militaryPay', 'officialPay'] as const), level: rng.range(0, 2) });
    else if (r === 8) {
      const c = state.characters.filter((x) => x.alive && x.faction === f.id && x.id !== f.ruler);
      if (c.length) act({ t: rng.chance(0.5) ? 'imprison' : 'reward', char: rng.pick(c).id, amount: rng.int(10, 500) } as Action);
    } else if (r === 9) act({ t: 'celebrate', kind: rng.pick(['festival', 'feast', 'tournament'] as const) });
    else if (r === 10 && armies.length) act({ t: 'disband', armyId: rng.pick(armies).id, unit: 'infantry', count: rng.int(100, 3000) });
    else act({ t: 'setPolicy', key: rng.pick(['priceControls', 'landReform', 'merchantCharter', 'rationing', 'openBorders'] as const), value: rng.chance(0.5) });
  }
  answerDecisions(state, rng, f, act);
}

export type { Army };
