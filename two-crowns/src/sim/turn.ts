// Authoritative turn resolution. Both crowns' orders are applied
// simultaneously (in a fixed, deterministic order), every NPC realm acts,
// and then the world advances by one month (or a fortnight in emergencies).

import { customStep } from './custom';
import { activitiesStep } from './activities';
import { mysteryStep } from './mystery';
import { delegatedArmiesStep } from './delegation';
import { ambitionStep } from './ambitions';
import { legacyStep } from './legacy';
import { standingStep } from './standing';
import { storyStep } from './story';
import { DAYS_PER_YEAR, DIFFICULTY, GOVERNMENTS, BUILDING_INFO } from './constants';
import { aiTurn, DEFAULT_PROFILE, type AIProfile } from './ai';
import { applyAction } from './actions';
import { charactersStep, successionStep, addIntel } from './characters';
import { coalitionStep, evaluateProposal, executeProposal, opinionStep, endWar } from './diplomacy';
import { eventsStep, expireDecisions, runScheduled } from './crises';
import { financeStep, foodStep, supplyArmies, updateClimate, updateTradeRoutes } from './economy';
import { checkRestorations, exilePlayer, exileStep, territorialChecks, destroyFaction } from './factions';
import { resetLedger, resetYearLedger } from './ledger';
import { armyUpkeepStep, movementStep, navalStep, siegeStep, warScoreStep } from './military';
import { populationStep } from './population';
import { Rng } from './rng';
import { revoltStep, societyStep } from './society';
import { bilateralStep } from './bilateral';
import { checkInvariants } from './invariants';
import type { GameState, Seat } from './types';
import { SEATS } from './types';
import {
  addEvent, armySize, charById, clamp, debtOf, factionArmy, factionPop, hasTreaty, isAtWar, monthOf, neighborsOfFaction,
  nextId, seatOfFaction, transient, yearOf, approach, warsOf, treatyIndex, warIndex,
} from './util';
import { narrateProposalReply } from './narrative';

export interface TurnOptions {
  profiles?: Partial<Record<number, AIProfile>>; // per-faction AI profiles (tests)
  skipInvariants?: boolean;
}

export function turnDays(state: GameState): number {
  const humans = SEATS.filter((s) => !state.players[s].ai && !state.players[s].defeated);
  if (!humans.length) return 30;
  return humans.every((s) => state.players[s].pace === 'fortnight') ? 15 : 30;
}

export function resolveTurn(state: GameState, opts: TurnOptions = {}): { events: number } {
  if (state.over) return { events: 0 };
  const rng = new Rng(state.rng);
  const days = turnDays(state);
  const dt = days / 30;
  const firstEvent = state.events.length;
  state.demo = { births: 0, deaths: 0, killed: 0, starved: 0, executed: 0, emigrated: 0, immigrated: 0 };
  state.transient = { capitalLost: [], capitalRevolution: [], battles: [] };
  const popBefore = totalHumans(state);
  for (const f of state.factions) resetLedger(f);

  // 1. human orders (Saud first, then Lina; each in submission order)
  for (const seat of SEATS) {
    const slot = state.players[seat];
    const fid = slot.faction;
    if (!slot.ai) {
      for (const o of slot.orders) {
        if (state.processed.includes(o.oid)) continue;
        state.processed.push(o.oid);
        const res = applyAction(state, rng, fid, o.action);
        addEvent(state, 'order.result', [fid], [fid], { oid: o.oid, action: o.action.t, ok: res.ok, msg: res.msg, partial: !!res.partial });
      }
    }
    slot.orders = [];
    slot.ready = false;
  }
  if (state.processed.length > 3000) state.processed.splice(0, state.processed.length - 3000);

  // 1b. armies the crowns have entrusted to their commanders
  delegatedArmiesStep(state, rng);

  // 2. AI realms (and AI-controlled crowns)
  for (const f of state.factions) {
    if (!f.alive) continue;
    const seat = seatOfFaction(state, f.id);
    if (seat && !state.players[seat].ai) continue;
    aiTurn(state, rng, f.id, opts.profiles?.[f.id] ?? DEFAULT_PROFILE);
  }

  // 3. proposals addressed to AI rulers
  for (const p of state.proposals) {
    if (p.status !== 'pending') continue;
    if (p.expires <= state.day) {
      p.status = 'expired';
      for (const it of state.inbox) if (it.proposal?.id === p.id) it.status = 'expired';
      continue;
    }
    const toSeat = seatOfFaction(state, p.to);
    if (toSeat && !state.players[toSeat].ai) continue;
    const v = evaluateProposal(state, p);
    p.status = v.accept ? 'accepted' : 'rejected';
    let result = '';
    if (v.accept) result = executeProposal(state, rng, p);
    const fromSeat = seatOfFaction(state, p.from);
    if (fromSeat) {
      const letter = narrateProposalReply(state, p, v.accept, v.reason, result);
      state.inbox.push({ id: nextId(state), day: state.day, faction: p.from, from: p.to, kind: 'response', subject: letter.subject, body: letter.body, proposal: p, status: p.status, read: false });
      addEvent(state, 'proposal.answered', [p.from, p.to], [p.from, p.to], { proposal: p.id, type: p.type, accept: v.accept, from: p.from, to: p.to });
    }
  }
  if (state.proposals.length > 600) state.proposals = state.proposals.filter((p) => p.status === 'pending' || state.day - p.day < 720);

  // 4. the world moves
  updateClimate(state, rng, dt);
  updateTradeRoutes(state);
  movementStep(state, rng, dt);
  siegeStep(state, rng, dt);
  navalStep(state, rng, dt);
  supplyArmies(state, dt);
  armyUpkeepStep(state, rng, dt);
  const figs = foodStep(state, rng, dt);
  for (const f of state.factions) if (f.alive) financeStep(state, f, figs.get(f.id)!, rng, dt);
  manpowerAndConstruction(state, dt);
  standingStep(state, rng); // the crowns' standing routine, within their limits
  customStep(state, rng, dt);
  populationStep(state, rng, dt);
  societyStep(state, rng, dt);
  revoltStep(state, rng, dt);
  charactersStep(state, rng, dt);
  successionStep(state, rng);
  spyStep(state, rng, dt);
  intelStep(state, rng, dt);
  opinionStep(state, dt);
  if (monthOf(state.day) % 3 === 0) coalitionStep(state, rng);
  warScoreStep(state);
  cleanupWars(state);
  revolutions(state, rng);
  territorialChecks(state, rng);
  checkRestorations(state);
  exileStep(state, dt);
  bilateralStep(state, rng, dt);
  activitiesStep(state, rng);
  mysteryStep(state, rng);
  runScheduled(state, rng);
  eventsStep(state, rng, dt);
  expireDecisions(state, rng);
  famineAndEpidemicStats(state);

  // 5. calendar
  const yearBefore = yearOf(state);
  state.day += days;
  state.turn++;
  if (yearOf(state) !== yearBefore) annual(state, yearBefore);

  // 6. defeat & end conditions
  for (const seat of SEATS) {
    const slot = state.players[seat];
    const f = state.factions[slot.faction];
    if (!f.alive && !slot.defeated) {
      slot.defeated = true;
      slot.defeatReason ??= 'fallen';
    }
  }
  const yearsPlayed = state.day / DAYS_PER_YEAR;
  const humans = SEATS.filter((s) => !state.players[s].ai || !state.settings.solo);
  if (humans.every((s) => state.players[s].defeated)) {
    state.over = true;
    state.endReason = 'bothFallen';
  } else if (yearsPlayed >= state.settings.maxYears) {
    state.over = true;
    state.endReason = 'time';
  }
  if (state.over) addEvent(state, 'campaign.end', [state.players.saud.faction, state.players.lina.faction], 'public', { reason: state.endReason }, { important: true, cinematic: state.endReason === 'bothFallen' ? 'dynastyCollapse' : 'celebration' });

  // 7. books, demography and sanity
  for (const f of state.factions) f.ledger.end = f.treasury;
  ambitionStep(state);
  legacyStep(state);
  if (!opts.skipInvariants) checkInvariants(state, popBefore);
  storyStep(state, firstEvent); // connect this month's real events into story arcs and biographies
  pruneEvents(state);
  state.rng = rng.s;
  state.transient = undefined;
  return { events: state.events.length - firstEvent };
}

export function totalHumans(state: GameState): number {
  let t = 0;
  for (const p of state.provinces) for (const k of Object.keys(p.pop) as (keyof typeof p.pop)[]) t += p.pop[k];
  for (const a of state.armies) t += armySize(a) + a.wounded;
  for (const f of state.factions) for (const v of Object.values(f.prisoners)) t += v;
  return t;
}

function manpowerAndConstruction(state: GameState, dt: number) {
  for (const f of state.factions) {
    if (!f.alive) continue;
    let farmers = 0;
    for (const p of state.provinces) if (p.owner === f.id && p.controller === f.id) farmers += p.pop.farmers;
    const law = f.policies.conscription === 'heavy' ? 1.7 : f.policies.conscription === 'levy' ? 1.15 : 0.7;
    const regen = farmers * 0.0011 * law * (1 + GOVERNMENTS[f.government].manpower) * dt;
    const cap = farmers * 0.035 * law;
    f.manpower = Math.min(cap, f.manpower + regen);
  }
  for (const p of state.provinces) {
    const c = p.construction;
    if (!c) continue;
    if (p.owner !== c.by || p.controller !== c.by) {
      p.construction = undefined; // lost with the province
      continue;
    }
    c.daysLeft -= 30 * dt;
    if (c.daysLeft <= 0) {
      p.buildings[c.building] = Math.min(BUILDING_INFO[c.building].max, p.buildings[c.building] + 1);
      p.construction = undefined;
      addEvent(state, 'construction.done', [p.owner], [p.owner], { prov: p.id, building: c.building, level: p.buildings[c.building] });
    }
  }
  // buildings decay when maintenance is starved
  for (const f of state.factions) {
    if (!f.alive || f.spending.maintenance >= 0.6 && f.arrears.maintenance < 500) continue;
    for (const p of state.provinces) {
      if (p.owner !== f.id) continue;
      for (const b of Object.keys(p.buildings) as (keyof typeof p.buildings)[]) {
        if (p.buildings[b] > 0 && hashChance(state, p.id, b) < 0.01 * dt) {
          p.buildings[b]--;
          addEvent(state, 'building.decayed', [f.id], [f.id], { prov: p.id, building: b });
        }
      }
    }
  }
}

function hashChance(state: GameState, a: number, b: string) {
  let h = 2166136261 ^ state.day ^ (a * 7919);
  for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

function spyStep(state: GameState, rng: Rng, dt: number) {
  for (const f of state.factions) {
    if (!f.alive) continue;
    for (const m of f.spyMissions) {
      const t = state.factions[m.target];
      if (!t || !t.alive) {
        m.agents = 0;
        continue;
      }
      const counter = t.spyMissions.filter((x) => x.kind === 'counter').reduce((a, x) => a + x.agents, 0);
      const spyChief = charById(state, t.council.intelligence);
      const defense = 0.02 + counter * 0.03 + (spyChief ? spyChief.stats.itg * 0.004 : 0);
      if (rng.chance(clamp(defense * m.agents * 0.35, 0, 0.5) * dt)) {
        m.agents--;
        t.relations[f.id].memories.push({ day: state.day, kind: 'spyCaught', weight: -8, decay: 0.3 });
        addEvent(state, 'spy.caught', [f.id, t.id], [f.id, t.id], { by: t.id, from: f.id, kind: m.kind });
        continue;
      }
      m.progress += m.agents * 8 * dt;
      if (m.kind === 'network') f.intel[t.id] = clamp(f.intel[t.id] + 0.012 * m.agents * dt, 0, 0.95);
      if (m.progress >= 100) {
        m.progress = 0;
        if (m.kind === 'sabotage') {
          const target = state.provinces.filter((p) => p.owner === t.id && (p.buildings.granary > 0 || p.buildings.walls > 0));
          if (target.length) {
            const p = rng.pick(target);
            if (p.buildings.walls > 0 && rng.chance(0.5)) p.buildings.walls--;
            else p.food *= 0.6;
            addEvent(state, 'sabotage', [t.id], [t.id, f.id], { prov: p.id, culprit: rng.chance(0.4) ? f.id : -1 });
          }
        } else if (m.kind === 'incite') {
          const target = state.provinces.filter((p) => p.owner === t.id && p.id !== t.capital);
          if (target.length) rng.pick(target).unrest += 18;
        } else if (m.kind === 'steal') {
          const secrets = state.treaties.filter((x) => x.secret && x.until > state.day && (x.a === t.id || x.b === t.id));
          const plan = t.plan;
          const text = secrets.length
            ? `وثائق مسروقة تكشف معاهدة سرية بين ${state.factions[secrets[0].a].short} و${state.factions[secrets[0].b].short}.`
            : plan
              ? `أوراق من ديوان ${t.short} تشير إلى استعداد لحرب على ${state.factions[plan.target].short}.`
              : `لم تكشف وثائق ${t.short} المسروقة خططًا عدوانية في الوقت الراهن.`;
          addIntel(state, f.id, t.id, 'intent', text, 0.75, true);
        }
      }
    }
    f.spyMissions = f.spyMissions.filter((m) => m.agents > 0);
  }
}

function intelStep(state: GameState, rng: Rng, dt: number) {
  const hasT = treatyIndex(state);
  const wars = warIndex(state);
  for (const f of state.factions) {
    if (!f.alive) continue;
    const nbs = new Set(neighborsOfFaction(state, f.id));
    for (const o of state.factions) {
      if (o.id === f.id) continue;
      let base = 0.08;
      if (nbs.has(o.id)) base = 0.32;
      if (hasT(f.id, o.id, 'trade')) base += 0.06;
      if (hasT(f.id, o.id, 'alliance') || hasT(f.id, o.id, 'federation') || hasT(f.id, o.id, 'union')) base += 0.2;
      if (o.relations[f.id].envoyUntil > state.day) base += 0.1;
      if (wars.get(f.id)?.has(o.id)) base += 0.08;
      const spies = f.spyMissions.some((m) => m.target === o.id && m.kind === 'network');
      const intelSpend = f.spending.intel;
      if (!spies) f.intel[o.id] = clamp(approach(f.intel[o.id] ?? 0.1, base * (0.7 + intelSpend * 0.3), 0.05 * dt), 0, 1);
    }
  }
  // periodic military assessments for the two crowns
  if (monthOf(state.day) % 3 === 0) {
    for (const seat of SEATS) {
      const f = state.factions[state.players[seat].faction];
      if (!f.alive) continue;
      for (const n of neighborsOfFaction(state, f.id)) {
        const o = state.factions[n];
        const intel = f.intel[n];
        if (!o.alive || intel < 0.15) continue;
        const truth = factionArmy(state, n);
        const sources = intel > 0.5 ? 2 : 1;
        for (let s = 0; s < sources; s++) {
          const err = rng.normal(0, (1 - intel) * 0.5 * DIFFICULTY[state.settings.difficulty].fog);
          const est = Math.max(0, Math.round((truth * (1 + err)) / 100) * 100);
          addIntel(state, f.id, n, 'military', `تقدير ${s === 0 ? 'عيون الحدود' : 'التجار العائدين'}: جيوش ${o.short} تُعدّ نحو ${est.toLocaleString('ar-SA')} رجل.`, clamp(intel - Math.abs(err) * 0.2, 0.1, 0.95), Math.abs(err) < 0.2, { est, source: s });
        }
      }
    }
  }
}

function cleanupWars(state: GameState) {
  for (const w of state.wars) {
    if (w.ended) continue;
    w.attackers = w.attackers.filter((x) => state.factions[x]?.alive);
    w.defenders = w.defenders.filter((x) => state.factions[x]?.alive);
    if (!w.attackers.length || !w.defenders.length) {
      endWar(state, w, 'collapse');
      continue;
    }
    // a war whose leaders have made peace bilaterally
    if (!isAtWar(state, w.attackers[0], w.defenders[0])) continue;
  }
  state.treaties = state.treaties.filter((t) => t.until > state.day - 360);
  if (state.wars.length > 200) state.wars = state.wars.filter((w) => !w.ended || state.day - (w.ended ?? 0) < 3600);
}

function revolutions(state: GameState, rng: Rng) {
  const tr = transient(state);
  for (const fid of [...new Set(tr.capitalRevolution)]) {
    const f = state.factions[fid];
    if (!f.alive) continue;
    // a popular leader or ambitious noble takes power
    const cands = state.characters.filter((c) => c.alive && c.faction === fid && c.id !== f.ruler && (c.role === 'noble' || c.role === 'commander' || c.role === 'minister'));
    const leader = cands.sort((a, b) => b.reputation + b.pers.ambition * 40 - (a.reputation + a.pers.ambition * 40))[0];
    state.stats.coups++;
    addEvent(state, 'revolution', [fid], 'public', { faction: fid, leader: leader?.id ?? -1 }, { important: true, cinematic: 'betrayal' });
    if (!leader) {
      destroyFaction(state, f, 'revolution');
      continue;
    }
    if (f.seat) exilePlayer(state, rng, f, leader.id, 'revolution');
    else {
      const old = charById(state, f.ruler);
      if (old) {
        old.exiled = true;
        old.role = 'family';
      }
      f.ruler = leader.id;
      leader.role = 'ruler';
      leader.office = undefined;
      f.dynasty = leader.family;
      f.legitimacy = 35;
    }
  }
  tr.capitalRevolution = [];
}

function famineAndEpidemicStats(state: GameState) {
  for (const f of state.factions) {
    if (!f.alive) continue;
    const famine = state.provinces.some((p) => p.owner === f.id && p.famine >= 2 && p.famine < 2 + 1.01);
    if (famine && !f.lastAction['famineCounted']) {
      state.stats.famines++;
      f.lastAction['famineCounted'] = state.day;
      addEvent(state, 'famine', [f.id], 'public', { faction: f.id }, { important: !!f.seat });
    }
    if (!state.provinces.some((p) => p.owner === f.id && p.famine > 0)) delete f.lastAction['famineCounted'];
    const sick = state.provinces.some((p) => p.owner === f.id && p.disease > 0.05);
    if (sick && !f.lastAction['epiCounted']) {
      state.stats.epidemics++;
      f.lastAction['epiCounted'] = state.day;
      addEvent(state, 'epidemic', [f.id], 'public', { faction: f.id }, { important: !!f.seat });
    }
    if (!sick) delete f.lastAction['epiCounted'];
  }
  // outbreaks seed themselves in crowded, hungry or warring places
  const rngish = state.day * 9301 + 49297;
  const pick = rngish % Math.max(1, state.provinces.length);
  const p = state.provinces[pick];
  if (p && p.terrain !== 'sea' && p.disease === 0) {
    const risk = 0.004 + p.hungerShare * 0.05 + (p.siege ? 0.05 : 0) + (p.coastal && p.buildings.port > 0 ? 0.01 : 0);
    const roll = ((state.day * 2654435761) >>> 0) / 4294967296;
    if (roll < risk * DIFFICULTY[state.settings.difficulty].eventSeverity * 3) {
      p.disease = 0.01;
      addEvent(state, 'outbreak', p.owner >= 0 ? [p.owner] : [], 'public', { prov: p.id });
    }
  }
}

function annual(state: GameState, year: number) {
  for (const f of state.factions) {
    if (!f.alive) continue;
    let rev = 0;
    let exp = 0;
    for (const [k, v] of Object.entries(f.ledgerYear.income)) if (k.endsWith('Tax')) rev += v;
    for (const v of Object.values(f.ledgerYear.expense)) exp += v;
    let food = f.granary;
    for (const p of state.provinces) if (p.owner === f.id) food += p.food;
    f.history.push({
      year,
      pop: factionPop(state, f.id),
      treasury: Math.round(f.treasury),
      debt: Math.round(debtOf(f)),
      revenue: Math.round(rev),
      expenses: Math.round(exp),
      army: factionArmy(state, f.id),
      provinces: state.provinces.filter((p) => p.owner === f.id).length,
      stability: Math.round(f.stability),
      legitimacy: Math.round(f.legitimacy),
      gdp: Math.round(f.gdp),
      food: Math.round(food),
    });
    if (f.history.length > 80) f.history.shift();
    if (f.seat) addEvent(state, 'annual.report', [f.id], [f.id], { ...f.history[f.history.length - 1], income: f.ledgerYear.income, expense: f.ledgerYear.expense });
    resetYearLedger(f);
  }
}

function pruneEvents(state: GameState) {
  const max = 6000;
  if (state.events.length <= max) return;
  const players = new Set([state.players.saud.faction, state.players.lina.faction]);
  const keepRecent = state.events.slice(-3000);
  const older = state.events.slice(0, -3000).filter((e) => e.important || e.factions.some((x) => players.has(x)) && e.type !== 'order.result');
  state.events = [...older.slice(-3000), ...keepRecent];
}

export { warsOf, DAYS_PER_YEAR };
