// International politics: opinion & trust dynamics, proposals and how rulers
// judge them, wars and their allies, peace treaties, coalitions.

import { DAYS_PER_YEAR, DIFFICULTY, FOREVER } from './constants';
import { credit, pay, transferGold } from './ledger';
import { hashNormal } from './rng';
import type { Rng } from './rng';
import type { Faction, GameState, PeaceTerms, Proposal, Treaty, TreatyType, War, WarGoal } from './types';
import {
  addEvent, addMemory, alliesOf, armiesOf, armySize, charById, clamp, approach, defendersOf, enemiesOf, factionPop,
  hasTreaty, isAtWar, neighborsOfFaction, nextId, popTotal, seatOfFaction, treatiesOf, warsOf, debtOf, treatyIndex, warIndex,
} from './util';
import { armyQuality, warOf } from './military';
import { transferProvince } from './society';
import { creditworthiness } from './economy';

export function militaryPower(state: GameState, fid: number): number {
  let p = 0;
  for (const a of armiesOf(state, fid)) p += armySize(a) * armyQuality(state, a);
  const f = state.factions[fid];
  if (f) p += f.manpower * 0.15 + f.fleet.ships * 20;
  return p;
}

/** What `observer` believes about `target`'s strength (fog of war applies). */
export function perceivedPower(state: GameState, observer: number, target: number): number {
  const truth = militaryPower(state, target);
  const intel = state.factions[observer]?.intel[target] ?? 0.2;
  const fog = DIFFICULTY[state.settings.difficulty].fog;
  const month = Math.floor(state.day / 30);
  const noise = hashNormal(state.seed, 'pp', observer, target, month) * (1 - intel) * 0.45 * fog;
  return Math.max(0, truth * (1 + noise));
}

export function coalitionPower(state: GameState, observer: number, fid: number, includeDefenders = true): number {
  let p = perceivedPower(state, observer, fid);
  if (includeDefenders) for (const d of defendersOf(state, fid)) if (d !== observer) p += perceivedPower(state, observer, d) * 0.6;
  return p;
}

function memorySum(mem: { day: number; weight: number; decay: number }[], day: number): number {
  let s = 0;
  for (const m of mem) s += m.weight * Math.pow(1 - m.decay, Math.max(0, (day - m.day) / DAYS_PER_YEAR));
  return s;
}

export function opinionStep(state: GameState, dt: number) {
  const nb = new Map<number, Set<number>>();
  for (const f of state.factions) if (f.alive) nb.set(f.id, new Set(neighborsOfFaction(state, f.id)));
  const has = treatyIndex(state);
  const wars = warIndex(state);
  const tributaryOf = new Set(state.treaties.filter((x) => x.type === 'tributary' && x.until > state.day).map((x) => `${x.b}|${x.a}`));
  for (const f of state.factions) {
    if (!f.alive) continue;
    const myEnemies = wars.get(f.id) ?? new Set<number>();
    for (const o of state.factions) {
      if (o.id === f.id || !o.alive) continue;
      const rel = f.relations[o.id];
      let t = memorySum(rel.memories, state.day);
      if (nb.get(f.id)?.has(o.id)) t -= 6;
      t += f.faith === o.faith ? 6 : -6;
      if (f.culture === o.culture) t += 4;
      if (myEnemies.has(o.id)) t -= 55;
      const theirEnemies = wars.get(o.id);
      if (theirEnemies) for (const e of theirEnemies) if (myEnemies.has(e)) t += 10;
      if (has(f.id, o.id, 'alliance') || has(f.id, o.id, 'union') || has(f.id, o.id, 'federation')) t += 25;
      else if (has(f.id, o.id, 'defensive')) t += 15;
      if (has(f.id, o.id, 'trade')) t += 8;
      if (has(f.id, o.id, 'marriage')) t += 12;
      if (tributaryOf.has(`${f.id}|${o.id}`)) t -= 12;
      t -= o.aggressiveExpansion * 0.45;
      let theirClaims = 0;
      for (const p of o.relations[f.id].claimProvinces) if (state.provinces[p].owner === f.id) theirClaims++;
      t -= theirClaims * 10;
      if (rel.envoyUntil > state.day) t += 12;
      rel.opinion = clamp(approach(rel.opinion, t, 0.08 * dt), -100, 100);
      let betrayals = 0;
      for (const m of rel.memories) if (m.kind === 'betrayal' || m.kind === 'brokePromise' || m.kind === 'default') betrayals++;
      rel.trust = clamp(approach(rel.trust, 50 - betrayals * 15 + (has(f.id, o.id, 'alliance') ? 15 : 0), 0.03 * dt), 0, 100);
      if (rel.memories.length > 12) rel.memories = rel.memories.filter((m) => Math.abs(m.weight * Math.pow(1 - m.decay, (state.day - m.day) / DAYS_PER_YEAR)) > 1);
    }
  }
}

export function addTreaty(state: GameState, type: TreatyType, a: number, b: number, opts: { secret?: boolean; until?: number; terms?: Treaty['terms'] } = {}): Treaty {
  const t: Treaty = { id: nextId(state), type, a, b, secret: !!opts.secret, since: state.day, until: opts.until ?? FOREVER, terms: opts.terms };
  state.treaties.push(t);
  return t;
}

export function endTreaty(state: GameState, t: Treaty, breaker = -1) {
  t.until = state.day;
  if (breaker >= 0) {
    const victim = breaker === t.a ? t.b : t.a;
    const v = state.factions[victim];
    if (v) {
      addMemory(v.relations[breaker], state.day, 'betrayal', t.type === 'alliance' || t.type === 'union' ? -45 : -25, 0.06, 'نقض معاهدة');
      v.relations[breaker].trust = clamp(v.relations[breaker].trust - 30, 0, 100);
    }
    // the world notices broken words
    for (const o of state.factions) if (o.alive && o.id !== breaker && o.id !== victim) addMemory(o.relations[breaker], state.day, 'untrustworthy', -6, 0.2);
    const bf = state.factions[breaker];
    if (bf) bf.prestige = clamp(bf.prestige - 5, 0, 100);
  }
}

// ---------------------------------------------------------------- war

export function declareWar(state: GameState, rng: Rng, attacker: number, target: number, goalKind: WarGoal['kind'], provinces: number[] = []): War | { error: string } {
  const A = state.factions[attacker];
  const D = state.factions[target];
  if (!A?.alive || !D?.alive) return { error: 'المملكة المستهدفة لم تعد قائمة' };
  if (attacker === target) return { error: 'لا يمكن إعلان الحرب على النفس' };
  if (isAtWar(state, attacker, target)) return { error: 'الحرب قائمة بالفعل' };
  // treaties that are broken by this declaration
  for (const t of treatiesOf(state, attacker)) {
    const other = t.a === attacker ? t.b : t.a;
    if (other !== target) continue;
    if (['alliance', 'defensive', 'nonaggression', 'trade', 'union', 'federation', 'jointCommand', 'secretPact', 'marriage'].includes(t.type)) endTreaty(state, t, attacker);
    if (t.type === 'tributary') endTreaty(state, t, -1);
  }
  const truceBroken = A.relations[target].truceUntil > state.day;
  if (truceBroken) {
    addMemory(D.relations[attacker], state.day, 'brokePromise', -30, 0.08, 'خرق الهدنة');
    A.legitimacy = clamp(A.legitimacy - 8, 0, 100);
  }
  const claimed = provinces.length ? provinces : A.relations[target].claimProvinces.filter((p) => state.provinces[p].owner === target);
  const hasCB = claimed.length > 0 || goalKind === 'restore' || goalKind === 'independence';
  if (!hasCB) {
    A.legitimacy = clamp(A.legitimacy - 5, 0, 100);
    for (const o of state.factions) if (o.alive && o.id !== attacker) addMemory(o.relations[attacker], state.day, 'aggression', -8, 0.25);
  }
  A.aggressiveExpansion = clamp(A.aggressiveExpansion + (hasCB ? 8 : 18), 0, 100);
  let goalProv = provinces.length ? provinces : claimed;
  if (!goalProv.length && goalKind === 'conquest') {
    const border = state.provinces.filter((p) => p.owner === target && p.neighbors.some((n) => state.provinces[n].owner === attacker) && p.id !== D.capital);
    goalProv = border.slice(0, 1).map((p) => p.id);
  }
  const war: War = {
    id: nextId(state),
    name: `حرب ${A.short} و${D.short}`,
    attackers: [attacker],
    defenders: [target],
    goal: { kind: goalKind, provinces: goalProv },
    start: state.day,
    score: 0,
    battles: [],
    casualties: {},
  };
  state.wars.push(war);
  state.stats.wars++;
  addMemory(D.relations[attacker], state.day, 'war', -30, 0.15, 'إعلان حرب');
  addEvent(state, 'war.declared', [attacker, target], 'public', { war: war.id, attacker, target, goal: goalKind, provinces: goalProv, truceBroken, cb: hasCB }, { important: true, cinematic: seatOfFaction(state, attacker) || seatOfFaction(state, target) ? 'warDeclaration' : undefined });
  // the defender's friends are called
  for (const ally of defendersOf(state, target)) {
    if (ally === attacker || war.defenders.includes(ally) || war.attackers.includes(ally)) continue;
    callToArms(state, rng, war, ally, 'defenders');
  }
  // the attacker's allies may join an offensive war
  for (const ally of alliesOf(state, attacker)) {
    if (ally === target || war.defenders.includes(ally) || war.attackers.includes(ally)) continue;
    callToArms(state, rng, war, ally, 'attackers');
  }
  return war;
}

export function callToArms(state: GameState, rng: Rng, war: War, ally: number, side: 'attackers' | 'defenders') {
  const af = state.factions[ally];
  if (!af?.alive || af.status === 'exile') return;
  const principal = side === 'defenders' ? war.defenders[0] : war.attackers[0];
  const enemy = side === 'defenders' ? war.attackers[0] : war.defenders[0];
  const seat = seatOfFaction(state, ally);
  if (seat && !state.players[seat].ai) {
    // a human ally decides through a decision card
    state.decisions.push({
      id: nextId(state),
      faction: ally,
      template: 'callToArms',
      title: 'نداء الحلفاء',
      body: '',
      options: [
        { id: 'honor', label: 'الوفاء بالعهد ودخول الحرب', desc: 'ندخل الحرب إلى جانب الحليف' },
        { id: 'refuse', label: 'الاعتذار عن المشاركة', desc: 'نحفظ رجالنا ومالنا، ويُنقض الحلف' },
      ],
      created: state.day,
      expires: state.day + 30,
      data: { war: war.id, side, principal, enemy },
      urgent: true,
    });
    return;
  }
  const opP = af.relations[principal].opinion;
  const opE = af.relations[enemy].opinion;
  const pp = perceivedPower(state, ally, enemy);
  const mine = militaryPower(state, ally) + perceivedPower(state, ally, principal);
  let honor = 0.35 + af.ai.honor * 0.5 + (opP - opE) * 0.004 + (mine > pp ? 0.15 : -0.15) - af.warExhaustion * 0.004 - warsOf(state, ally).length * 0.15;
  if (side === 'attackers') honor -= 0.15;
  if (rng.chance(clamp(honor, 0.05, 0.95))) joinWar(state, war, ally, side);
  else refuseCall(state, war, ally, principal);
}

export function joinWar(state: GameState, war: War, ally: number, side: 'attackers' | 'defenders') {
  if (war.attackers.includes(ally) || war.defenders.includes(ally)) return;
  war[side].push(ally);
  addEvent(state, 'war.joined', [ally, ...war.attackers, ...war.defenders], 'public', { war: war.id, ally, side });
}

export function refuseCall(state: GameState, war: War, ally: number, principal: number) {
  const pf = state.factions[principal];
  addMemory(pf.relations[ally], state.day, 'brokePromise', -40, 0.08, 'خذلان الحليف');
  pf.relations[ally].trust = clamp(pf.relations[ally].trust - 35, 0, 100);
  for (const t of state.treaties) {
    if (t.until <= state.day) continue;
    if (((t.a === ally && t.b === principal) || (t.b === ally && t.a === principal)) && (t.type === 'alliance' || t.type === 'defensive')) t.until = state.day;
  }
  addEvent(state, 'war.refused', [ally, principal], 'public', { war: war.id, ally, principal }, { important: !!seatOfFaction(state, principal) });
}

export function endWar(state: GameState, war: War, outcome: string) {
  war.ended = state.day;
  war.outcome = outcome;
  for (const a of war.attackers)
    for (const d of war.defenders) {
      const fa = state.factions[a];
      const fd = state.factions[d];
      if (!fa || !fd) continue;
      const truce = state.day + 5 * DAYS_PER_YEAR;
      fa.relations[d].truceUntil = truce;
      fd.relations[a].truceUntil = truce;
    }
  // occupied provinces return to their owners unless ceded
  for (const p of state.provinces) {
    if (p.owner < 0 || p.controller === p.owner) continue;
    const ownerIn = war.attackers.includes(p.owner) || war.defenders.includes(p.owner);
    const ctrlIn = war.attackers.includes(p.controller) || war.defenders.includes(p.controller);
    if (ownerIn && ctrlIn && !isAtWar(state, p.owner, p.controller)) {
      p.controller = p.owner;
      p.occupiedSince = undefined;
      p.siege = undefined;
    }
  }
  // armies standing in former enemy land go home
  for (const a of state.armies) {
    const p = state.provinces[a.location];
    if (p.controller >= 0 && p.controller !== a.faction && !isAtWar(state, a.faction, p.controller) && !hasTreaty(state, a.faction, p.controller, 'alliance') && !hasTreaty(state, a.faction, p.controller, 'union')) {
      const f = state.factions[a.faction];
      if (f && f.capital >= 0) {
        a.location = f.capital;
        a.path = [];
      }
    }
  }
  // prisoners are exchanged
  const all = [...war.attackers, ...war.defenders];
  for (const x of all)
    for (const y of all) {
      const fx = state.factions[x];
      const n = fx?.prisoners[y] ?? 0;
      if (n > 0) {
        const fy = state.factions[y];
        const home = fy && fy.alive ? state.provinces[fy.capital] : undefined;
        if (home) home.pop.farmers += n;
        else state.demo.starved += n;
        delete fx.prisoners[y];
      }
    }
  addEvent(state, 'war.ended', all, 'public', { war: war.id, outcome, name: war.name, attackers: war.attackers, defenders: war.defenders, score: war.score }, { important: true });
}

export function applyPeace(state: GameState, war: War, winner: number, loser: number, terms: PeaceTerms) {
  const W = state.factions[winner];
  const L = state.factions[loser];
  for (const pid of terms.cede) {
    const p = state.provinces[pid];
    if (p.owner !== loser) continue;
    transferProvince(state, p, winner);
    if (!p.cores.includes(winner)) p.cores.push(winner);
    addMemory(L.relations[winner], state.day, 'lostProvince', -25, 0.04, p.name);
    L.relations[winner].claimProvinces.push(p.id);
    W.aggressiveExpansion = clamp(W.aggressiveExpansion + 10, 0, 100);
  }
  if (terms.reparations > 0) {
    const paid = transferGold(L, W, terms.reparations, 'reparations', 'reparations');
    if (paid < terms.reparations) terms.tribute += Math.round((terms.reparations - paid) / 24);
  }
  if (terms.tribute > 0 || terms.tributary) {
    addTreaty(state, 'tributary', winner, loser, { until: terms.tributary ? FOREVER : state.day + Math.max(12, terms.tributeMonths) * 30, terms: { tribute: Math.max(terms.tribute, terms.tributary ? 60 : 0), note: 'شروط الصلح' } });
    if (terms.tributary) L.overlord = winner;
  }
  L.prestige = clamp(L.prestige - (terms.white ? 3 : 12), 0, 100);
  L.legitimacy = clamp(L.legitimacy - (terms.cede.length ? 8 : terms.white ? 0 : 4), 0, 100);
  W.prestige = clamp(W.prestige + (terms.white ? 2 : 10), 0, 100);
  if (state.factions[loser].capital >= 0 && state.provinces[L.capital].owner !== loser) {
    // capital ceded
    (state.transient ??= { capitalLost: [], capitalRevolution: [], battles: [] }).capitalLost.push(loser);
  }
  addEvent(state, 'peace', [winner, loser], 'public', { war: war.id, winner, loser, terms }, { important: true });
}

/** Default peace terms the winner of a war can reasonably extract. */
export function suggestTerms(state: GameState, war: War, winner: number, loser: number): PeaceTerms {
  const score = war.attackers.includes(winner) ? war.score : -war.score;
  const L = state.factions[loser];
  const owned = state.provinces.filter((p) => p.owner === loser);
  const capOccupied = state.provinces[L.capital]?.controller === winner;
  // total defeat: a small realm, or one whose capital has fallen, can be annexed outright
  if (score > 80 && (owned.length <= 3 || (capOccupied && owned.every((p) => p.controller !== loser || p.id === L.capital)))) {
    return { cede: owned.map((p) => p.id), reparations: 0, tribute: 0, tributeMonths: 0, white: false, tributary: false };
  }
  const occupied = owned.filter((p) => p.controller === winner && (p.id !== L.capital || score > 90));
  const cede = score > 30 ? occupied.filter((p) => war.goal.provinces.includes(p.id) || score > 60).slice(0, score > 70 ? 3 : 1).map((p) => p.id) : [];
  return {
    cede,
    reparations: score > 20 ? Math.round(Math.min(L.treasury * 0.5, factionPop(state, loser) * 0.006)) : 0,
    tribute: score > 50 && !cede.length ? Math.round(factionPop(state, loser) * 0.00012) : 0,
    tributeMonths: 60,
    white: score <= 20,
    tributary: score > 85 && factionPop(state, loser) < factionPop(state, winner) * 0.4,
  };
}

// ---------------------------------------------------------------- proposals

export interface Verdict {
  accept: boolean;
  score: number;
  reason: string;
}

export function evaluateProposal(state: GameState, p: Proposal): Verdict {
  const me = state.factions[p.to];
  const them = state.factions[p.from];
  if (!me?.alive || !them?.alive) return { accept: false, score: -100, reason: 'gone' };
  const rel = me.relations[p.from];
  const op = rel.opinion;
  const trust = rel.trust;
  const myPower = militaryPower(state, me.id);
  const theirPower = perceivedPower(state, me.id, them.id);
  const sharedEnemies = enemiesOf(state, me.id).filter((e) => enemiesOf(state, them.id).includes(e)).length;
  // threats both face: strong neighbours with poor opinion
  const threats = state.factions.filter((t) => t.alive && t.id !== me.id && t.id !== them.id && me.relations[t.id].opinion < -10 && perceivedPower(state, me.id, t.id) > myPower * 0.9);
  const sharedThreat = threats.filter((t) => them.relations[t.id].opinion < 0).length;
  const theirWars = warsOf(state, them.id).length;
  let s = 0;
  let reason = '';
  switch (p.type) {
    case 'alliance':
      s = op * 0.6 + trust * 0.25 + sharedEnemies * 20 + sharedThreat * 12 + Math.min(20, (theirPower / Math.max(1, myPower)) * 8) - theirWars * 18 - them.aggressiveExpansion * 0.5 - 30 + me.ai.diplomacy * 10;
      reason = s > 0 ? 'مصالح مشتركة وثقة كافية' : theirWars ? 'لا نريد أن نُجرّ إلى حروبكم' : 'لم تنضج الثقة بيننا بعد';
      break;
    case 'defensive':
      s = op * 0.6 + trust * 0.25 + sharedThreat * 15 + Math.min(15, (theirPower / Math.max(1, myPower)) * 8) - theirWars * 12 - them.aggressiveExpansion * 0.5 - 18 + me.ai.diplomacy * 8;
      reason = s > 0 ? 'الدفاع المشترك يخدمنا' : 'التزام الدفاع عنكم ثقيل علينا';
      break;
    case 'trade':
      s = op * 0.5 + 12 + (me.government === 'mercantile' ? 15 : 0) - (rel.embargo ? 40 : 0) - (isAtWar(state, me.id, them.id) ? 100 : 0);
      reason = s > 0 ? 'التجارة تنفع الطرفين' : 'لا نرى مصلحة في فتح أسواقنا لكم الآن';
      break;
    case 'nonaggression':
    case 'secretPact':
      s = op * 0.5 + 10 + (theirPower > myPower ? 15 : -5) - (me.plan?.kind === 'prepareWar' && me.plan.target === them.id ? 60 : 0);
      reason = s > 0 ? 'السلام بيننا أنفع' : 'لا نقيّد أيدينا بعهود معكم';
      break;
    case 'peace': {
      const war = state.wars.find((w) => w.id === p.warId && !w.ended);
      if (!war) return { accept: false, score: -100, reason: 'لا حرب قائمة' };
      const iAmAtt = war.attackers.includes(me.id);
      const myScore = iAmAtt ? war.score : -war.score;
      const t = p.terms ?? { cede: [], reparations: 0, tribute: 0, tributeMonths: 0, white: true, tributary: false };
      // what is being asked of me vs given to me: `concedes` names who gives
      const iGive = p.concedes !== 'from';
      const sign = iGive ? 1 : -1;
      let cost = 0;
      for (const pid of t.cede) {
        const prov = state.provinces[pid];
        if (prov.owner === me.id) cost += 18 + popTotal(prov) / 15000 + (prov.id === me.capital ? 60 : 0);
        else if (prov.owner === them.id) cost -= 15 + popTotal(prov) / 15000;
      }
      cost += (sign * t.reparations) / Math.max(200, me.treasury + 500) * 20;
      cost += t.tribute > 0 ? sign * 14 : 0;
      cost += t.tributary ? sign * 45 : 0;
      s = -cost + -myScore * 0.6 + me.warExhaustion * 0.5 + (me.treasury < 300 ? 15 : 0) - me.ai.aggression * 10 + (warsOf(state, me.id).length > 1 ? 10 : 0);
      if (t.white) s += 5;
      reason = s > 0 ? 'آن أوان الصلح' : myScore > 0 ? 'الحرب تسير في صالحنا' : 'الشروط مجحفة';
      break;
    }
    case 'tributary':
      s = -40 + (theirPower / Math.max(1, myPower)) * 15 - me.prestige * 0.3 + (threats.length ? 10 : 0);
      reason = s > 0 ? 'الحماية خير من الفناء' : 'لن نحني رؤوسنا';
      break;
    case 'loan': {
      const amount = p.amount ?? 0;
      const surplus = me.treasury - amount;
      const cw = creditworthiness(state, them);
      s = (surplus > amount ? 15 : -40) + op * 0.4 + trust * 0.3 + cw * 30 - 35;
      reason = s > 0 ? 'نقرضكم بشروط عادلة' : surplus <= amount ? 'خزائننا لا تسمح' : 'نخشى ألّا يُرد المال';
      break;
    }
    case 'marriage':
      s = op * 0.5 + trust * 0.2 + 10 + (them.prestige - me.prestige) * 0.2;
      reason = s > 0 ? 'مصاهرة تشرّف البيتين' : 'لا نرى في هذه المصاهرة مصلحة';
      break;
    case 'mediation':
      s = 20 - Math.abs(op) * 0.3 + me.ai.diplomacy * 20 - (me.id === them.id ? 100 : 0);
      reason = s > 0 ? 'نقبل الوساطة حقنًا للدماء' : 'لا نتدخل في هذا النزاع';
      break;
    case 'cedeProvince': {
      const prov = p.province !== undefined ? state.provinces[p.province] : undefined;
      s = prov && prov.owner === me.id ? -60 + (theirPower / Math.max(1, myPower)) * 12 + (me.ai.caution - 0.5) * 30 : -100;
      reason = s > 0 ? 'نتنازل كارهين اتقاءً للحرب' : 'لا نفرّط في أرضنا';
      break;
    }
    default:
      s = op * 0.5 + trust * 0.3 - 30;
      reason = s > 0 ? 'نقبل' : 'نرفض';
  }
  if (trust < 20) s -= 20;
  return { accept: s > 0, score: s, reason };
}

/** Carry out an accepted proposal. Returns a short Arabic description of what happened. */
export function executeProposal(state: GameState, rng: Rng, p: Proposal): string {
  const A = state.factions[p.from];
  const B = state.factions[p.to];
  switch (p.type) {
    case 'alliance':
    case 'defensive':
    case 'trade':
    case 'nonaggression':
    case 'federation':
    case 'jointCommand':
    case 'secretPact':
      if (!hasTreaty(state, A.id, B.id, p.type)) addTreaty(state, p.type, A.id, B.id, { secret: !!p.secret || p.type === 'secretPact', until: p.type === 'nonaggression' ? state.day + 10 * DAYS_PER_YEAR : FOREVER });
      addMemory(A.relations[B.id], state.day, 'treaty', 8, 0.15);
      addMemory(B.relations[A.id], state.day, 'treaty', 8, 0.15);
      if (p.type === 'trade') {
        A.relations[B.id].embargo = false;
        B.relations[A.id].embargo = false;
      }
      return 'treaty';
    case 'union':
      if (!hasTreaty(state, A.id, B.id, 'union')) addTreaty(state, 'union', A.id, B.id);
      return 'union';
    case 'marriage':
      return arrangeMarriage(state, A, B);
    case 'tributary':
      addTreaty(state, 'tributary', A.id, B.id, { terms: { tribute: Math.max(40, Math.round(factionPop(state, B.id) * 0.00008)) } });
      B.overlord = A.id;
      return 'tributary';
    case 'peace': {
      const war = state.wars.find((w) => w.id === p.warId && !w.ended);
      if (!war) return 'noWar';
      const t = p.terms ?? { cede: [], reparations: 0, tribute: 0, tributeMonths: 0, white: true, tributary: false };
      // `concedes` names the side that gives: 'to' = the recipient pays the proposer
      const recipientGives = p.concedes !== 'from';
      const winner = recipientGives ? A.id : B.id;
      const loser = recipientGives ? B.id : A.id;
      // white peace ends only the bilateral part; multi-party wars end fully when principals agree
      applyPeace(state, war, winner, loser, t);
      const principals = war.attackers[0] === A.id || war.attackers[0] === B.id || war.defenders[0] === A.id || war.defenders[0] === B.id;
      if (principals) endWar(state, war, t.white ? 'white' : 'negotiated');
      else {
        war.attackers = war.attackers.filter((x) => x !== A.id && x !== B.id || war.attackers[0] === x);
        war.defenders = war.defenders.filter((x) => x !== A.id && x !== B.id || war.defenders[0] === x);
      }
      return 'peace';
    }
    case 'loan': {
      const amount = Math.min(p.amount ?? 0, B.treasury);
      const paid = pay(B, 'loanOut', amount);
      if (paid > 0) {
        credit(A, 'loan', paid);
        A.loans.push({ id: nextId(state), lender: { kind: 'faction', id: B.id, name: B.name }, principal: paid, rate: p.rate ?? 0.08, startDay: state.day, dueDay: state.day + (p.months ?? 24) * 30, missed: 0 });
      }
      return 'loan';
    }
    case 'cedeProvince': {
      if (p.province === undefined) return 'none';
      const prov = state.provinces[p.province];
      if (prov.owner !== B.id) return 'none';
      transferProvince(state, prov, A.id);
      addMemory(B.relations[A.id], state.day, 'lostProvince', -25, 0.05, prov.name);
      B.relations[A.id].claimProvinces.push(prov.id);
      return 'ceded';
    }
    case 'mediation':
      return 'mediation';
    default:
      return 'none';
  }
}

export function arrangeMarriage(state: GameState, A: Faction, B: Faction): string {
  const single = (f: Faction, g?: 'm' | 'f') =>
    state.characters.find((c) => c.alive && c.faction === f.id && c.family === f.dynasty && c.spouse < 0 && c.id !== f.ruler && (state.day - c.born) / DAYS_PER_YEAR >= 16 && (!g || c.gender === g));
  const a = single(A);
  const b = a ? single(B, a.gender === 'm' ? 'f' : 'm') : undefined;
  if (!a || !b) {
    addTreaty(state, 'marriage', A.id, B.id, { until: state.day + 20 * DAYS_PER_YEAR, terms: { note: 'عهد مصاهرة مؤجل' } });
    return 'pledged';
  }
  a.spouse = b.id;
  b.spouse = a.id;
  addTreaty(state, 'marriage', A.id, B.id, { until: state.day + 30 * DAYS_PER_YEAR, terms: { note: `${a.name} و${b.name}` } });
  addEvent(state, 'marriage', [A.id, B.id], 'public', { a: a.id, b: b.id, fa: A.id, fb: B.id });
  return 'married';
}

/** Coalitions form against realms that expand too aggressively. */
export function coalitionStep(state: GameState, rng: Rng) {
  for (const target of state.factions) {
    if (!target.alive || target.aggressiveExpansion < 45) continue;
    const members = state.factions.filter(
      (f) => f.alive && f.id !== target.id && f.status === 'ruling' && f.relations[target.id].opinion < -15 && !isAtWar(state, f.id, target.id) && f.overlord !== target.id && f.relations[target.id].truceUntil < state.day,
    );
    if (members.length < 2) continue;
    for (let i = 0; i < members.length; i++)
      for (let j = i + 1; j < members.length; j++)
        if (!hasTreaty(state, members[i].id, members[j].id, 'defensive') && !hasTreaty(state, members[i].id, members[j].id, 'alliance') && !seatOfFaction(state, members[i].id) && !seatOfFaction(state, members[j].id) && rng.chance(0.08))
          addTreaty(state, 'defensive', members[i].id, members[j].id, { terms: { note: `حلف ضد ${target.short}` } });
    const npcMembers = members.filter((m) => !seatOfFaction(state, m.id));
    const power = npcMembers.reduce((a, m) => a + militaryPower(state, m.id), 0);
    if (target.aggressiveExpansion > 65 && power > coalitionPower(state, npcMembers[0]?.id ?? 0, target.id) * 1.15 && npcMembers.length >= 2 && rng.chance(0.15)) {
      const leader = npcMembers.sort((a, b) => militaryPower(state, b.id) - militaryPower(state, a.id))[0];
      const res = declareWar(state, rng, leader.id, target.id, 'humiliate');
      if ('id' in res) {
        for (const m of npcMembers.slice(1, 5)) if (!isAtWar(state, m.id, target.id)) joinWar(state, res, m.id, 'attackers');
        res.name = `حلف الممالك على ${target.short}`;
        addEvent(state, 'coalition', [target.id, ...res.attackers], 'public', { target: target.id, members: res.attackers, war: res.id }, { important: true });
      }
    }
  }
}

export { warOf, debtOf, charById };
