// Realms that are born (usurper regimes, breakaway states), exiled crowns,
// restorations and the destruction of dynasties.

import { DAYS_PER_YEAR, FOREVER, KIND_TITLE } from './constants';
import { HOUSE } from './names';
import type { Rng } from './rng';
import type { Faction, GameState, Group, Portfolio, Relation, Seat } from './types';
import { GROUPS, PORTFOLIOS } from './types';
import { addEvent, armySize, charById, clamp, nextId, popTotal, seatOfFaction, transient } from './util';
import { transferGold } from './ledger';

function relation(): Relation {
  return { opinion: 0, trust: 40, memories: [], truceUntil: 0, embargo: false, claimProvinces: [], lastGiftDay: -9999, envoyUntil: 0 };
}

/** Create a new realm (e.g. a usurper regime) cloned from an existing one. */
export function spawnFaction(state: GameState, from: Faction, opts: { name: string; short: string; ruler: number; dynasty: number; color: string }): Faction {
  const id = state.factions.length;
  const f: Faction = JSON.parse(JSON.stringify(from));
  f.id = id;
  f.name = opts.name;
  f.short = opts.short;
  f.seat = undefined;
  f.color = opts.color;
  f.emblem = { ...from.emblem, field: opts.color, shape: from.emblem.shape === 'sword' ? 'tower' : 'sword' };
  f.ruler = opts.ruler;
  f.heir = -1;
  f.dynasty = opts.dynasty;
  f.status = 'ruling';
  f.statusSince = state.day;
  f.loans = [];
  f.treasury = 0;
  f.ledger = { income: {}, expense: {}, start: 0, end: 0 };
  f.ledgerPrev = { income: {}, expense: {}, start: 0, end: 0 };
  f.ledgerYear = { income: {}, expense: {}, start: 0, end: 0 };
  f.history = [];
  f.spyMissions = [];
  f.modifiers = [{ id: 'usurper', until: state.day + 5 * DAYS_PER_YEAR }];
  f.prisoners = {};
  f.exileHost = -1;
  f.restorationSupport = 0;
  f.overlord = -1;
  f.rewinds = 0;
  f.council = Object.fromEntries(PORTFOLIOS.map((p) => [p, -1])) as Record<Portfolio, number>;
  f.relations = state.factions.map((o) => {
    const r = relation();
    r.opinion = Math.round((from.relations[o.id]?.opinion ?? 0) * 0.5);
    return r;
  });
  f.relations.push(relation());
  f.intel = state.factions.map((o) => from.intel[o.id] ?? 0.2);
  f.intel.push(1);
  for (const o of state.factions) {
    o.relations.push(relation());
    o.relations[id].opinion = Math.round((o.relations[from.id]?.opinion ?? 0) * 0.5);
    o.intel.push(o.intel[from.id] ?? 0.2);
  }
  state.factions.push(f);
  return f;
}

/** The crown of a player's realm is seized; the player continues in exile. */
export function exilePlayer(state: GameState, rng: Rng, f: Faction, usurperChar: number, reason: string) {
  const seat = seatOfFaction(state, f.id) as Seat;
  const ruler = charById(state, f.ruler);
  const usurper = charById(state, usurperChar);
  const famName = usurper ? state.families[usurper.family]?.name ?? `آل ${rng.pick(HOUSE)}` : `آل ${rng.pick(HOUSE)}`;
  const regime = spawnFaction(state, f, {
    name: `${f.name.replace(/^(مملكة|سلطنة|إمارة)\s+/, 'دولة ')} (عهد ${usurper?.name ?? 'المغتصب'})`,
    short: `${f.short} الجديدة`,
    ruler: usurperChar,
    dynasty: usurper?.family ?? f.dynasty,
    color: '#4a4a4a',
  });
  if (usurper) {
    usurper.role = 'ruler';
    usurper.faction = regime.id;
    usurper.loyalty = 100;
    usurper.office = undefined;
  }
  // provinces, armies (except the ruler's personal guard), council members who stay
  for (const p of state.provinces) {
    if (p.owner === f.id) {
      p.owner = regime.id;
      if (p.controller === f.id) p.controller = regime.id;
      if (!p.cores.includes(regime.id)) p.cores.push(regime.id);
    } else if (p.controller === f.id) p.controller = regime.id;
  }
  regime.capital = f.capital;
  regime.originalCapital = f.capital;
  let loyalists = 0;
  for (const a of state.armies) {
    if (a.faction !== f.id) continue;
    const cmd = charById(state, a.commander);
    const staysLoyal = cmd && cmd.loyalty > 60 && rng.chance(0.5);
    if (staysLoyal) {
      loyalists += armySize(a);
      continue;
    }
    a.faction = regime.id;
    if (cmd) cmd.faction = regime.id;
  }
  // most of the court stays with the new regime; the most loyal follow the crown
  for (const c of state.characters) {
    if (!c.alive || c.faction !== f.id || c.id === f.ruler) continue;
    const follows = c.family === f.dynasty || c.loyalty > 75;
    if (!follows) c.faction = regime.id;
  }
  for (const port of PORTFOLIOS) {
    const c = charById(state, f.council[port]);
    if (c && c.faction === regime.id) {
      regime.council[port] = c.id;
      f.council[port] = -1;
    }
  }
  // the treasury mostly stays in the capital; the crown flees with what it can carry
  const carried = Math.round(f.treasury * 0.25);
  regime.treasury = 0;
  const rest = f.treasury - carried;
  if (rest > 0) transferGold(f, regime, rest, 'transfer', 'confiscation');
  regime.loans = f.loans; // the new regime inherits the debts
  f.loans = [];
  regime.granary = f.granary;
  f.granary = 0;
  regime.fleet = { ...f.fleet, faction: regime.id };
  f.fleet.ships = 0;
  f.status = 'exile';
  f.statusSince = state.day;
  f.restorationSupport = clamp(f.legitimacy * 0.6 + loyalists / 300, 5, 80);
  // a host: the other crown if friendly and alive, else the friendliest neighbour
  const partnerSeat: Seat = seat === 'saud' ? 'lina' : 'saud';
  const partner = state.factions[state.players[partnerSeat].faction];
  f.exileHost = partner.alive && partner.status !== 'exile' && partner.status !== 'fallen' ? partner.id : bestHost(state, f);
  regime.relations[f.id].opinion = -80;
  f.relations[regime.id].opinion = -100;
  // a war of restoration exists from now on
  state.wars.push({
    id: nextId(state),
    name: `حرب استعادة عرش ${f.short}`,
    attackers: [f.id],
    defenders: [regime.id],
    goal: { kind: 'restore', provinces: [f.capital] },
    start: state.day,
    score: 0,
    battles: [],
    casualties: {},
  });
  addEvent(state, 'crown.exiled', [f.id, regime.id], 'public', { seat, faction: f.id, regime: regime.id, reason, usurper: usurperChar, host: f.exileHost, ruler: ruler?.id ?? -1, carried }, { important: true, cinematic: 'dynastyCollapse' });
  void famName;
}

export function bestHost(state: GameState, f: Faction): number {
  let best = -1;
  let bestOp = -20;
  for (const o of state.factions) {
    if (!o.alive || o.id === f.id || o.status === 'exile' || o.status === 'fallen') continue;
    const op = o.relations[f.id]?.opinion ?? -100;
    if (op > bestOp) {
      bestOp = op;
      best = o.id;
    }
  }
  return best;
}

/** Restore an exiled crown when it retakes its capital. */
export function checkRestorations(state: GameState) {
  for (const f of state.factions) {
    if (f.status !== 'exile' || !f.alive) continue;
    const cap = state.provinces[f.originalCapital];
    if (cap.controller !== f.id) continue;
    const regimeId = cap.owner;
    const regime = state.factions[regimeId];
    for (const p of state.provinces) {
      if (p.owner === regimeId && (p.cores.includes(f.id) || p.controller === f.id)) {
        p.owner = f.id;
        if (p.controller === regimeId) p.controller = f.id;
        p.lastOwnerChange = state.day;
        p.ownerHistory.push({ day: state.day, owner: f.id });
      }
    }
    cap.settlement.kind = 'capital';
    f.capital = f.originalCapital;
    f.status = 'ruling';
    f.statusSince = state.day;
    f.exileHost = -1;
    f.legitimacy = clamp(f.legitimacy + 15, 0, 100);
    f.prestige = clamp(f.prestige + 20, 0, 100);
    for (const g of GROUPS as readonly Group[]) f.groups[g].loyalty = clamp(f.groups[g].loyalty + 5, 0, 100);
    if (regime) {
      for (const a of state.armies) if (a.faction === regimeId && state.provinces[a.location].owner === f.id) a.faction = f.id;
      if (!state.provinces.some((p) => p.owner === regimeId)) destroyFaction(state, regime, 'restoration');
    }
    for (const w of state.wars) if (!w.ended && w.goal.kind === 'restore' && w.attackers.includes(f.id)) {
      w.ended = state.day;
      w.outcome = 'restored';
    }
    addEvent(state, 'crown.restored', [f.id], 'public', { faction: f.id, seat: seatOfFaction(state, f.id) }, { important: true, cinematic: 'restoration' });
  }
}

export function destroyFaction(state: GameState, f: Faction, reason: string) {
  if (!f.alive) return;
  f.alive = false;
  f.status = 'fallen';
  f.statusSince = state.day;
  state.stats.factionsDestroyed++;
  for (const a of state.armies) if (a.faction === f.id) {
    const home = state.provinces[a.location];
    home.pop.farmers += armySize(a) + a.wounded; // soldiers go home
    a.units = { infantry: 0, archers: 0, cavalry: 0, guards: 0, siege: 0, scouts: 0 };
    a.wounded = 0;
  }
  state.armies = state.armies.filter((a) => a.faction !== f.id);
  for (const t of state.treaties) if ((t.a === f.id || t.b === f.id) && t.until > state.day) t.until = state.day;
  for (const w of state.wars) {
    if (w.ended) continue;
    w.attackers = w.attackers.filter((x) => x !== f.id);
    w.defenders = w.defenders.filter((x) => x !== f.id);
    if (!w.attackers.length || !w.defenders.length) {
      w.ended = state.day;
      w.outcome = 'annihilation';
    }
  }
  for (const c of state.characters) if (c.alive && c.faction === f.id) {
    if (c.id === f.ruler && f.seat) continue;
    c.faction = -1;
    c.role = c.role === 'ruler' ? 'family' : c.role;
    c.office = undefined;
  }
  for (const p of state.provinces) if (p.controller === f.id) p.controller = p.owner;
  for (const p of state.provinces) if (p.owner === f.id) {
    p.owner = -1;
    p.controller = -1;
  }
  const seat = seatOfFaction(state, f.id);
  if (seat) {
    state.players[seat].defeated = true;
    state.players[seat].defeatReason = reason;
  }
  addEvent(state, 'faction.destroyed', [f.id], 'public', { faction: f.id, reason, seat }, { important: true, cinematic: seat ? 'dynastyCollapse' : undefined });
}

/** When a realm loses its last province or its capital. */
export function territorialChecks(state: GameState, rng: Rng) {
  const tr = transient(state);
  for (const fid of [...new Set(tr.capitalLost)]) {
    const f = state.factions[fid];
    if (!f.alive) continue;
    const cap = state.provinces[f.capital];
    if (cap.owner === f.id && cap.controller !== f.id) {
      // capital occupied: the ruler may be captured inside
      const ruler = charById(state, f.ruler);
      const withArmy = ruler && state.armies.some((a) => a.commander === ruler.id && a.location !== cap.id);
      if (ruler && !withArmy && ruler.imprisonedBy < 0 && rng.chance(0.3)) {
        ruler.imprisonedBy = cap.controller;
        f.status = 'captive';
        f.statusSince = state.day;
        addEvent(state, 'ruler.captured', [f.id, cap.controller], 'public', { faction: f.id, by: cap.controller, ruler: ruler.id }, { important: true, cinematic: 'betrayal' });
      }
    }
    if (cap.owner !== f.id) relocateCapital(state, f);
  }
  tr.capitalLost = [];
  for (const f of state.factions) {
    if (!f.alive || f.status === 'exile') continue;
    const owned = state.provinces.filter((p) => p.owner === f.id);
    if (!owned.length) {
      const ruler = charById(state, f.ruler);
      const seat = seatOfFaction(state, f.id);
      if (seat && ruler && ruler.alive && ruler.imprisonedBy < 0 && bestHost(state, f) >= 0) {
        f.status = 'exile';
        f.statusSince = state.day;
        f.exileHost = (() => {
          const other = state.factions[state.players[seat === 'saud' ? 'lina' : 'saud'].faction];
          return other.alive && other.status !== 'exile' ? other.id : bestHost(state, f);
        })();
        f.restorationSupport = clamp(f.legitimacy * 0.5, 5, 60);
        addEvent(state, 'crown.exiled', [f.id], 'public', { seat, faction: f.id, reason: 'conquest', host: f.exileHost, ruler: ruler.id }, { important: true, cinematic: 'dynastyCollapse' });
      } else destroyFaction(state, f, 'conquest');
    }
  }
}

export function relocateCapital(state: GameState, f: Faction) {
  const options = state.provinces.filter((p) => p.owner === f.id && p.controller === f.id);
  if (!options.length) return;
  options.sort((a, b) => popTotal(b) + b.buildings.walls * 20000 - (popTotal(a) + a.buildings.walls * 20000));
  const old = state.provinces[f.capital];
  if (old.settlement.kind === 'capital' && old.owner !== f.id) old.settlement.kind = 'city';
  f.capital = options[0].id;
  options[0].settlement.kind = 'capital';
  f.legitimacy = clamp(f.legitimacy - 8, 0, 100);
  addEvent(state, 'capital.moved', [f.id], 'public', { faction: f.id, to: f.capital }, { important: true });
}

/** Exiled crowns slowly lose (or gain) the loyalty of their former subjects. */
export function exileStep(state: GameState, dt: number) {
  for (const f of state.factions) {
    if (f.status !== 'exile' || !f.alive) continue;
    const regime = state.factions.find((r) => r.alive && state.provinces[f.originalCapital].owner === r.id);
    let drift = -0.6;
    if (regime) {
      drift += (50 - regime.stability) * 0.03 + (50 - regime.legitimacy) * 0.02;
    }
    if (f.restorationSupport > 0 && state.armies.some((a) => a.faction === f.id && armySize(a) > 1000)) drift += 0.5;
    f.restorationSupport = clamp(f.restorationSupport + drift * dt, 0, 100);
    const years = (state.day - f.statusSince) / DAYS_PER_YEAR;
    const ruler = charById(state, f.ruler);
    if ((f.restorationSupport <= 0 && years > 2) || years > 12 || !ruler || !ruler.alive) {
      destroyFaction(state, f, f.restorationSupport <= 0 ? 'exileForgotten' : 'exileEnded');
    }
  }
}

export { FOREVER, KIND_TITLE };
