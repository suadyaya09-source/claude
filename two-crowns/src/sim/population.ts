// Demography: births, deaths, famine, disease (SIR-like), migration and refugees,
// social mobility, literacy, public health and provincial prosperity.

import { DIFFICULTY, TERRAIN } from './constants';
import { activeRoutesByProvince } from './economy';
import type { Rng } from './rng';
import type { GameState, Klass, Province } from './types';
import { KLASSES } from './types';
import { addEvent, addModifier, approach, clamp, isAtWar, popTotal } from './util';

function scalePop(p: Province, factor: number): number {
  let removed = 0;
  for (const k of KLASSES) {
    const before = p.pop[k];
    const after = Math.max(0, Math.round(before * factor));
    removed += before - after;
    p.pop[k] = after;
  }
  return removed;
}

function movePop(from: Province, to: Province, share: number): number {
  let moved = 0;
  for (const k of KLASSES) {
    if (k === 'nobles' || k === 'officials') continue; // the elites stay put
    const n = Math.floor(from.pop[k] * share);
    from.pop[k] -= n;
    to.pop[k] += n;
    moved += n;
  }
  return moved;
}

export function attractiveness(state: GameState, p: Province): number {
  if (p.terrain === 'sea') return -99;
  const f = p.owner >= 0 ? state.factions[p.owner] : undefined;
  const pop = popTotal(p) || 1;
  const cap = 95000 * TERRAIN[p.terrain].capacity * (p.river ? 1.35 : 1) * (1 + 0.1 * p.buildings.irrigation);
  let a = p.prosperity * 1.2 - p.hungerShare * 3 - p.unrest / 120 - p.devastation * 1.5 - p.disease * 4;
  a -= Math.max(0, pop / cap - 1) * 0.8;
  a += Math.min(2, p.food / pop) * 0.15;
  if (p.siege) a -= 1.5;
  if (p.controller !== p.owner) a -= 1;
  if (f) a -= (f.taxes.land + f.taxes.poll * 3) * 1.2;
  return a;
}

export function populationStep(state: GameState, rng: Rng, dt: number) {
  const diff = DIFFICULTY[state.settings.difficulty];
  const demo = state.demo;

  // disease spread (computed from a snapshot to stay order-independent)
  const inf = state.provinces.map((p) => p.disease);
  const anySick = inf.some((x) => x > 0);
  const routesBy = activeRoutesByProvince(state);
  for (const p of state.provinces) {
    if (p.terrain === 'sea') continue;
    const pop = popTotal(p);
    if (pop <= 0) continue;
    if (!anySick) break;
    let pressure = 0;
    for (const n of p.neighbors) pressure += inf[n] * 0.09;
    for (const rid of routesBy.get(p.id) ?? []) for (const q of state.tradeRoutes[rid].path) pressure += inf[q] * 0.025;
    const cap = 95000 * TERRAIN[p.terrain].capacity;
    const density = clamp(pop / cap, 0.3, 2.5);
    const beta = 1.15 * TERRAIN[p.terrain].disease * density * (1.3 - p.health) * (1 + p.hungerShare * 1.5);
    const susceptible = Math.max(0, 1 - p.immunity - p.disease);
    let i = p.disease;
    const newInf = (beta * i + pressure) * susceptible * dt;
    const recovered = i * 0.45 * dt;
    i = clamp(i + newInf - recovered, 0, 0.6);
    if (i < 0.0008) i = 0;
    p.immunity = clamp(p.immunity + recovered * 0.9 - 0.012 * p.immunity * dt, 0, 0.95);
    p.disease = i;
  }

  for (const p of state.provinces) {
    if (p.terrain === 'sea') continue;
    const pop = popTotal(p);
    if (pop <= 0) continue;
    const f = p.owner >= 0 ? state.factions[p.owner] : undefined;

    // births & deaths
    const birthRate = 0.0034 * (1 - p.hungerShare * 0.7) * (0.8 + p.health * 0.4) * (1 - p.disease);
    const famineMort = p.hungerShare * 0.045 * diff.famineMortality * (p.famine > 3 ? 1.4 : 1);
    const diseaseMort = p.disease * 0.07 * (1.35 - p.health);
    const baseMort = 0.0024 + (1 - p.health) * 0.0012 + p.devastation * 0.002;
    const births = Math.round(pop * birthRate * dt);
    const deathShare = clamp((baseMort + famineMort + diseaseMort) * dt, 0, 0.3);
    // births join the classes in proportion; deaths too
    const growth = 1 + births / pop;
    let added = 0;
    for (const k of KLASSES) {
      const before = p.pop[k];
      p.pop[k] = Math.round(before * growth);
      added += p.pop[k] - before;
    }
    demo.births += added;
    demo.deaths += scalePop(p, 1 - deathShare);

    // social mobility
    const total = popTotal(p);
    const move = (from: Klass, to: Klass, share: number) => {
      const n = Math.floor(p.pop[from] * share * dt);
      if (n <= 0) return;
      p.pop[from] -= n;
      p.pop[to] += n;
    };
    const urbanJobs = 0.0006 * (p.buildings.market + p.buildings.workshop + (p.settlement.kind === 'capital' ? 2 : p.settlement.kind === 'city' ? 1 : 0));
    if (p.prosperity > 0.45 && p.hungerShare === 0) move('farmers', 'artisans', urbanJobs * p.prosperity);
    if (p.trade > p.pop.merchants * 0.6) move('artisans', 'merchants', 0.0003);
    if (p.literacy > 0.08) move('artisans', 'scholars', 0.00012 * p.literacy * (1 + p.buildings.madrasa));
    if (f) {
      const offTarget = total * (0.011 + (f.government === 'central' ? 0.003 : 0));
      if (p.pop.officials < offTarget) move('artisans', 'officials', 0.0005);
      else if (p.pop.officials > offTarget * 1.3) move('officials', 'artisans', 0.002);
      if (f.policies.religiousPatronage && p.pop.clergy < total * 0.025) move('farmers', 'clergy', 0.00008);
    }
    // in famine, townsfolk drift back to the land; in hard times artisans become farmers
    if (p.hungerShare > 0.15) move('artisans', 'farmers', 0.004);

    // literacy, health and prosperity
    const edu = f ? f.spending.education : 0.5;
    const litTarget = clamp(0.04 + 0.05 * p.buildings.madrasa + 0.025 * (edu - 1) + (p.pop.scholars / Math.max(1, total)) * 3 + (f && f.government === 'justice' ? 0.03 : 0), 0.01, 0.6);
    p.literacy = approach(p.literacy, litTarget, 0.01 * dt);
    const welfare = f ? f.spending.welfare : 0.5;
    const hTarget = clamp(0.45 + 0.09 * p.buildings.hospital + 0.08 * p.buildings.aqueduct + 0.05 * (welfare - 1) - p.hungerShare * 0.3 - p.devastation * 0.15 - p.disease * 0.4, 0.1, 0.95);
    p.health = approach(p.health, hTarget, 0.05 * dt);
    const pTarget = clamp(
      0.3 + Math.min(0.4, p.trade / Math.max(1, total) * 2.5) + 0.04 * (p.buildings.market + p.buildings.road) - p.devastation * 0.6 - p.hungerShare * 0.5 - p.unrest / 300 + (p.literacy - 0.08) * 0.5,
      0.03,
      1,
    );
    p.prosperity = approach(p.prosperity, pTarget, 0.04 * dt);
    p.devastation = Math.max(0, p.devastation - 0.025 * dt * (p.siege ? 0 : 1));
    if (p.devastation > 0 && p.farmland > 0.3) p.farmland = Math.max(0.3, p.farmland - p.devastation * 0.004 * dt);
    else p.farmland = Math.min(0.95, p.farmland + 0.002 * dt);
    p.refugees = Math.max(0, Math.round(p.refugees * (1 - 0.08 * dt)));
  }

  // migration toward better conditions (once per month, symmetric snapshot)
  const attr = state.provinces.map((p) => attractiveness(state, p));
  const moves: [number, number, number][] = [];
  for (const p of state.provinces) {
    if (p.terrain === 'sea') continue;
    const pop = popTotal(p);
    if (pop < 2000) continue;
    let best = -1;
    let bestGap = 0.25;
    for (const n of p.neighbors) {
      const q = state.provinces[n];
      const gap = attr[n] - attr[p.id];
      if (gap <= bestGap) continue;
      const cross = q.owner !== p.owner;
      if (cross) {
        const dest = q.owner >= 0 ? state.factions[q.owner] : undefined;
        const desperate = p.hungerShare > 0.2 || p.siege || (p.owner >= 0 && q.owner >= 0 && isAtWar(state, p.owner, p.controller)) || p.devastation > 0.5;
        if (!desperate && !(dest && dest.policies.openBorders)) continue;
      }
      best = n;
      bestGap = gap;
    }
    if (best >= 0) moves.push([p.id, best, clamp((bestGap - 0.25) * 0.006, 0, 0.03) * dt]);
  }
  for (const [a, b, share] of moves) {
    const from = state.provinces[a];
    const to = state.provinces[b];
    const moved = movePop(from, to, share);
    if (from.owner !== to.owner && moved > 0) {
      to.refugees += moved;
      if (to.owner >= 0 && moved > 3000) {
        const f = state.factions[to.owner];
        addModifier(f, 'refugeeWave', state.day + 180);
        if (moved > 8000 && rng.chance(0.3)) addEvent(state, 'refugees', [to.owner, from.owner], 'public', { from: a, to: b, n: moved });
      }
    }
  }
}
