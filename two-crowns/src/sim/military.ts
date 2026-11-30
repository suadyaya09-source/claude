// Armies: movement, battles, sieges, occupation, attrition, desertion, recovery.
// Battles are resolved in rounds; numbers matter, but so do terrain, weather,
// leadership, training, equipment, morale, fatigue, supply, scouting and walls.

import { TERRAIN, UNITS, DIFFICULTY } from './constants';
import type { Rng } from './rng';
import type { Army, Faction, GameState, Province, Units, War } from './types';
import { UNIT_TYPES } from './types';
import {
  addEvent, addMemory, addModifier, armySize, charById, clamp, emptyUnits, enemiesOf, hasTreaty, isAtWar, modData, popTotal,
  seasonOf, warsOf, transient, approach, nextId, alliesOf, treatyIndex, warIndex,
} from './util';
import { shrinkArmy } from './economy';
import { credit } from './ledger';
import { transferProvince } from './society';

export function hostile(state: GameState, a: number, b: number): boolean {
  if (a === b) return false;
  if (a < 0 || b < 0) return false;
  return isAtWar(state, a, b);
}

export function hasAccess(state: GameState, fid: number, p: Province): boolean {
  if (p.terrain === 'sea') return true;
  const o = p.controller;
  if (o < 0 || o === fid) return true;
  if (isAtWar(state, fid, o)) return true;
  if (p.owner === fid) return true;
  if (hasTreaty(state, fid, o, 'alliance') || hasTreaty(state, fid, o, 'union') || hasTreaty(state, fid, o, 'federation') || hasTreaty(state, fid, o, 'jointCommand')) return true;
  if (state.treaties.some((t) => t.type === 'tributary' && t.until > state.day && ((t.a === fid && t.b === o) || (t.b === fid && t.a === o)))) return true;
  return false;
}

/** hasAccess for every province at once, using snapshot indexes (for AI planning). */
export function accessMask(state: GameState, fid: number): boolean[] {
  const has = treatyIndex(state);
  const wars = warIndex(state).get(fid) ?? new Set<number>();
  const tribut = new Set<number>();
  for (const t of state.treaties) if (t.type === 'tributary' && t.until > state.day) {
    if (t.a === fid) tribut.add(t.b);
    if (t.b === fid) tribut.add(t.a);
  }
  const ok = new Map<number, boolean>();
  const allowed = (o: number) => {
    let v = ok.get(o);
    if (v === undefined) {
      v = o < 0 || o === fid || wars.has(o) || has(fid, o, 'alliance') || has(fid, o, 'union') || has(fid, o, 'federation') || has(fid, o, 'jointCommand') || tribut.has(o);
      ok.set(o, v);
    }
    return v;
  };
  return state.provinces.map((p) => p.terrain !== 'sea' && (p.owner === fid || allowed(p.controller)));
}

export function stepDays(state: GameState, a: Army, to: Province): number {
  let slow = 1;
  for (const u of UNIT_TYPES) if (a.units[u] > 0) slow = Math.max(slow, UNITS[u].speed);
  // the slowest significant contingent sets the pace
  const total = armySize(a) || 1;
  let pace = 0;
  for (const u of UNIT_TYPES) pace += (a.units[u] / total) * UNITS[u].speed;
  const speed = Math.max(pace, slow * 0.8);
  let d = TERRAIN[to.terrain].move * speed;
  d *= 1 - 0.12 * to.buildings.road;
  const season = seasonOf(state.day);
  if (season === 'winter' && (to.terrain === 'mountains' || to.terrain === 'hills')) d *= 1.6;
  if (season === 'summer' && to.terrain === 'desert') d *= 1.35;
  d *= 1 + a.fatigue * 0.5;
  return d;
}

function unitPower(u: keyof Units, p: Province, ranged: boolean): number {
  const t = TERRAIN[p.terrain];
  const info = UNITS[u];
  let v = ranged ? info.ranged : info.power;
  if (u === 'cavalry' || u === 'scouts') v *= t.cavalry;
  if (u === 'archers' && ranged) v *= t.archers;
  return v;
}

export function armyQuality(state: GameState, a: Army): number {
  let q = (0.45 + 0.55 * a.training) * (0.55 + 0.45 * a.equipment) * (0.55 + 0.6 * a.morale) * (1 - 0.35 * a.fatigue) * (1 + 0.28 * a.experience);
  if (a.supply < 0.3) q *= 0.82;
  const c = charById(state, a.commander);
  q *= c && c.alive ? 1 + (c.stats.mar - 10) * 0.028 : 0.85;
  if (c?.secret === 'coward') q *= 0.9;
  return q;
}

interface Side {
  armies: Army[];
  faction: number;
  men: number;
  initial: number;
  morale: number;
  q: number;
  melee: number; // per man
  ranged: number;
  pursuit: number;
  scouts: number;
  leaderItg: number;
  leaderMar: number;
  garrison?: { men: number };
}

function buildSide(state: GameState, armies: Army[], p: Province, faction: number): Side {
  let men = 0;
  let melee = 0;
  let ranged = 0;
  let pursuit = 0;
  let scouts = 0;
  let morale = 0;
  let qsum = 0;
  let itg = 5;
  let mar = 5;
  for (const a of armies) {
    const n = armySize(a);
    men += n;
    const q = armyQuality(state, a);
    for (const u of UNIT_TYPES) {
      melee += a.units[u] * unitPower(u, p, false) * q;
      ranged += a.units[u] * unitPower(u, p, true) * q;
      pursuit += a.units[u] * UNITS[u].pursuit;
    }
    scouts += a.units.scouts;
    morale += a.morale * n;
    qsum += q * n;
    const c = charById(state, a.commander);
    if (c) {
      itg = Math.max(itg, c.stats.itg);
      mar = Math.max(mar, c.stats.mar);
    }
  }
  // the Saud–Lina joint command coordinates better when both crowns' troops fight together
  const jointFactions = new Set(armies.filter((a) => a.joint).map((a) => a.faction));
  if (jointFactions.size >= 2) {
    melee *= 1.1;
    ranged *= 1.1;
  }
  return {
    armies,
    faction,
    men,
    initial: men,
    morale: men ? morale / men : 0,
    q: men ? qsum / men : 0,
    melee: men ? melee / men : 0,
    ranged: men ? ranged / men : 0,
    pursuit,
    scouts,
    leaderItg: itg,
    leaderMar: mar,
  };
}

export interface BattleResult {
  winner: number;
  loser: number;
  attackerWon: boolean;
  killed: Record<number, number>;
  wounded: Record<number, number>;
  captured: Record<number, number>;
  ambush: boolean;
  decisive: boolean;
  menA: number;
  menD: number;
  commanderFates: { char: number; fate: 'killed' | 'captured' }[];
}

/** Resolve a battle in province p. `att` entered the province; `def` held it. */
export function fightBattle(state: GameState, rng: Rng, p: Province, att: Army[], def: Army[], opts: { garrison?: number; assault?: boolean } = {}): BattleResult {
  const A = buildSide(state, att, p, att[0].faction);
  const D = def.length ? buildSide(state, def, p, def[0].faction) : ({ armies: [], faction: p.controller, men: 0, initial: 0, morale: 0.7, q: 0.7, melee: 0.9, ranged: 0.4, pursuit: 0, scouts: 0, leaderItg: 8, leaderMar: 8 } as Side);
  if (opts.garrison) {
    // walled garrison and townsfolk militia
    const g = opts.garrison;
    const tot = D.men + g;
    D.melee = (D.melee * D.men + 0.9 * 0.75 * g) / tot;
    D.ranged = (D.ranged * D.men + 0.6 * 0.75 * g) / tot;
    D.morale = (D.morale * D.men + 0.7 * g) / tot;
    D.q = (D.q * D.men + 0.75 * g) / tot;
    D.men = tot;
    D.initial = tot;
    D.garrison = { men: g };
  }
  const terr = TERRAIN[p.terrain];
  let defMult = terr.defense;
  const walls = p.buildings.walls;
  const defendingOwnWalls = def.length === 0 || p.controller === D.faction;
  if (opts.assault && defendingOwnWalls) defMult *= 1 + 0.38 * walls;
  else if (defendingOwnWalls && walls > 0) defMult *= 1 + 0.08 * walls;
  let attMult = 1;
  const season = seasonOf(state.day);
  if (season === 'winter' && (p.terrain === 'mountains' || p.terrain === 'hills')) attMult *= 0.86;
  if (p.river) attMult *= 0.92; // contested crossing
  const rainy = season === 'winter';
  // ambush: a cunning defender in broken terrain can catch a poorly scouted attacker
  const aScout = A.men ? A.scouts / A.men : 0;
  const dScout = D.men ? D.scouts / D.men : 0;
  const broken = p.terrain === 'hills' || p.terrain === 'mountains' || p.terrain === 'marsh' ? 0.08 : 0;
  const ambushP = clamp(0.06 + (D.leaderItg - 10) * 0.012 - aScout * 3 + broken, 0, 0.35);
  const counterP = clamp(0.03 + (A.leaderItg - 10) * 0.01 - dScout * 3, 0, 0.2);
  const ambush = rng.chance(ambushP);
  const counter = !ambush && rng.chance(counterP);
  if (ambush) A.morale -= 0.1;
  if (counter) D.morale -= 0.08;

  // the fortune of the day: terrain misread, a flank that holds or breaks, a rumour in the ranks
  const fortuneA = Math.exp(rng.normal(0, 0.24));
  const fortuneD = Math.exp(rng.normal(0, 0.24));
  attMult *= fortuneA;
  defMult *= fortuneD;
  const killed: Record<number, number> = {};
  const wounded: Record<number, number> = {};
  const captured: Record<number, number> = {};
  let routed: Side | null = null;
  const breakpoint = (s: Side) => (0.28 - 0.12 * clamp(s.q - 0.6, -0.4, 0.6)) * (s === A ? 1 / Math.sqrt(fortuneA) : 1 / Math.sqrt(fortuneD));
  for (let round = 0; round < 8; round++) {
    const ranged = round === 0;
    let pA = A.men * (ranged ? A.ranged * (rainy ? 0.85 : 1) : A.melee) * attMult * rng.range(0.85, 1.15);
    let pD = D.men * (ranged ? D.ranged * (rainy ? 0.85 : 1) : D.melee) * defMult * rng.range(0.85, 1.15);
    if (round === 0 && ambush) pD *= 1.5;
    if (round === 0 && counter) pA *= 1.35;
    pA *= 0.55 + A.morale * 0.6;
    pD *= 0.55 + D.morale * 0.6;
    const rate = ranged ? 0.035 : 0.055;
    const lossD = Math.min(D.men * 0.35, pA * rate);
    const lossA = Math.min(A.men * 0.35, pD * rate);
    D.men -= lossD;
    A.men -= lossA;
    const share = (pA - pD) / Math.max(1, pA + pD);
    A.morale -= (lossA / Math.max(1, A.initial)) * 2.4 + Math.max(0, -share) * 0.12;
    D.morale -= (lossD / Math.max(1, D.initial)) * 2.4 + Math.max(0, share) * 0.12;
    const aBreak = A.morale < breakpoint(A) || A.men < A.initial * 0.35;
    const dBreak = D.morale < breakpoint(D) || D.men < D.initial * 0.35;
    if (aBreak || dBreak) {
      routed = aBreak && dBreak ? (A.morale / breakpoint(A) < D.morale / breakpoint(D) ? A : D) : aBreak ? A : D;
      break;
    }
  }
  let attackerWon: boolean;
  let decisive = true;
  if (routed) attackerWon = routed === D;
  else {
    decisive = false;
    attackerWon = A.men * A.melee * A.morale > D.men * D.melee * D.morale * defMult * 1.1;
  }
  const W = attackerWon ? A : D;
  const L = attackerWon ? D : A;
  // pursuit of a routed enemy
  let pursuitLoss = 0;
  if (routed) pursuitLoss = Math.min(L.men * 0.5, W.pursuit * 0.12 * (0.7 + W.q * 0.5) * rng.range(0.7, 1.3));
  L.men -= pursuitLoss;
  const lossW = W.initial - W.men;
  const lossL = L.initial - L.men;

  // apply casualties to real armies (garrison militia are townsfolk)
  const applyLosses = (s: Side, loss: number, isLoser: boolean) => {
    const armyMen = s.armies.reduce((a, x) => a + armySize(x), 0);
    const totalMen = armyMen + (s.garrison?.men ?? 0);
    const armyShare = totalMen ? armyMen / totalMen : 0;
    const armyLoss = loss * armyShare;
    const garrisonLoss = loss - armyLoss;
    let k = 0;
    let w = 0;
    let c = 0;
    for (const a of s.armies) {
      const n = armySize(a);
      if (!n) continue;
      const myLoss = Math.round((armyLoss * n) / Math.max(1, armyMen));
      const removed = shrinkArmy(a, myLoss);
      const capShare = isLoser && routed ? Math.min(0.5, (pursuitLoss / Math.max(1, loss)) * 0.6) : 0;
      const cap = Math.round(removed * capShare);
      const wound = Math.round((removed - cap) * 0.45);
      const dead = removed - cap - wound;
      a.wounded += wound;
      k += dead;
      w += wound;
      c += cap;
    }
    if (garrisonLoss > 0 && s.garrison) {
      const before = popTotal(p);
      const share = Math.min(1, garrisonLoss / Math.max(1, before));
      p.pop.farmers = Math.max(0, p.pop.farmers - Math.round(garrisonLoss * 0.7));
      p.pop.artisans = Math.max(0, p.pop.artisans - Math.round(garrisonLoss * 0.3));
      k += before - popTotal(p);
      void share;
    }
    killed[s.faction] = (killed[s.faction] ?? 0) + k;
    wounded[s.faction] = (wounded[s.faction] ?? 0) + w;
    captured[s.faction] = (captured[s.faction] ?? 0) + c;
    state.demo.killed += k;
    return c;
  };
  applyLosses(W, lossW, false);
  const cap = applyLosses(L, lossL, true);
  if (cap > 0 && W.faction >= 0) {
    const wf = state.factions[W.faction];
    wf.prisoners[L.faction] = (wf.prisoners[L.faction] ?? 0) + cap;
  }

  // morale, experience, fatigue
  for (const a of W.armies) {
    a.morale = clamp(a.morale + 0.08, 0, 1);
    a.experience = clamp(a.experience + 0.06, 0, 1);
    a.fatigue = clamp(a.fatigue + 0.15, 0, 1);
  }
  for (const a of L.armies) {
    a.morale = clamp(L.morale - 0.1, 0.05, 1);
    a.experience = clamp(a.experience + 0.03, 0, 1);
    a.fatigue = clamp(a.fatigue + 0.25, 0, 1);
  }
  // commanders' fates
  const fates: BattleResult['commanderFates'] = [];
  const fate = (a: Army, lost: boolean) => {
    const c = charById(state, a.commander);
    if (!c || !c.alive) return;
    const pk = lost ? (routed ? 0.07 : 0.03) : 0.012;
    const pc = lost && routed ? 0.07 : 0;
    const roll = rng.float();
    if (roll < pk) fates.push({ char: c.id, fate: 'killed' });
    else if (roll < pk + pc) fates.push({ char: c.id, fate: 'captured' });
  };
  for (const a of W.armies) fate(a, false);
  for (const a of L.armies) fate(a, true);
  for (const fz of fates) {
    const c = state.characters[fz.char];
    if (fz.fate === 'killed') killCharacter(state, c, 'battle');
    else {
      c.imprisonedBy = W.faction;
      const army = state.armies.find((x) => x.commander === c.id);
      if (army) army.commander = -1;
      c.armyId = undefined;
    }
  }

  state.stats.battles++;
  const res: BattleResult = {
    winner: W.faction,
    loser: L.faction,
    attackerWon,
    killed,
    wounded,
    captured,
    ambush,
    decisive,
    menA: A.initial,
    menD: D.initial,
    commanderFates: fates,
  };
  // war bookkeeping
  for (const w of state.wars) {
    if (w.ended) continue;
    const aSide = w.attackers.includes(A.faction) ? 'a' : w.defenders.includes(A.faction) ? 'd' : null;
    const dSide = D.faction >= 0 ? (w.attackers.includes(D.faction) ? 'a' : w.defenders.includes(D.faction) ? 'd' : null) : null;
    if (aSide && dSide && aSide !== dSide) {
      const k = (killed[A.faction] ?? 0) + (killed[D.faction] ?? 0);
      w.battles.push({ day: state.day, prov: p.id, winner: W.faction, loser: L.faction, killed: k });
      if (w.battles.length > 40) w.battles.shift();
      for (const f of [A.faction, D.faction]) w.casualties[f] = (w.casualties[f] ?? 0) + (killed[f] ?? 0) + (captured[f] ?? 0);
    }
  }
  const wf = state.factions[W.faction];
  if (wf) {
    const n = (modData(wf, 'victories', state.day)?.n ?? 0) + 1;
    addModifier(wf, 'victories', state.day + 240, { n: Math.min(5, n) });
    wf.prestige = clamp(wf.prestige + (decisive ? 3 : 1), 0, 100);
  }
  const lf = state.factions[L.faction];
  if (lf) {
    lf.prestige = clamp(lf.prestige - (decisive ? 3 : 1), 0, 100);
    lf.groups.soldiers.loyalty = clamp(lf.groups.soldiers.loyalty - 2, 0, 100);
  }
  const ev = addEvent(
    state,
    'battle',
    [A.faction, D.faction].filter((x) => x >= 0),
    'public',
    {
      prov: p.id,
      att: A.faction,
      def: D.faction,
      winner: W.faction,
      menA: Math.round(A.initial),
      menD: Math.round(D.initial),
      killedA: killed[A.faction] ?? 0,
      killedD: killed[D.faction] ?? 0,
      capturedA: captured[A.faction] ?? 0,
      capturedD: captured[D.faction] ?? 0,
      ambush,
      decisive,
      assault: !!opts.assault,
      fates,
      cmdA: att[0]?.commander ?? -1,
      cmdD: def[0]?.commander ?? -1,
    },
    { important: A.initial + D.initial > 6000 },
  );
  transient(state).battles.push(ev.id);
  return res;
}

export function killCharacter(state: GameState, c: GameState['characters'][number], cause: string) {
  if (!c.alive) return;
  c.alive = false;
  c.died = state.day;
  c.deathCause = cause;
  if (c.armyId !== undefined) {
    const a = state.armies.find((x) => x.id === c.armyId);
    if (a && a.commander === c.id) a.commander = -1;
  }
  for (const f of state.factions) for (const port of Object.keys(f.council) as (keyof Faction['council'])[]) if (f.council[port] === c.id) f.council[port] = -1;
  if (c.spouse >= 0 && state.characters[c.spouse]) state.characters[c.spouse].spouse = -1;
  (state.transient ??= { capitalLost: [], capitalRevolution: [], battles: [] });
  // ruler deaths are handled by succession in characters.ts (it checks for dead rulers each turn)
}

function retreatTarget(state: GameState, a: Army, from: Province, enemy: number): number {
  const opts = from.neighbors
    .map((n) => state.provinces[n])
    .filter((q) => q.terrain !== 'sea' && (q.controller === a.faction || (q.controller >= 0 && alliesOf(state, a.faction).includes(q.controller))))
    .filter((q) => !state.armies.some((x) => x.location === q.id && hostile(state, x.faction, a.faction)));
  if (!opts.length) return -1;
  opts.sort((x, y) => (y.controller === a.faction ? 1 : 0) - (x.controller === a.faction ? 1 : 0) || y.buildings.walls - x.buildings.walls);
  void enemy;
  return opts[0].id;
}

function resolveBattlesAt(state: GameState, rng: Rng, p: Province) {
  const here = state.armies.filter((a) => a.location === p.id && armySize(a) > 0);
  if (here.length < 2) return;
  // group by faction; find first hostile pair
  const factions = [...new Set(here.map((a) => a.faction))];
  for (let i = 0; i < factions.length; i++)
    for (let j = i + 1; j < factions.length; j++) {
      const fa = factions[i];
      const fb = factions[j];
      if (!hostile(state, fa, fb)) continue;
      // coalitions: allies of each side present here join
      const sideA = here.filter((a) => a.faction === fa || (!hostile(state, a.faction, fa) && hostile(state, a.faction, fb) && a.faction !== fb));
      const sideB = here.filter((a) => a.faction === fb || (!hostile(state, a.faction, fb) && hostile(state, a.faction, fa) && a.faction !== fa));
      if (!sideA.length || !sideB.length) continue;
      // the side controlling the province defends
      const aIsDef = p.controller === fa || (p.controller >= 0 && !hostile(state, p.controller, fa) && hostile(state, p.controller, fb));
      const att = aIsDef ? sideB : sideA;
      const def = aIsDef ? sideA : sideB;
      const res = fightBattle(state, rng, p, att, def);
      const losers = res.attackerWon ? def : att;
      for (const a of losers) {
        const to = retreatTarget(state, a, p, res.winner);
        if (to < 0) {
          // trapped: the remnants surrender
          const n = armySize(a) + a.wounded;
          const wf = state.factions[res.winner];
          if (wf) wf.prisoners[a.faction] = (wf.prisoners[a.faction] ?? 0) + n;
          a.units = emptyUnits();
          a.wounded = 0;
          addEvent(state, 'army.surrendered', [a.faction, res.winner], 'public', { army: a.name, faction: a.faction, prov: p.id, n });
        } else {
          a.location = to;
          a.path = [];
          a.moveDays = 0;
        }
      }
      return resolveBattlesAt(state, rng, p);
    }
}

export function movementStep(state: GameState, rng: Rng, dt: number) {
  const subSteps = Math.max(1, Math.round(3 * dt));
  const subDays = (30 * dt) / subSteps;
  for (let s = 0; s < subSteps; s++) {
    const order = [...state.armies].sort((a, b) => a.id - b.id);
    for (const a of order) {
      if (!a.path.length || armySize(a) === 0) continue;
      a.moveDays += subDays;
      while (a.path.length) {
        const next = state.provinces[a.path[0]];
        if (!hasAccess(state, a.faction, next) && next.terrain !== 'sea') {
          a.path = [];
          a.moveDays = 0;
          break;
        }
        const cost = next.terrain === 'sea' ? 3 : stepDays(state, a, next);
        if (a.moveDays < cost) break;
        a.moveDays -= cost;
        a.location = next.id;
        a.path.shift();
        a.fatigue = clamp(a.fatigue + 0.04, 0, 1);
        // stop at enemy armies or enemy-held walls
        const enemyHere = state.armies.some((x) => x.location === next.id && hostile(state, x.faction, a.faction) && armySize(x) > 0);
        const enemyWalls = next.controller >= 0 && hostile(state, next.controller, a.faction) && next.buildings.walls > 0;
        if (enemyHere || enemyWalls) {
          a.path = [];
          a.moveDays = 0;
          break;
        }
      }
      if (!a.path.length) a.moveDays = 0;
    }
    // battles
    const locs = [...new Set(state.armies.map((a) => a.location))].sort((x, y) => x - y);
    for (const l of locs) resolveBattlesAt(state, rng, state.provinces[l]);
  }
  state.armies = state.armies.filter((a) => armySize(a) > 0 || a.wounded > 0);
}

/** Sieges and occupation of enemy-held land by armies standing in it. */
export function siegeStep(state: GameState, rng: Rng, dt: number) {
  for (const p of state.provinces) {
    if (p.terrain === 'sea') continue;
    if (p.owner < 0) {
      // ungoverned land is pacified by an army that stays long enough
      const present = state.armies.filter((a) => a.location === p.id && armySize(a) >= 500 && state.factions[a.faction]?.alive);
      if (!present.length || p.rebels) continue;
      const lead = present.sort((a, b) => armySize(b) - armySize(a))[0];
      if (p.controller !== lead.faction) {
        p.controller = lead.faction;
        p.occupiedSince = state.day;
      } else if (state.day - (p.occupiedSince ?? state.day) >= 30) {
        transferProvince(state, p, lead.faction);
        if (!p.cores.includes(lead.faction)) p.cores.push(lead.faction);
        addEvent(state, 'annexation', [lead.faction], 'public', { prov: p.id, by: lead.faction });
      }
      continue;
    }
    const ctrl = p.controller;
    const present = state.armies.filter((a) => a.location === p.id && armySize(a) > 0);
    const besiegers = present.filter((a) => ctrl < 0 ? false : hostile(state, a.faction, ctrl));
    const defenders = present.filter((a) => a.faction === ctrl || (ctrl >= 0 && !hostile(state, a.faction, ctrl) && besiegers.some((b) => hostile(state, b.faction, a.faction))));
    if (!besiegers.length || defenders.length) {
      if (p.siege && !besiegers.length) {
        addEvent(state, 'siege.lifted', [p.siege.by, ctrl], 'public', { prov: p.id, by: p.siege.by });
        p.siege = undefined;
      }
      continue;
    }
    const lead = besiegers.sort((a, b) => armySize(b) - armySize(a))[0];
    const men = besiegers.reduce((x, a) => x + armySize(a), 0);
    const siegeUnits = besiegers.reduce((x, a) => x + a.units.siege, 0);
    const walls = p.buildings.walls;
    if (walls === 0) {
      occupy(state, p, lead.faction);
      continue;
    }
    if (!p.siege || p.siege.by !== lead.faction) {
      const f = ctrl >= 0 ? state.factions[ctrl] : undefined;
      p.siege = { by: lead.faction, armyId: lead.id, progress: 0, garrisonSupply: 2 + p.buildings.granary * 1.5 + walls * 0.6 + Math.min(4, p.food / Math.max(1, popTotal(p)) * 0.8) + (f && p.id === f.capital ? 2 : 0), startDay: state.day };
      addEvent(state, 'siege.start', [lead.faction, ctrl], 'public', { prov: p.id, by: lead.faction, men });
    }
    const sg = p.siege;
    if (lead.stance === 'assault') {
      const garrison = Math.round(walls * 350 + popTotal(p) * 0.003);
      const res = fightBattle(state, rng, p, besiegers, [], { garrison, assault: true });
      lead.stance = 'siege';
      if (res.attackerWon && res.decisive) {
        occupy(state, p, lead.faction, true);
        continue;
      }
      sg.progress = Math.max(0, sg.progress - 5);
      continue;
    }
    let prog = (5 + siegeUnits / 35 + men / 3000) / (1 + walls * 0.75);
    sg.garrisonSupply -= dt;
    if (sg.garrisonSupply <= 0) prog += 22;
    sg.progress += prog * dt * rng.range(0.7, 1.3);
    // siege camps breed sickness
    for (const a of besiegers) {
      const lost = shrinkArmy(a, Math.round(armySize(a) * 0.012 * dt));
      state.demo.starved += lost;
      a.fatigue = clamp(a.fatigue + 0.03 * dt, 0, 1);
    }
    p.devastation = clamp(p.devastation + 0.03 * dt, 0, 1);
    if (sg.progress >= 100) occupy(state, p, lead.faction, false, true);
  }
}

export function occupy(state: GameState, p: Province, by: number, stormed = false, starved = false) {
  const prev = p.controller;
  p.controller = by;
  p.siege = undefined;
  p.occupiedSince = state.day;
  p.devastation = clamp(p.devastation + (stormed ? 0.3 : 0.12), 0, 1);
  p.unrest = clamp(p.unrest + 20, 0, 100);
  // loot flows from the province's wealth into the occupier's treasury
  const f = state.factions[by];
  if (f) {
    const loot = Math.round(p.trade * 2 + popTotal(p) * 0.004 * (stormed ? 2 : 1));
    if (loot > 0 && by !== p.owner) {
      credit(f, 'loot', loot);
      p.prosperity = clamp(p.prosperity - 0.15, 0.02, 1);
    }
    f.aggressiveExpansion = clamp(f.aggressiveExpansion + 2, 0, 100);
  }
  if (stormed) {
    // a sack kills townsfolk
    const before = popTotal(p);
    p.pop.artisans = Math.round(p.pop.artisans * 0.93);
    p.pop.merchants = Math.round(p.pop.merchants * 0.9);
    p.pop.farmers = Math.round(p.pop.farmers * 0.97);
    state.demo.killed += before - popTotal(p);
  }
  // if the owner liberates its own province, it's no longer occupied
  if (by === p.owner) p.occupiedSince = undefined;
  const ownerF = p.owner >= 0 ? state.factions[p.owner] : undefined;
  const isCapital = ownerF && ownerF.capital === p.id && by !== p.owner;
  addEvent(state, isCapital ? 'capital.fallen' : 'occupation', [by, prev].filter((x) => x >= 0), 'public', { prov: p.id, by, from: prev, stormed, starved, owner: p.owner }, { important: !!isCapital, cinematic: isCapital ? 'capitalFall' : undefined });
  if (isCapital && ownerF) {
    ownerF.legitimacy = clamp(ownerF.legitimacy - 15, 0, 100);
    ownerF.prestige = clamp(ownerF.prestige - 15, 0, 100);
    transient(state).capitalLost.push(ownerF.id);
  }
}

/** Morale, training, fatigue, equipment, wounded, desertion, attrition, mutiny. */
export function armyUpkeepStep(state: GameState, rng: Rng, dt: number) {
  const season = seasonOf(state.day);
  for (const a of state.armies) {
    const f = state.factions[a.faction];
    if (!f) continue;
    const p = state.provinces[a.location];
    const n = armySize(a);
    const moving = a.path.length > 0;
    // attrition
    let att = TERRAIN[p.terrain].attrition;
    if (season === 'winter' && (p.terrain === 'mountains' || p.terrain === 'hills')) att *= 2.2;
    if (season === 'summer' && p.terrain === 'desert') att *= 2;
    if (p.controller !== a.faction) att *= 1.6;
    if (a.supply < 0.3) att *= 2;
    if (!a.mobilized && p.controller === a.faction) att *= 0.3;
    att += p.disease * 0.08;
    const lost = shrinkArmy(a, Math.round(n * att * dt));
    state.demo.starved += lost;
    // wounded recover or die
    const back = Math.round(a.wounded * 0.35 * dt);
    const died = Math.round(a.wounded * 0.08 * dt);
    a.wounded = Math.max(0, a.wounded - back - died);
    state.demo.killed += died;
    if (back > 0) {
      const tot = armySize(a);
      if (tot > 0) for (const u of UNIT_TYPES) a.units[u] += Math.floor((back * a.units[u]) / tot);
      // the remainder (from rounding down) joins the infantry: men are neither created nor lost
      a.units.infantry += back - (armySize(a) - tot);
    }
    // desertion: unpaid or demoralised soldiers walk home and become farmers again
    let desertShare = 0;
    if (a.arrears > 0.5) desertShare += 0.02 * Math.min(4, a.arrears);
    if (a.morale < 0.3) desertShare += 0.015;
    if (a.supply <= 0.05) desertShare += 0.02;
    if (desertShare > 0) {
      const d = shrinkArmy(a, Math.round(armySize(a) * desertShare * dt));
      const home = state.provinces[a.homeProvince];
      if (home && home.owner === a.faction) home.pop.farmers += d;
      else state.demo.starved += d;
      if (d > 400) addEvent(state, 'army.desertion', [a.faction], [a.faction], { army: a.name, n: d, arrears: a.arrears });
    }
    // morale & loyalty drift
    const vict = modData(f, 'victories', state.day)?.n ?? 0;
    const mT = clamp(0.62 + 0.1 * (f.spending.militaryPay - 1) - 0.08 * Math.min(4, a.arrears) + 0.03 * vict - f.warExhaustion * 0.003 + (a.supply < 0.3 ? -0.15 : 0), 0.1, 0.95);
    a.morale = clamp(approach(a.morale, mT, (moving ? 0.08 : 0.18) * dt), 0, 1);
    const cmd = charById(state, a.commander);
    const lT = clamp(0.55 + (f.groups.soldiers.loyalty - 50) * 0.006 - 0.1 * Math.min(4, a.arrears) + (cmd ? (cmd.loyalty - 50) * 0.004 : 0) + (f.legitimacy - 50) * 0.003, 0, 1);
    a.loyalty = clamp(approach(a.loyalty, lT, 0.1 * dt), 0, 1);
    // training & equipment
    const barracks = p.controller === a.faction ? p.buildings.barracks : 0;
    let tT = a.mobilized ? 0.62 : 0.5;
    tT += 0.08 * barracks;
    if (modData(f, 'drill_' + a.id, state.day)) tT += 0.2;
    a.training = clamp(approach(a.training, tT, 0.05 * dt), 0, 1);
    const workshops = state.provinces.reduce((x, q) => x + (q.owner === f.id ? q.buildings.workshop : 0), 0);
    const eT = clamp(0.55 + workshops * 0.03 + (f.spending.militaryPay - 1) * 0.1 - (a.arrears > 1 ? 0.1 : 0), 0.2, 0.95);
    a.equipment = clamp(approach(a.equipment, eT, 0.04 * dt), 0, 1);
    a.fatigue = clamp(a.fatigue - (moving ? 0.05 : 0.3) * dt, 0, 1);
    a.readiness = clamp(approach(a.readiness, a.mobilized ? 1 : 0.35, 0.3 * dt), 0, 1);
    // mutiny
    if (a.loyalty < 0.2 && a.arrears > 2 && armySize(a) > 500 && rng.chance(0.25 * dt)) {
      const half = shrinkArmy(a, Math.round(armySize(a) * 0.5));
      const home = state.provinces[a.homeProvince];
      if (home && home.owner === a.faction) home.pop.farmers += half;
      else state.demo.starved += half;
      a.stance = 'hold';
      a.path = [];
      f.groups.soldiers.loyalty = clamp(f.groups.soldiers.loyalty - 10, 0, 100);
      f.legitimacy = clamp(f.legitimacy - 5, 0, 100);
      addEvent(state, 'army.mutiny', [f.id], 'public', { army: a.name, prov: a.location, n: half }, { important: true });
      if (cmd && cmd.pers.ambition > 0.55) {
        cmd.loyalty = Math.min(cmd.loyalty, 20);
        (state.transient ??= { capitalLost: [], capitalRevolution: [], battles: [] });
        startPlotIfNone(state, cmd.id, f.id, 'coup');
      }
    }
  }
  state.armies = state.armies.filter((a) => armySize(a) > 0 || a.wounded > 0);
  // fleets
  for (const f of state.factions) {
    if (f.fleet.ships <= 0) continue;
    f.fleet.morale = clamp(approach(f.fleet.morale, 0.7, 0.1 * dt), 0, 1);
  }
}

export function startPlotIfNone(state: GameState, leader: number, faction: number, kind: GameState['plots'][number]['kind']) {
  if (state.plots.some((p) => p.leader === leader)) return;
  state.plots.push({ id: nextId(state), kind, faction, leader, members: [], target: state.factions[faction].ruler, backer: -1, progress: 10, start: state.day, discovered: [], warnings: 0 });
}

/** Naval: blockades of enemy ports and fleet clashes. */
export function navalStep(state: GameState, rng: Rng, dt: number) {
  for (const f of state.factions) {
    if (!f.alive || f.fleet.ships < 3) continue;
    for (const e of enemiesOf(state, f.id)) {
      const ef = state.factions[e];
      if (!ef) continue;
      const ports = state.provinces.filter((p) => p.owner === e && p.coastal && p.buildings.port > 0);
      if (!ports.length) continue;
      if (f.fleet.ships > ef.fleet.ships * 1.3) {
        addModifier(ef, 'blockade', state.day + 30);
        for (const p of ports) p.prosperity = clamp(p.prosperity - 0.01 * dt, 0.02, 1);
      }
      if (ef.fleet.ships >= 3 && rng.chance(0.15 * dt)) {
        // a sea battle
        const pa = f.fleet.ships * (0.5 + f.fleet.morale) * rng.range(0.7, 1.3);
        const pb = ef.fleet.ships * (0.5 + ef.fleet.morale) * rng.range(0.7, 1.3);
        const lossA = Math.min(f.fleet.ships, Math.round(pb * 0.18));
        const lossB = Math.min(ef.fleet.ships, Math.round(pa * 0.18));
        f.fleet.ships -= lossA;
        ef.fleet.ships -= lossB;
        const sailorsKilled = (lossA + lossB) * 60;
        state.demo.killed += sailorsKilled;
        const winner = pa > pb ? f.id : e;
        addEvent(state, 'navalBattle', [f.id, e], 'public', { a: f.id, b: e, lossA, lossB, winner });
      }
    }
  }
}

/** War score, exhaustion contribution and automatic war ends. */
export function warScoreStep(state: GameState) {
  for (const w of state.wars) {
    if (w.ended) continue;
    const val = (p: Province) => popTotal(p) / 10000 + (state.factions[p.owner]?.capital === p.id ? 25 : 0) + p.buildings.walls * 2;
    let aTotal = 0;
    let dTotal = 0;
    let aLost = 0;
    let dLost = 0;
    for (const p of state.provinces) {
      if (p.owner < 0) continue;
      if (w.attackers.includes(p.owner)) {
        aTotal += val(p);
        if (w.defenders.includes(p.controller)) aLost += val(p);
      } else if (w.defenders.includes(p.owner)) {
        dTotal += val(p);
        if (w.attackers.includes(p.controller)) dLost += val(p);
      }
    }
    const occ = (dLost / Math.max(1, dTotal) - aLost / Math.max(1, aTotal)) * 80;
    let battles = 0;
    for (const b of w.battles) battles += (w.attackers.includes(b.winner) ? 1 : -1) * Math.min(8, 1 + b.killed / 1500);
    battles = clamp(battles, -40, 40);
    let goal = 0;
    for (const gp of w.goal.provinces) if (w.attackers.includes(state.provinces[gp].controller)) goal += 12;
    goal = Math.min(30, goal);
    const months = (state.day - w.start) / 30;
    const ticking = goal > 0 ? Math.min(15, months * 0.5) : -Math.min(20, months * 0.6);
    w.score = clamp(Math.round(occ + battles + goal + ticking), -100, 100);
  }
}

export function warOf(state: GameState, a: number, b: number): War | undefined {
  return state.wars.find((w) => !w.ended && ((w.attackers.includes(a) && w.defenders.includes(b)) || (w.attackers.includes(b) && w.defenders.includes(a))));
}

export { transferProvince, warsOf };
void DIFFICULTY;
void addMemory;
