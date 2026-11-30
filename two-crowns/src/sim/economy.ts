// Monthly economy: climate -> harvest -> food markets -> trade -> taxation ->
// expenditure (with arrears) -> debt service -> prices and indicators.

import {
  BASE_GRAIN_PRICE, BUILDING_INFO, DIFFICULTY, GARRISON_WAGE, GOVERNMENTS, HARVEST, SHIP_UPKEEP, TERRAIN, UNITS,
} from './constants';
import { credit, pay } from './ledger';
import type { Rng } from './rng';
import type { Faction, GameState, Province } from './types';
import { BUILDINGS, UNIT_TYPES } from './types';
import {
  addEvent, addMemory, addModifier, armyFood, armySize, clamp, debtOf, hasModifier, hasTreaty, isAtWar, monthOf, popTotal,
  warsOf, approach, charById,
} from './util';

export const YIELD_PER_FARMER_YEAR = 16;

export function ministerSkill(state: GameState, f: Faction, port: keyof Faction['council'], stat: 'int' | 'mar' | 'dip' | 'ste' | 'itg'): number {
  const c = charById(state, f.council[port]);
  if (!c || !c.alive || c.imprisonedBy >= 0) return 4; // vacant office: poor administration
  return c.stats[stat];
}

/** 1 + (skill-10)*k : >1 for competent ministers */
export function ministerFactor(state: GameState, f: Faction, port: keyof Faction['council'], stat: 'int' | 'mar' | 'dip' | 'ste' | 'itg', k: number) {
  return 1 + (ministerSkill(state, f, port, stat) - 10) * k;
}

export function updateClimate(state: GameState, rng: Rng, dt: number) {
  const sev = DIFFICULTY[state.settings.difficulty].eventSeverity;
  for (let z = 0; z < state.climate.length; z++) {
    const c = state.climate[z];
    c.rain = c.rain * Math.pow(0.94, dt) + rng.normal(0, 0.26 * Math.sqrt(dt));
    // rare multi-year drought shocks
    if (rng.chance(0.006 * dt * sev)) {
      c.rain -= rng.range(1.0, 1.8);
      addEvent(state, 'climate.droughtOnset', [], 'public', { zone: z });
    }
    c.rain = clamp(c.rain, -3, 3);
    if (monthOf(state.day) === 0) {
      if (c.rain < -0.9) c.droughtYears++;
      else c.droughtYears = Math.max(0, c.droughtYears - 1);
    }
    // locusts appear in dry, hot springs and fade
    c.locusts = Math.max(0, c.locusts - 0.12 * dt);
  }
}

export function harvestMultiplier(state: GameState, p: Province): number {
  const c = state.climate[p.climate];
  const rainFactor = clamp(1 + 0.24 * c.rain, 0.2, 1.22);
  let sens = 1 - 0.22 * p.buildings.irrigation - (p.river ? 0.35 : 0) - (p.terrain === 'oasis' ? 0.4 : 0);
  sens = clamp(sens, 0.15, 1);
  return (1 + (rainFactor - 1) * sens) * (1 - 0.65 * c.locusts);
}

export function expectedAnnualYield(state: GameState, p: Province, f: Faction | undefined): number {
  const t = TERRAIN[p.terrain];
  let y = p.pop.farmers * YIELD_PER_FARMER_YEAR * t.fertility * (0.4 + 0.75 * p.farmland) * (1 + 0.16 * p.buildings.irrigation);
  y *= harvestMultiplier(state, p) * (1 - p.devastation * 0.8);
  if (f) {
    y *= ministerFactor(state, f, 'agriculture', 'ste', 0.008);
    if (f.policies.landReform) y *= 1.05;
    y *= 1 - Math.max(0, f.taxes.land - 0.12) * 1.3; // over-taxed peasants abandon marginal fields
    if (hasModifier(f, 'agriRelief', state.day)) y *= 1.04;
  }
  // too many mouths and too little land: diminishing returns
  const capacity = 95000 * t.capacity * (p.river ? 1.35 : 1) * (1 + 0.12 * p.buildings.irrigation);
  if (p.pop.farmers > capacity) y *= Math.pow(capacity / p.pop.farmers, 0.6);
  return y;
}

export function foodPrice(state: GameState, f: Faction): number {
  let stock = f.granary * 0.4;
  let cons = 0;
  for (const p of state.provinces) if (p.owner === f.id) {
    stock += p.food;
    cons += popTotal(p);
  }
  const coverage = stock / Math.max(1, cons);
  let price = BASE_GRAIN_PRICE * f.priceLevel * clamp(2.6 / (coverage + 0.6), 0.55, 6) * worldGrainFactor(state);
  if (f.policies.priceControls) price *= 0.78;
  return price;
}

export function worldGrainFactor(state: GameState): number {
  let r = 0;
  for (const c of state.climate) r += c.rain;
  r /= state.climate.length;
  return clamp(1 - r * 0.18, 0.75, 1.8);
}

function tradeAgreementBonus(state: GameState, fid: number): number {
  let n = 0;
  for (const t of state.treaties) {
    if (t.until <= state.day) continue;
    if ((t.type === 'trade' || t.type === 'federation' || t.type === 'union') && (t.a === fid || t.b === fid)) n++;
  }
  return 1 + Math.min(0.32, n * 0.07);
}

const routeCache = new WeakMap<GameState, { day: number; byProv: Map<number, number[]> }>();
/** Active (undisrupted) routes through each province, cached per day. */
export function activeRoutesByProvince(state: GameState): Map<number, number[]> {
  const c = routeCache.get(state);
  if (c && c.day === state.day) return c.byProv;
  const byProv = new Map<number, number[]>();
  for (const r of state.tradeRoutes) {
    if (r.disrupted) continue;
    for (const pid of r.path) {
      const arr = byProv.get(pid);
      if (arr) arr.push(r.id);
      else byProv.set(pid, [r.id]);
    }
  }
  routeCache.set(state, { day: state.day, byProv });
  return byProv;
}

export function updateTradeRoutes(state: GameState) {
  routeCache.delete(state);
  for (const r of state.tradeRoutes) {
    let disrupted = false;
    const owners = new Set<number>();
    for (const pid of r.path) {
      const p = state.provinces[pid];
      if (p.siege || p.rebels || p.devastation > 0.55 || p.controller !== p.owner) disrupted = true;
      if (p.owner >= 0) owners.add(p.owner);
    }
    const ol = [...owners];
    for (let i = 0; i < ol.length && !disrupted; i++)
      for (let j = i + 1; j < ol.length; j++) {
        const a = state.factions[ol[i]];
        const b = state.factions[ol[j]];
        if (isAtWar(state, a.id, b.id) || a.relations[b.id].embargo || b.relations[a.id].embargo) {
          disrupted = true;
          break;
        }
      }
    r.disrupted = disrupted;
  }
}

export function computeTrade(state: GameState, p: Province): number {
  if (p.owner < 0) return p.pop.merchants * 0.15;
  const f = state.factions[p.owner];
  const gov = GOVERNMENTS[f.government];
  let routes = 0;
  let tolled = 0;
  const td = f.modifiers.find((m) => m.id === 'tollDispute' && m.until > state.day);
  for (const rid of activeRoutesByProvince(state).get(p.id) ?? []) {
    routes++;
    if (td && td.data?.route === rid) tolled++;
  }
  let t = p.pop.merchants * 0.55 + p.pop.artisans * 0.045;
  t *= 1 + 0.25 * p.buildings.market + 0.2 * p.buildings.caravanserai + (p.coastal ? 0.3 * p.buildings.port : 0);
  t *= 1 + 0.33 * Math.min(3, routes);
  if (tolled) t *= 0.85;
  t *= clamp(f.merchantConfidence / 60, 0.25, 1.5);
  t *= (1 - p.devastation) * (p.controller === p.owner ? 1 : 0.25) * (p.siege ? 0.2 : 1) * (p.rebels ? 0.5 : 1);
  t *= 1 + gov.trade;
  t *= 1 - Math.max(0, f.taxes.trade - 0.1) * 1.6; // caravans avoid crushing tariffs
  if (f.policies.merchantCharter) t *= 1.12;
  if (f.policies.priceControls) t *= 0.93;
  t *= tradeAgreementBonus(state, f.id);
  if (warsOf(state, f.id).length) t *= 0.78;
  // embargoes on a border cost the border trade
  for (const n of p.neighbors) {
    const o = state.provinces[n].owner;
    if (o >= 0 && o !== f.id && (f.relations[o].embargo || state.factions[o].relations[f.id].embargo)) {
      t *= 0.85;
      break;
    }
  }
  if (hasModifier(f, 'banking', state.day)) t *= 0.7;
  if (hasModifier(f, 'piracy', state.day) && p.coastal) t *= 0.75;
  t *= 0.8 + 0.5 * p.prosperity;
  return t;
}

export interface MonthlyFigures {
  agriValue: number;
  crafts: number;
  trade: number;
  pop: number;
  foodProd: number;
  foodCons: number;
  hunger: number;
}

/** Food production, distribution, imports and hunger for every province. */
export function foodStep(state: GameState, rng: Rng, dt: number): Map<number, MonthlyFigures> {
  const m = monthOf(state.day);
  const out = new Map<number, MonthlyFigures>();
  for (const f of state.factions) out.set(f.id, { agriValue: 0, crafts: 0, trade: 0, pop: 0, foodProd: 0, foodCons: 0, hunger: 0 });
  const world = worldGrainFactor(state);

  // production and consumption
  for (const p of state.provinces) {
    if (p.terrain === 'sea') continue;
    const f = p.owner >= 0 ? state.factions[p.owner] : undefined;
    const annual = expectedAnnualYield(state, p, f);
    const prod = annual * HARVEST[m] * dt;
    p.food += prod;
    const pop = popTotal(p);
    let cons = pop * dt * (f?.policies.rationing ? 0.86 : 1);
    // armies of the owner stationed here draw rations from local stock if their supply is low
    const spoil = 0.014 - 0.004 * p.buildings.granary;
    p.food *= 1 - Math.max(0.002, spoil) * dt;
    if (f) {
      const fig = out.get(f.id)!;
      fig.foodProd += prod;
      fig.foodCons += cons;
      fig.pop += pop;
    }
    (p as any)._cons = cons;
  }

  // internal distribution between neighbouring provinces of the same realm
  for (const p of state.provinces) {
    if (p.owner < 0 || p.terrain === 'sea') continue;
    const popA = popTotal(p) || 1;
    for (const n of p.neighbors) {
      if (n < p.id) continue;
      const q = state.provinces[n];
      if (q.owner !== p.owner || q.controller !== q.owner || p.controller !== p.owner) continue;
      const popB = popTotal(q) || 1;
      const pcA = p.food / popA;
      const pcB = q.food / popB;
      const k = (0.1 + 0.06 * Math.min(p.buildings.road, q.buildings.road)) * dt;
      const flow = (k * (pcA - pcB) * Math.min(popA, popB)) / 2;
      p.food -= flow;
      q.food += flow;
    }
  }

  // shortages: state granary relief, then merchant imports, then hunger
  for (const p of state.provinces) {
    if (p.terrain === 'sea') continue;
    const cons = (p as any)._cons as number;
    delete (p as any)._cons;
    const f = p.owner >= 0 ? state.factions[p.owner] : undefined;
    let need = cons - p.food;
    const buffer = cons * 1.5; // keep a little stock before relief kicks in
    if (f && f.policies.granaryRelief && p.food < cons + buffer && f.granary > 0 && p.controller === p.owner) {
      const give = Math.min(f.granary, cons + buffer - p.food) * (0.75 + 0.08 * p.buildings.road);
      f.granary -= give;
      p.food += give;
      need = cons - p.food;
    }
    if (need > 0 && f) {
      // merchants import if the province can be reached by trade
      const reachable = (p.coastal && p.buildings.port > 0) || (activeRoutesByProvince(state).get(p.id)?.length ?? 0) > 0;
      if (reachable && !f.policies.priceControls) {
        const capacity = (p.pop.merchants * 4 + 2000) * dt * clamp(f.merchantConfidence / 60, 0.2, 1.3) / world;
        const imp = Math.min(need, capacity);
        p.food += imp;
        need -= imp;
        // the money leaves the local economy: prosperity suffers
        p.prosperity = clamp(p.prosperity - (imp / Math.max(1, cons)) * 0.02, 0.05, 1);
      }
    }
    if (need > 0) {
      p.food = 0;
      p.hungerShare = clamp(need / Math.max(1, cons), 0, 1);
      if (p.hungerShare > 0.08) p.famine += dt;
    } else {
      p.food -= cons;
      p.hungerShare = 0;
      p.famine = Math.max(0, p.famine - dt * 0.5);
    }
    if (f) out.get(f.id)!.hunger += p.hungerShare * popTotal(p);
  }
  return out;
}

/** Taxes, expenditure, debt and prices for one realm. */
export function financeStep(state: GameState, f: Faction, fig: MonthlyFigures, rng: Rng, dt: number) {
  const gov = GOVERNMENTS[f.government];
  const diff = DIFFICULTY[state.settings.difficulty];
  const grain = BASE_GRAIN_PRICE * f.priceLevel;
  const finEff = ministerFactor(state, f, 'finance', 'ste', 0.012);
  let landTax = 0;
  let tradeTax = 0;
  let pollTax = 0;
  let noblesTax = 0;
  let craftTax = 0;
  let agriValue = 0;
  let crafts = 0;
  let trade = 0;
  let pop = 0;
  let officials = 0;
  let maintenance = 0;
  let madrasas = 0;
  const corruptionLeak = clamp(f.corruption, 0, 0.6);
  for (const p of state.provinces) {
    if (p.owner !== f.id) continue;
    const pp = popTotal(p);
    pop += pp;
    officials += p.pop.officials;
    madrasas += p.buildings.madrasa;
    for (const b of BUILDINGS) maintenance += p.buildings[b] * BUILDING_INFO[b].upkeep;
    if (p.terrain === 'sea') continue;
    const annual = expectedAnnualYield(state, p, f);
    const av = (annual / 12) * grain * dt;
    const cr = p.pop.artisans * 0.085 * (1 + 0.2 * p.buildings.workshop) * (0.7 + 0.6 * p.prosperity) * (1 - p.devastation) * dt * f.priceLevel;
    p.trade = computeTrade(state, p) * f.priceLevel;
    const tr = p.trade * dt;
    agriValue += av;
    crafts += cr;
    trade += tr;
    // collection efficiency
    let eff = (1 - corruptionLeak) * (0.5 + 0.4 * (p.loyalty / 100)) * (1 + gov.taxEff) * finEff;
    eff *= 1 - p.unrest / 220;
    if (p.controller !== f.id) eff *= 0.05;
    if (p.rebels) eff *= 0.35;
    if (p.siege) eff *= 0.3;
    eff = clamp(eff, 0, 1.3);
    landTax += f.taxes.land * av * eff;
    tradeTax += f.taxes.trade * tr * eff;
    craftTax += f.taxes.trade * 0.4 * cr * eff;
    pollTax += f.taxes.poll * pp * 0.05 * f.priceLevel * dt * eff;
    noblesTax += f.taxes.nobles * p.pop.nobles * 1.4 * f.priceLevel * dt * eff;
  }
  fig.agriValue = agriValue;
  fig.crafts = crafts;
  fig.trade = trade;
  fig.pop = pop;

  // tributary obligations paid to an overlord
  credit(f, 'landTax', landTax);
  credit(f, 'tradeTax', tradeTax);
  credit(f, 'craftTax', craftTax);
  credit(f, 'pollTax', pollTax);
  credit(f, 'noblesTax', noblesTax);

  // corruption: what never reached the treasury enriches dishonest officials
  const gross = landTax + tradeTax + craftTax + pollTax + noblesTax;
  const leaked = (gross / Math.max(0.01, 1 - corruptionLeak)) * corruptionLeak;
  const embezzlers = state.characters.filter((c) => c.alive && c.faction === f.id && c.secret === 'embezzler' && c.office);
  for (const e of embezzlers) e.wealth += (leaked * 0.15) / embezzlers.length;
  (f as any)._leaked = leaked;

  // --- expenditure, by priority ---
  const pl = f.priceLevel;
  // 1. interest
  for (const loan of f.loans) {
    const due = ((loan.principal * loan.rate) / 12) * dt;
    const paid = pay(f, 'interest', due);
    if (paid < due * 0.9) loan.missed++;
    else loan.missed = Math.max(0, loan.missed - 0.25);
    if (loan.lender.kind === 'faction') {
      const lender = state.factions[loan.lender.id];
      if (lender && paid > 0) lenderReceive(lender, paid);
    } else f.merchantCapital += paid * 0.9;
  }
  // 2. tribute
  for (const t of state.treaties) {
    if (t.type !== 'tributary' || t.b !== f.id || t.until <= state.day) continue;
    const due = (t.terms?.tribute ?? 0) * dt;
    const paid = pay(f, 'tribute', due);
    const over = state.factions[t.a];
    if (paid > 0) credit(over, 'tribute', paid);
    if (paid + 1e-6 < due) {
      addMemory(over.relations[f.id], state.day, 'unpaidTribute', -8, 0.3);
      over.relations[f.id].opinion -= 4;
    }
  }
  // 3. army and fleet
  let armyBill = 0;
  for (const a of state.armies) {
    if (a.faction !== f.id) continue;
    let w = 0;
    for (const u of UNIT_TYPES) w += a.units[u] * UNITS[u].wage;
    armyBill += w * (a.mobilized ? 1 : GARRISON_WAGE) * pl * f.spending.militaryPay * dt;
  }
  const armyPaid = pay(f, 'armyPay', armyBill);
  const shortArmy = armyBill - armyPaid;
  if (armyBill > 0 && shortArmy > armyBill * 0.05) {
    f.arrears.army += shortArmy;
    for (const a of state.armies) if (a.faction === f.id) a.arrears += dt * (shortArmy / armyBill);
  } else {
    for (const a of state.armies) if (a.faction === f.id) a.arrears = Math.max(0, a.arrears - 0.5 * dt);
  }
  const fleetBill = f.fleet.ships * SHIP_UPKEEP * pl * dt;
  pay(f, 'fleetPay', fleetBill);
  // 4. officials
  const nProv = state.provinces.filter((p) => p.owner === f.id).length;
  const offBill = (officials * 0.055 + nProv * 25) * pl * f.spending.officialPay * dt;
  const offPaid = pay(f, 'officialPay', offBill);
  if (offBill - offPaid > offBill * 0.05) f.arrears.officials += offBill - offPaid;
  else f.arrears.officials = Math.max(0, f.arrears.officials * (1 - 0.2 * dt));
  // 5. maintenance
  const mBill = maintenance * 1.4 * pl * f.spending.maintenance * dt;
  const mPaid = pay(f, 'maintenance', mBill);
  if (mBill - mPaid > 1) f.arrears.maintenance += mBill - mPaid;
  else f.arrears.maintenance = Math.max(0, f.arrears.maintenance * (1 - 0.1 * dt));
  // 6. court, welfare, education, intel, patronage
  pay(f, 'court', (150 + pop * 0.00045) * pl * f.spending.court * dt);
  pay(f, 'welfare', pop * 0.0006 * pl * f.spending.welfare * dt);
  pay(f, 'education', (madrasas * 14 + 20) * pl * f.spending.education * dt);
  pay(f, 'intel', (50 + f.spyMissions.reduce((a, m) => a + m.agents * 6, 0)) * pl * f.spending.intel * dt);
  if (f.policies.religiousPatronage) pay(f, 'patronage', gross * 0.04);

  // --- debt maturity ---
  for (const loan of [...f.loans]) {
    if (state.day >= loan.dueDay) {
      if (f.treasury >= loan.principal) {
        pay(f, 'principal', loan.principal);
        if (loan.lender.kind === 'faction') lenderReceive(state.factions[loan.lender.id], loan.principal);
        else f.merchantCapital += loan.principal;
        f.loans = f.loans.filter((l) => l !== loan);
        addEvent(state, 'loan.repaid', [f.id], [f.id], { lender: loan.lender.name, amount: loan.principal });
      } else {
        // roll over if lenders still trust the crown, at a higher rate
        const credit2 = creditworthiness(state, f);
        if (credit2 > 0.2 && loan.missed < 2) {
          loan.dueDay = state.day + 360;
          loan.rate = Math.min(0.35, loan.rate + 0.02 + (0.6 - credit2) * 0.05);
          addEvent(state, 'loan.rollover', [f.id], [f.id], { lender: loan.lender.name, amount: loan.principal, rate: loan.rate });
        } else loan.missed += 4;
      }
    }
  }
  // default when payments are hopelessly behind
  const defaulted = f.loans.filter((l) => l.missed >= 4);
  if (defaulted.length) defaultOnDebt(state, f, defaulted);

  // merchant capital grows with trade profits
  f.merchantCapital += trade * 0.02;
  f.merchantCapital = Math.max(0, f.merchantCapital);

  // --- prices ---
  const fp = foodPrice(state, f) / (BASE_GRAIN_PRICE * f.priceLevel);
  const warInfl = warsOf(state, f.id).length ? 0.0015 : 0;
  const target = 0.0012 + (1 - f.coinPurity) * 0.018 + Math.max(0, fp - 1.2) * 0.003 + warInfl;
  f.inflation = approach(f.inflation, target, 0.3 * dt);
  f.priceLevel *= 1 + f.inflation * dt;
  // coin purity slowly restored by the mint when finances allow
  if (f.coinPurity < 1 && f.treasury > 2000) f.coinPurity = Math.min(1, f.coinPurity + 0.003 * dt);

  // --- merchant confidence ---
  const debtRatio = debtOf(f) / Math.max(1, gross * 12);
  let mcTarget = 58 + (f.stability - 50) * 0.3 - Math.max(0, f.taxes.trade - 0.08) * 220 - debtRatio * 12;
  if (f.policies.merchantCharter) mcTarget += 10;
  if (f.policies.priceControls) mcTarget -= 9;
  mcTarget -= (1 - f.coinPurity) * 60;
  if (state.day - f.lastDefaultDay < 720) mcTarget -= 25;
  if (warsOf(state, f.id).length) mcTarget -= 8;
  mcTarget += GOVERNMENTS[f.government].trade * 40;
  if (hasModifier(f, 'banking', state.day)) mcTarget -= 20;
  f.merchantConfidence = clamp(approach(f.merchantConfidence, mcTarget, 0.1 * dt), 0, 100);

  // --- corruption drift ---
  const just = ministerSkill(state, f, 'justice', 'int');
  let corrTarget = 0.12 + GOVERNMENTS[f.government].corruption + (1 - f.spending.officialPay) * 0.12 + (f.arrears.officials > 0 ? 0.06 : 0);
  corrTarget -= (just - 10) * 0.008;
  corrTarget += embezzlers.length * 0.03;
  corrTarget += (100 - f.stability) * 0.0008;
  if (hasModifier(f, 'antiCorruption', state.day)) corrTarget -= 0.06;
  f.corruption = clamp(approach(f.corruption, corrTarget, 0.04 * dt), 0.02, 0.6);

  // --- indicators ---
  f.gdpPrev = f.gdp || fig.agriValue + fig.crafts + fig.trade * 0.25;
  f.gdp = approach(f.gdpPrev, (fig.agriValue + fig.crafts + fig.trade * 0.25) / dt, 0.25);
  let empW = 0;
  let empT = 0;
  for (const p of state.provinces) {
    if (p.owner !== f.id) continue;
    const urban = p.pop.artisans + p.pop.merchants;
    const jobs = clamp(0.78 + 0.05 * p.buildings.market + 0.05 * p.buildings.workshop + 0.25 * (p.prosperity - 0.5) - 0.35 * p.devastation - (p.siege ? 0.2 : 0), 0.35, 0.98);
    empW += urban;
    empT += urban * jobs;
  }
  const demob = (hasModifier(f, 'demobilized', state.day) ? 0.04 : 0) + (hasModifier(f, 'refugeeWave', state.day) ? 0.03 : 0);
  f.unemployment = clamp(1 - empT / Math.max(1, empW) + demob, 0, 0.8);
  const hungerShare = fig.hunger / Math.max(1, fig.pop);
  f.poverty = clamp(
    0.12 + (fp - 1) * 0.12 + f.taxes.land * 0.6 + f.taxes.poll * 3 + f.unemployment * 0.7 - (f.spending.welfare - 1) * 0.08 + hungerShare * 1.2 - (f.policies.landReform ? 0.05 : 0),
    0.02,
    0.95,
  );
  f.inequality = clamp(0.32 + (f.policies.merchantCharter ? 0.05 : 0) - (f.policies.landReform ? 0.08 : 0) + f.corruption * 0.35 + f.taxes.poll * 2 - f.taxes.nobles * 1.2, 0.1, 0.9);
  void diff;
  void rng;
}

function lenderReceive(lender: Faction, amount: number) {
  if (amount <= 0) return;
  credit(lender, 'loanReturn', amount);
}

export function creditworthiness(state: GameState, f: Faction): number {
  const annualRev = estimateAnnualRevenue(f);
  const debt = debtOf(f);
  let c = 0.8 - (debt / Math.max(1, annualRev)) * 0.35 - f.creditDefaults * 0.25 + (f.merchantConfidence - 50) * 0.006 + (f.stability - 50) * 0.004;
  if (state.day - f.lastDefaultDay < 720) c -= 0.4;
  if (f.status !== 'ruling') c -= 0.3;
  return clamp(c, 0, 1);
}

export function estimateAnnualRevenue(f: Faction): number {
  let inc = 0;
  const L = Object.keys(f.ledger.income).some((k) => k.endsWith('Tax')) ? f.ledger : f.ledgerPrev;
  for (const [k, v] of Object.entries(L.income)) if (k.endsWith('Tax')) inc += v;
  return Math.max(500, inc * 12);
}

export function loanOffer(state: GameState, f: Faction, lender: 'merchants' | number, amount: number, months: number): { ok: boolean; rate: number; reason?: string } {
  const diff = DIFFICULTY[state.settings.difficulty];
  const cw = creditworthiness(state, f);
  if (lender === 'merchants') {
    if (cw < 0.15) return { ok: false, rate: 0, reason: 'التجار يرفضون الإقراض بعد تخلّف الدولة عن السداد وتدهور ثقتهم' };
    if (amount > f.merchantCapital * 0.8) return { ok: false, rate: 0, reason: 'لا يملك بيوت المال هذا القدر من السيولة' };
    const rate = clamp(0.06 + (1 - cw) * 0.16 + (months > 24 ? 0.015 : 0) + diff.lendingRate + (f.government === 'mercantile' ? -0.015 : 0), 0.04, 0.4);
    return { ok: true, rate };
  }
  const L = state.factions[lender];
  if (!L || !L.alive) return { ok: false, rate: 0, reason: 'لا يوجد مُقرض' };
  return { ok: false, rate: 0, reason: 'الاقتراض من الممالك يتم عبر مقترح دبلوماسي' };
}

export function defaultOnDebt(state: GameState, f: Faction, loans: Faction['loans']) {
  let total = 0;
  for (const l of loans) {
    total += l.principal;
    if (l.lender.kind === 'faction') {
      const L = state.factions[l.lender.id];
      if (L) {
        addMemory(L.relations[f.id], state.day, 'default', -35, 0.1, 'تخلف عن سداد دين');
        L.relations[f.id].trust = Math.max(0, L.relations[f.id].trust - 30);
      }
    } else {
      // domestic bankers lose their capital
      f.merchantCapital = Math.max(0, f.merchantCapital - l.principal * 0.3);
    }
  }
  f.loans = f.loans.filter((l) => !loans.includes(l));
  f.creditDefaults++;
  f.lastDefaultDay = state.day;
  f.merchantConfidence = Math.max(0, f.merchantConfidence - 30);
  f.groups.merchants.loyalty = Math.max(0, f.groups.merchants.loyalty - 25);
  f.legitimacy = Math.max(0, f.legitimacy - 8);
  f.prestige = Math.max(0, f.prestige - 10);
  addModifier(f, 'banking', state.day + 360);
  state.stats.defaults++;
  addEvent(state, 'debt.default', [f.id], 'public', { amount: total }, { important: true });
}

/** Army upkeep in food and attrition is handled in military.ts; this feeds armies from home stocks. */
export function supplyArmies(state: GameState, dt: number) {
  for (const a of state.armies) {
    const need = armyFood(a) * dt;
    const p = state.provinces[a.location];
    const f = state.factions[a.faction];
    let got = 0;
    if (p.controller === a.faction || (p.owner >= 0 && (hasTreaty(state, p.owner, a.faction, 'alliance') || hasTreaty(state, p.owner, a.faction, 'union')))) {
      const local = Math.min(p.food * 0.5, need);
      p.food -= local;
      got += local;
      if (got < need && f && f.granary > 0 && p.controller === a.faction) {
        const g2 = Math.min(f.granary, need - got);
        f.granary -= g2;
        got += g2;
      }
    } else {
      // foraging in hostile or neutral land devastates it
      const forage = Math.min(p.food * 0.6, need);
      p.food -= forage;
      got += forage;
      p.devastation = clamp(p.devastation + (forage / Math.max(1, popTotal(p))) * 0.4 + 0.01 * dt, 0, 1);
    }
    const ratio = need > 0 ? got / need : 1;
    a.supply = clamp(a.supply + (ratio - 1) * dt + (ratio >= 1 ? 0.5 * dt : 0), 0, 3);
    if (ratio < 0.7 && a.supply <= 0.01) {
      a.morale = clamp(a.morale - 0.12 * dt, 0, 1);
      const starve = Math.round(armySize(a) * 0.04 * dt * (1 - ratio));
      state.demo.starved += shrinkArmy(a, starve);
    }
  }
}

export function shrinkArmy(a: { units: Record<string, number> }, n: number) {
  let total = 0;
  for (const u of UNIT_TYPES) total += a.units[u];
  if (total <= 0 || n <= 0) return 0;
  const frac = Math.min(1, n / total);
  let removed = 0;
  for (const u of UNIT_TYPES) {
    const r = Math.round(a.units[u] * frac);
    a.units[u] -= r;
    removed += r;
  }
  return removed;
}
