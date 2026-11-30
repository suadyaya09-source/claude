// Estates, legitimacy, stability, provincial unrest, regional loyalty and revolts.

import { DIFFICULTY, GOVERNMENTS } from './constants';
import type { Rng } from './rng';
import type { Faction, GameState, Group, Province } from './types';
import { GROUPS } from './types';
import {
  transient, addEvent, approach, armiesOf, armySize, charById, clamp, debtOf, groupAvgLoyalty, hasModifier, modData, popTotal, warsOf,
} from './util';
import { foodPrice } from './economy';
import { BASE_GRAIN_PRICE } from './constants';

/** What each estate would settle at under current policy (before shocks). */
export function groupTargets(state: GameState, f: Faction): Record<Group, number> {
  const gov = GOVERNMENTS[f.government];
  const t: Record<Group, number> = { farmers: 55, merchants: 55, artisans: 55, nobles: 55, scholars: 55, officials: 55, clergy: 55, soldiers: 55 };
  for (const g of GROUPS) t[g] += (gov.groups[g] ?? 0) + (f.legitimacy - 50) * 0.25;
  const fp = foodPrice(state, f) / (BASE_GRAIN_PRICE * f.priceLevel);
  let hunger = 0;
  let pop = 0;
  let dev = 0;
  for (const p of state.provinces) if (p.owner === f.id) {
    const pp = popTotal(p);
    hunger += p.hungerShare * pp;
    dev += p.devastation * pp;
    pop += pp;
  }
  hunger /= Math.max(1, pop);
  dev /= Math.max(1, pop);
  const atWar = warsOf(state, f.id).length > 0;
  const recentDefault = state.day - f.lastDefaultDay < 720;

  // farmers
  t.farmers -= Math.max(0, f.taxes.land - 0.08) * 260 + f.taxes.poll * 500 + hunger * 90 + dev * 40 + Math.max(0, fp - 1.3) * 10;
  t.farmers += (f.spending.welfare - 1) * 10 + (f.policies.landReform ? 12 : 0) + (f.policies.priceControls ? 6 : 0);
  t.farmers -= f.policies.conscription === 'heavy' ? 14 : f.policies.conscription === 'levy' ? 5 : 0;
  t.farmers -= f.poverty * 20;
  // merchants
  t.merchants -= Math.max(0, f.taxes.trade - 0.07) * 260 + (f.policies.priceControls ? 12 : 0) + (recentDefault ? 22 : 0) + (1 - f.coinPurity) * 80;
  t.merchants += (f.policies.merchantCharter ? 14 : 0) + (f.merchantConfidence - 50) * 0.25 - (atWar ? 8 : 0);
  // artisans
  t.artisans -= f.unemployment * 90 + f.taxes.poll * 300 + Math.max(0, fp - 1.2) * 12;
  t.artisans += (f.merchantConfidence - 50) * 0.1;
  // nobles
  t.nobles -= Math.max(0, f.taxes.nobles - 0.02) * 400 + (f.policies.landReform ? 20 : 0);
  t.nobles += (f.spending.court - 1) * 12 + (f.prestige - 50) * 0.15;
  if (f.overlord >= 0) t.nobles -= 8;
  // scholars
  t.scholars += (f.spending.education - 1) * 14 - (hasModifier(f, 'censorship', state.day) ? 15 : 0);
  // officials
  t.officials -= Math.min(30, f.arrears.officials / 60) + (1 - f.spending.officialPay) * 25;
  t.officials += hasModifier(f, 'purge', state.day) ? -15 : 0;
  // clergy
  t.clergy += (f.policies.religiousPatronage ? 14 : 0) - (hasModifier(f, 'impiety', state.day) ? 15 : 0);
  // soldiers
  let men = 0;
  let arrearsMonths = 0;
  for (const a of armiesOf(state, f.id)) {
    men += armySize(a);
    arrearsMonths = Math.max(arrearsMonths, a.arrears);
  }
  t.soldiers -= arrearsMonths * 12 + (1 - f.spending.militaryPay) * 30 + f.warExhaustion * 0.2;
  t.soldiers += (f.spending.militaryPay - 1) * 12;
  const vict = modData(f, 'victories', state.day)?.n ?? 0;
  t.soldiers += vict * 4;
  t.farmers += vict * 1.5;
  void men;
  // ruler's character matters to everyone
  const r = charById(state, f.ruler);
  if (r) {
    if (r.traits.includes('عادل')) t.farmers += 4;
    if (r.traits.includes('كريم')) t.nobles += 4;
    if (r.traits.includes('تقي')) t.clergy += 5;
    if (r.traits.includes('مثقف')) t.scholars += 5;
    if (r.traits.includes('قاسٍ')) for (const g of GROUPS) t[g] -= 3;
    if (r.traits.includes('شجاع')) t.soldiers += 4;
  }
  for (const g of GROUPS) {
    const shock = modData(f, 'grp_' + g, state.day)?.v ?? 0;
    t[g] = clamp(t[g] + shock, 0, 100);
  }
  return t;
}

export function societyStep(state: GameState, rng: Rng, dt: number) {
  const diff = DIFFICULTY[state.settings.difficulty];
  for (const f of state.factions) {
    if (!f.alive) continue;
    const provs = state.provinces.filter((p) => p.owner === f.id);
    if (!provs.length) continue;
    const t = groupTargets(state, f);
    for (const g of GROUPS) f.groups[g].loyalty = clamp(approach(f.groups[g].loyalty, t[g], 0.1 * dt), 0, 100);

    // influence
    let pop = 0;
    const cls = { farmers: 0, merchants: 0, artisans: 0, nobles: 0, scholars: 0, officials: 0, clergy: 0 };
    for (const p of provs) {
      pop += popTotal(p);
      for (const k of Object.keys(cls) as (keyof typeof cls)[]) cls[k] += p.pop[k];
    }
    let men = 0;
    for (const a of armiesOf(state, f.id)) men += armySize(a);
    const inf: Record<Group, number> = {
      farmers: 25 + (f.policies.landReform ? 8 : 0),
      merchants: 15 + Math.min(35, (f.merchantCapital / Math.max(1, pop)) * 400) + (f.government === 'mercantile' ? 15 : 0),
      artisans: 12 + (cls.artisans / Math.max(1, pop)) * 100,
      nobles: 35 + (f.government === 'central' ? -10 : f.government === 'shura' ? 10 : 0),
      scholars: 8 + (cls.scholars / Math.max(1, pop)) * 1500,
      officials: 12 + (f.government === 'central' ? 15 : 0),
      clergy: 18 + (f.policies.religiousPatronage ? 12 : 0) + (f.government === 'pious' ? 15 : 0),
      soldiers: 15 + Math.min(40, (men / Math.max(1, pop)) * 2500) + (warsOf(state, f.id).length ? 10 : 0),
    };
    for (const g of GROUPS) f.groups[g].influence = clamp(approach(f.groups[g].influence, inf[g], 0.2 * dt), 0, 100);

    // legitimacy
    const ruler = charById(state, f.ruler);
    const dyn = state.families[f.dynasty];
    let legT = 45 + (dyn ? dyn.prestige * 0.15 : 0) + (ruler ? (ruler.reputation - 50) * 0.15 : 0) + GOVERNMENTS[f.government].legitimacy * 60;
    legT += (f.prestige - 50) * 0.15;
    if (f.policies.religiousPatronage) legT += 6;
    if (f.overlord >= 0) legT -= 8;
    if (f.capital !== f.originalCapital) legT -= 6;
    if (f.status === 'regency') legT -= 10;
    if (f.status === 'captive') legT -= 20;
    if (hasModifier(f, 'usurper', state.day)) legT -= 18;
    if (hasModifier(f, 'celebration', state.day)) legT += 5;
    f.legitimacy = clamp(approach(f.legitimacy, legT, 0.03 * dt), 0, 100);
    f.prestige = clamp(approach(f.prestige, 40, 0.01 * dt), 0, 100);

    // war exhaustion
    if (warsOf(state, f.id).length) f.warExhaustion = clamp(f.warExhaustion + 0.7 * dt, 0, 100);
    else f.warExhaustion = Math.max(0, f.warExhaustion - 1.6 * dt);
    f.aggressiveExpansion = Math.max(0, f.aggressiveExpansion - 0.35 * dt);

    // provincial unrest & loyalty
    let unrestW = 0;
    for (const p of provs) {
      const pp = popTotal(p);
      const garrison = state.armies.some((a) => a.faction === f.id && a.location === p.id && armySize(a) > 300);
      let uT = (100 - p.loyalty) * 0.45 + p.hungerShare * 70 + p.devastation * 35 + p.disease * 60 + (p.refugees / Math.max(1, pp)) * 120;
      uT += (f.taxes.land + f.taxes.poll * 3) * 60 - 6;
      uT += f.poverty * 18 + f.unemployment * 15;
      if (p.controller !== f.id) uT += 25;
      if (p.culture !== f.culture) uT += 6;
      if (p.faith !== f.faith) uT += 8;
      if (garrison) uT -= 9;
      if (p.id === f.capital) uT -= 5;
      uT += (100 - f.stability) * 0.12;
      p.unrest = clamp(approach(p.unrest, uT, 0.18 * dt), 0, 100);
      let lT = 40 + f.stability * 0.3 + (p.cores.includes(f.id) ? 12 : -10) - p.unrest * 0.25;
      if (p.culture === f.culture) lT += 8;
      if (p.faith === f.faith) lT += 6;
      if (p.id === f.capital) lT += 8;
      p.loyalty = clamp(approach(p.loyalty, lT, 0.04 * dt), 0, 100);
      unrestW += p.unrest * pp;
      if (!p.cores.includes(f.id) && state.day - p.lastOwnerChange > 360 * 15 && p.controller === f.id) p.cores.push(f.id);
    }
    const avgUnrest = unrestW / Math.max(1, pop);
    const groupL = groupAvgLoyalty(f);
    const stT = groupL * 0.55 + f.legitimacy * 0.3 + (100 - avgUnrest) * 0.15 - f.warExhaustion * 0.15 + GOVERNMENTS[f.government].stability;
    f.stability = clamp(approach(f.stability, stT, 0.2 * dt), 0, 100);
    void rng;
    void diff;
    void debtOf;
  }
}

/** Revolts start in angry provinces and grow until crushed or victorious. */
export function revoltStep(state: GameState, rng: Rng, dt: number) {
  const diff = DIFFICULTY[state.settings.difficulty];
  for (const p of state.provinces) {
    if (p.owner < 0 || p.terrain === 'sea') continue;
    const f = state.factions[p.owner];
    if (!p.rebels) {
      if (p.unrest > 68 && rng.chance(((p.unrest - 60) / 40) * 0.08 * dt * diff.eventRate)) {
        const pp = popTotal(p);
        const cause: NonNullable<Province['rebels']>['cause'] =
          p.hungerShare > 0.15 ? 'peasant' : p.faith !== f.faith ? 'religious' : !p.cores.includes(f.id) ? 'separatist' : f.groups.nobles.loyalty < 30 ? 'noble' : 'peasant';
        p.rebels = { strength: Math.round(pp * (0.008 + (p.unrest - 60) * 0.0004)), cause, leader: -1, progress: 0, since: state.day };
        state.stats.revolts++;
        addEvent(state, 'revolt.start', [f.id], 'public', { prov: p.id, cause, strength: p.rebels.strength }, { important: true });
      }
      continue;
    }
    const r = p.rebels;
    // loyal troops in the province suppress the revolt
    const garrison = state.armies.filter((a) => a.faction === f.id && a.location === p.id);
    const loyalMen = garrison.reduce((a, x) => a + armySize(x) * (0.5 + x.training) * x.morale, 0) + p.buildings.walls * 200;
    const rebelPower = r.strength * 0.6;
    if (loyalMen > rebelPower * 1.2) {
      // crushed: casualties among rebels
      const killed = Math.round(r.strength * clamp(loyalMen / (rebelPower * 4), 0.15, 0.6) * dt);
      r.strength -= killed;
      const pr = p.pop.farmers;
      p.pop.farmers = Math.max(0, pr - killed);
      state.demo.deaths += pr - p.pop.farmers;
      r.progress = Math.max(0, r.progress - 30 * dt);
      p.unrest = Math.max(0, p.unrest - 6 * dt);
      for (const a of garrison) a.experience = clamp(a.experience + 0.01, 0, 1);
      if (r.strength < 300 || r.progress <= 0) {
        addEvent(state, 'revolt.crushed', [f.id], 'public', { prov: p.id, cause: r.cause });
        p.rebels = undefined;
        p.unrest = Math.max(0, p.unrest - 15);
      }
      continue;
    }
    r.strength = Math.round(r.strength * (1 + 0.05 * dt * (p.unrest / 100)));
    r.progress += (6 + p.unrest * 0.1) * dt * (loyalMen > 0 ? 0.5 : 1);
    p.devastation = clamp(p.devastation + 0.02 * dt, 0, 1);
    if (p.unrest < 40 && rng.chance(0.2 * dt)) {
      addEvent(state, 'revolt.fizzled', [f.id], 'public', { prov: p.id });
      p.rebels = undefined;
      continue;
    }
    if (r.progress >= 100) {
      // rebels seize the province
      addEvent(state, 'revolt.success', [f.id], 'public', { prov: p.id, cause: r.cause }, { important: true });
      if (p.id === f.capital) {
        // a revolution in the capital topples the government
        p.rebels = undefined;
        transient(state).capitalRevolution.push(f.id);
        p.unrest = 50;
        continue;
      }
      // separatists join a neighbour with a claim, or become ungoverned
      const claimant = p.cores.find((c) => c !== f.id && state.factions[c]?.alive && p.neighbors.some((n) => state.provinces[n].owner === c));
      const newOwner = r.cause === 'separatist' && claimant !== undefined ? claimant : -1;
      transferProvince(state, p, newOwner);
      p.rebels = undefined;
      p.unrest = 35;
    }
  }
}

export function transferProvince(state: GameState, p: Province, newOwner: number) {
  const old = p.owner;
  p.owner = newOwner;
  p.controller = newOwner;
  p.siege = undefined;
  p.lastOwnerChange = state.day;
  p.ownerHistory.push({ day: state.day, owner: newOwner });
  if (p.ownerHistory.length > 20) p.ownerHistory.splice(0, p.ownerHistory.length - 20);
  p.loyalty = newOwner >= 0 && p.cores.includes(newOwner) ? 55 : 25;
  p.occupiedSince = undefined;
  if (p.settlement.kind === 'capital' && old >= 0) {
    const of = state.factions[old];
    if (of.capital === p.id) {
      p.settlement.kind = 'city';
      transient(state).capitalLost.push(old);
    }
  }
  // armies of the old owner left in the province must withdraw (handled in military)
}
