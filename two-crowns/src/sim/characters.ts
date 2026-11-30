// People: ageing, illness, births, marriages, loyalty, memories, plots,
// coups, assassinations, defections and succession.

import { DAYS_PER_YEAR, DIFFICULTY, PORTFOLIO_STAT } from './constants';
import { pickHeirSimple } from './create';
import { makeName } from './names';
import type { Rng } from './rng';
import type { Character, Faction, GameState, Plot, Portfolio } from './types';
import { PORTFOLIOS } from './types';
import {
  addEvent, addMemory, addModifier, ageOf, armySize, charById, clamp, approach, nextId, seatOfFaction, warsOf, popTotal,
} from './util';
import { killCharacter } from './military';
import { exilePlayer, destroyFaction } from './factions';

const GOV_CENTRAL: Record<string, number> = { central: 1, shura: -0.5, tribal: -0.8, mercantile: 0, justice: 0.2, pious: 0.3 };
const GOV_REFORM: Record<string, number> = { justice: 0.8, mercantile: 0.5, shura: 0.3, central: 0, tribal: -0.6, pious: -0.6 };

export function newCharacter(state: GameState, rng: Rng, fid: number, gender: 'm' | 'f', age: number, role: Character['role'], family: number): Character {
  const nm = makeName(rng, gender);
  const r = () => clamp(rng.normal(0.5, 0.2), 0, 1);
  const st = () => Math.round(clamp(rng.normal(9, 3.5), 1, 20));
  const c: Character = {
    id: state.characters.length,
    ...nm,
    gender,
    born: state.day - Math.round(age * DAYS_PER_YEAR) - rng.int(0, 359),
    faction: fid,
    family,
    role,
    stats: { int: st(), mar: st(), dip: st(), ste: st(), itg: st() },
    pers: { ambition: r(), loyalty: r(), courage: r(), honesty: r(), greed: r(), piety: r(), cruelty: clamp(rng.normal(0.3, 0.2), 0, 1), prudence: r() },
    beliefs: { hawk: clamp(rng.normal(0, 0.45), -1, 1), reform: clamp(rng.normal(0, 0.45), -1, 1), central: clamp(rng.normal(0, 0.45), -1, 1), faithful: clamp(rng.normal(0, 0.45), -1, 1) },
    traits: [],
    reputation: Math.round(clamp(rng.normal(45, 15), 5, 95)),
    wealth: Math.round(rng.range(20, 300)),
    health: clamp(rng.normal(0.85, 0.08), 0.3, 1),
    alive: true,
    loyalty: Math.round(clamp(rng.normal(60, 12), 10, 95)),
    opinionOfRuler: Math.round(rng.normal(10, 15)),
    memories: [],
    spouse: -1,
    parents: [],
    children: [],
    secret: 'none',
    secretTarget: -1,
    exposedTo: [],
    location: fid >= 0 ? state.factions[fid].capital : 0,
    imprisonedBy: -1,
    exiled: false,
    portrait: rng.int(1, 1e9),
    lastPromiseDay: -9999,
  };
  state.characters.push(c);
  return c;
}

function memorySum(c: Character, day: number): number {
  let s = 0;
  for (const m of c.memories) {
    const years = (day - m.day) / DAYS_PER_YEAR;
    s += m.weight * Math.pow(1 - m.decay, Math.max(0, years));
  }
  return s;
}

export function loyaltyTarget(state: GameState, c: Character, f: Faction): number {
  let t = 28 + c.pers.loyalty * 45 + c.opinionOfRuler * 0.2 + (f.legitimacy - 50) * 0.22;
  if (c.office) t += 8;
  if (c.armyId !== undefined) t += 3;
  t -= c.pers.ambition * (100 - f.stability) * 0.22;
  t -= Math.abs(c.beliefs.central - (GOV_CENTRAL[f.government] ?? 0)) * 6;
  t -= Math.abs(c.beliefs.reform - (GOV_REFORM[f.government] ?? 0)) * 6;
  const atWar = warsOf(state, f.id).length > 0;
  if (atWar && c.beliefs.hawk < -0.4) t -= 6;
  if (!atWar && c.beliefs.hawk > 0.5 && c.role === 'commander') t -= 3;
  if (c.secret === 'foreignAgent') t -= 22;
  if (c.secret === 'pretender') t -= 14;
  if (c.family === f.dynasty && c.id !== f.ruler) t += 6;
  t += memorySum(c, state.day);
  if (c.role === 'noble' && f.policies.landReform) t -= 10;
  if (c.role === 'merchant' && f.policies.merchantCharter) t += 8;
  if (c.role === 'cleric' && f.policies.religiousPatronage) t += 10;
  return clamp(t, 0, 100);
}

export function charactersStep(state: GameState, rng: Rng, dt: number) {
  const diff = DIFFICULTY[state.settings.difficulty];
  const n = state.characters.length;
  for (let i = 0; i < n; i++) {
    const c = state.characters[i];
    if (!c.alive) continue;
    const age = ageOf(c, state.day);
    // health & death
    c.health = clamp(c.health - (0.0012 + Math.max(0, age - 50) * 0.00025) * dt, 0, 1);
    const loc = state.provinces[c.location];
    const sickP = (0.004 + (loc ? loc.disease * 0.25 : 0)) * dt;
    if (rng.chance(sickP)) {
      c.health = clamp(c.health - rng.range(0.1, 0.35), 0, 1);
      if (c.role === 'ruler') addEvent(state, 'ruler.ill', [c.faction], 'public', { char: c.id, faction: c.faction });
    } else c.health = clamp(c.health + 0.01 * dt, 0, 0.98 - Math.max(0, age - 40) * 0.008);
    const q = Math.min(0.9, 0.00055 * Math.exp(0.083 * Math.max(0, age)) * (1.7 - c.health) + (c.health < 0.12 ? 0.25 : 0));
    const monthly = 1 - Math.pow(1 - q, dt / 12);
    if (age >= 1 && rng.chance(monthly)) {
      killCharacter(state, c, c.health < 0.3 ? 'illness' : 'age');
      if (c.faction >= 0 && (c.role === 'ruler' || c.role === 'heir' || c.office || c.role === 'commander')) {
        addEvent(state, 'char.death', [c.faction], 'public', { char: c.id, faction: c.faction, role: c.role, office: c.office ?? null, cause: c.deathCause }, { important: c.role === 'ruler' });
      }
      continue;
    }
    if (c.faction < 0) continue;
    const f = state.factions[c.faction];
    if (!f || !f.alive) continue;
    // births
    if (c.gender === 'f' && c.spouse >= 0 && age >= 17 && age <= 42) {
      const sp = state.characters[c.spouse];
      if (sp && sp.alive && rng.chance(0.011 * dt)) {
        const kid = newCharacter(state, rng, c.faction, rng.chance(0.5) ? 'm' : 'f', 0, 'family', sp.gender === 'm' ? sp.family : c.family);
        kid.father = sp.gender === 'm' ? sp.name : c.name;
        kid.nisba = sp.gender === 'm' ? sp.nisba : c.nisba;
        kid.parents = [c.id, sp.id];
        kid.loyalty = 70;
        c.children.push(kid.id);
        sp.children.push(kid.id);
        if (sp.id === f.ruler || c.id === f.ruler) {
          addEvent(state, 'royal.birth', [f.id], 'public', { child: kid.id, faction: f.id, parent: f.ruler }, { important: !!f.seat });
          f.legitimacy = clamp(f.legitimacy + 3, 0, 100);
        }
      }
    }
    // marriages among the nobility (never forced on the two player sovereigns)
    if (c.spouse < 0 && age >= 18 && age <= 45 && c.role !== 'ruler' && !(c.id === f.ruler) && rng.chance(0.003 * dt)) {
      const cand = state.characters.find(
        (o) => o.alive && o.faction === c.faction && o.spouse < 0 && o.gender !== c.gender && o.family !== c.family && o.role !== 'ruler' && Math.abs(ageOf(o, state.day) - age) < 12 && ageOf(o, state.day) >= 18,
      );
      if (cand) {
        c.spouse = cand.id;
        cand.spouse = c.id;
      }
    }
    if (c.id === f.ruler) {
      c.loyalty = 100;
      continue;
    }
    // opinion of the ruler and loyalty
    const ruler = charById(state, f.ruler);
    let opT = 10 + memorySum(c, state.day) * 0.6;
    if (ruler) {
      if (ruler.traits.includes('عادل') && c.pers.honesty > 0.5) opT += 8;
      if (ruler.traits.includes('قاسٍ')) opT -= 6 + c.pers.cruelty * -6;
      if (ruler.traits.includes('كريم') && c.pers.greed > 0.5) opT += 6;
      if (ruler.traits.includes('تقي') && c.pers.piety > 0.6) opT += 8;
    }
    c.opinionOfRuler = clamp(approach(c.opinionOfRuler, opT, 0.08 * dt), -100, 100);
    c.loyalty = clamp(approach(c.loyalty, loyaltyTarget(state, c, f), 0.08 * dt), 0, 100);
    // wealth
    if (c.office) c.wealth += 6 * dt;
    if (c.role === 'merchant') c.wealth += Math.max(0, f.merchantConfidence - 40) * 0.6 * dt;
    // plotting
    if (c.imprisonedBy < 0 && !c.exiled && age >= 18) maybeStartPlot(state, rng, c, f, diff.eventRate);
  }
  // imprisoned characters: ransom, escape or death in prison
  for (const c of state.characters) {
    if (!c.alive || c.imprisonedBy < 0) continue;
    if (rng.chance(0.015 * dt)) {
      c.imprisonedBy = -1;
      const home = state.factions[c.faction];
      if (home && home.status === 'captive' && home.ruler === c.id) {
        home.status = 'ruling';
        home.statusSince = state.day;
      }
      addEvent(state, 'char.escaped', [c.faction], 'public', { char: c.id, faction: c.faction });
    }
  }
  plotsStep(state, rng, dt);
  replenishCourts(state, rng, dt);
}

function maybeStartPlot(state: GameState, rng: Rng, c: Character, f: Faction, rate: number) {
  if (c.loyalty > 42 || c.pers.ambition < 0.45) return;
  if (state.plots.some((p) => p.leader === c.id)) return;
  const disloyal = (42 - c.loyalty) / 42;
  let p = 0.006 * rate * c.pers.ambition * c.pers.ambition * disloyal * Math.max(0.2, 1.8 - f.stability / 50);
  if (c.secret === 'pretender') p *= 2.5;
  if (c.secret === 'foreignAgent') p *= 1.8;
  if (!rng.chance(p)) return;
  let kind: Plot['kind'] = 'coup';
  let target = f.ruler;
  const seat = c.location;
  const seatProv = state.provinces[seat];
  if (c.role === 'noble' && seatProv && seatProv.owner === f.id && seat !== f.capital && seatProv.unrest > 40) {
    kind = 'separatism';
    target = seat;
  } else if (c.role === 'commander' && c.armyId !== undefined && c.secret === 'foreignAgent') {
    kind = 'defection';
    target = c.armyId;
  } else if (c.pers.cruelty > 0.55 && c.stats.itg > 11) kind = 'assassination';
  else if (c.role === 'minister' && c.pers.greed > 0.65 && c.secret === 'none') {
    c.secret = 'embezzler';
    return;
  }
  const plot: Plot = {
    id: nextId(state),
    kind,
    faction: f.id,
    leader: c.id,
    members: [],
    target,
    backer: c.secret === 'foreignAgent' ? c.secretTarget : -1,
    progress: 0,
    start: state.day,
    discovered: [],
    warnings: 0,
  };
  state.plots.push(plot);
}

function plotPower(state: GameState, plot: Plot): number {
  let pw = 0;
  for (const id of [plot.leader, ...plot.members]) {
    const c = state.characters[id];
    if (!c || !c.alive || c.imprisonedBy >= 0) continue;
    pw += 8 + c.stats.itg * 0.6 + c.reputation * 0.1;
    if (c.armyId !== undefined) {
      const a = state.armies.find((x) => x.id === c.armyId);
      if (a) pw += (armySize(a) / 400) * (1 - a.loyalty * 0.6);
    }
    if (c.role === 'noble') pw += 6;
    if (c.family === state.factions[plot.faction].dynasty) pw += 10;
  }
  if (plot.backer >= 0) pw += 15;
  return pw;
}

function crownDefense(state: GameState, f: Faction): number {
  let d = f.legitimacy * 0.6 + f.groups.soldiers.loyalty * 0.4;
  for (const a of state.armies) if (a.faction === f.id && a.location === f.capital) d += (armySize(a) / 300) * a.loyalty * (a.units.guards > 0 ? 1.4 : 1);
  return d;
}

function plotsStep(state: GameState, rng: Rng, dt: number) {
  for (const plot of [...state.plots]) {
    const f = state.factions[plot.faction];
    const leader = state.characters[plot.leader];
    if (!f || !f.alive || !leader || !leader.alive || leader.imprisonedBy >= 0 || leader.faction !== f.id || leader.loyalty > 60) {
      state.plots = state.plots.filter((p) => p !== plot);
      continue;
    }
    // recruitment
    if (rng.chance(0.25 * dt)) {
      const cand = state.characters.find((c) => c.alive && c.faction === f.id && c.id !== f.ruler && c.id !== leader.id && c.loyalty < 40 && !plot.members.includes(c.id) && c.imprisonedBy < 0);
      if (cand) plot.members.push(cand.id);
    }
    plot.progress += (3 + leader.stats.itg * 0.5 + plot.members.length * 2 + (plot.backer >= 0 ? 4 : 0)) * dt * rng.range(0.6, 1.4);
    // discovery by the realm's intelligence service
    const spy = charById(state, f.council.intelligence);
    const spyQ = spy && spy.alive && spy.imprisonedBy < 0 ? spy.stats.itg : 3;
    const spyHonest = spy ? spy.secret !== 'foreignAgent' || spy.secretTarget !== plot.backer : true;
    const pd = (0.02 + spyQ * 0.009) * f.spending.intel * (1 - leader.stats.itg / 35) * dt * (spyHonest ? 1 : 0.2);
    if (!plot.discovered.includes(f.id) && rng.chance(pd)) {
      plot.discovered.push(f.id);
      addEvent(state, 'plot.discovered', [f.id], [f.id], { plot: plot.id, kind: plot.kind, leader: leader.id, members: plot.members.slice(), progress: Math.round(plot.progress) }, { important: true });
      addIntel(state, f.id, -1, 'plot', `كشف ديوان الخبر مؤامرة (${PLOT_AR[plot.kind]}) يقودها ${leader.name} ${leader.gender === 'm' ? 'بن' : 'بنت'} ${leader.father}، وقد بلغت ${Math.round(plot.progress)}٪ من استعدادها.`, 0.9, true, { plot: plot.id, leader: leader.id });
    } else if (!plot.discovered.includes(f.id) && rng.chance(0.18 * dt)) {
      // warning signs: sometimes true, sometimes pointing at the wrong person
      plot.warnings++;
      const accurate = rng.chance(0.35 + spyQ * 0.03);
      let suspect = leader;
      if (!accurate) {
        const innocents = state.characters.filter((c) => c.alive && c.faction === f.id && c.id !== f.ruler && c.id !== leader.id && (c.role === 'minister' || c.role === 'noble' || c.role === 'commander'));
        if (innocents.length) suspect = rng.pick(innocents);
      }
      addIntel(
        state,
        f.id,
        -1,
        'rumor',
        rng.pick([
          `همسات في الأسواق عن اجتماعات ليلية في دار ${suspect.name} ${suspect.gender === 'm' ? 'بن' : 'بنت'} ${suspect.father}.`,
          `أحد الخدم يزعم أن ${suspect.name} يكثر من مراسلة رجال خارج البلاط.`,
          `رسائل مختومة بغير ختم الديوان شوهدت في يد أعوان ${suspect.name}.`,
          `حرس الباب يلاحظون زوّارًا غرباء يدخلون قصر ${suspect.name} بعد العشاء.`,
        ]),
        clamp(0.3 + spyQ * 0.025, 0.2, 0.8),
        accurate,
        { suspect: suspect.id },
      );
    }
    if (plot.progress >= 100) executePlot(state, rng, plot);
  }
}

export const PLOT_AR: Record<Plot['kind'], string> = {
  coup: 'انقلاب على العرش',
  assassination: 'اغتيال',
  defection: 'انشقاق',
  separatism: 'انفصال إقليم',
  embezzlement: 'اختلاس',
  mutiny: 'تمرد عسكري',
};

export function addIntel(state: GameState, owner: number, about: number, kind: GameState['intel'][number]['kind'], text: string, reliability: number, truth: boolean, data?: Record<string, any>) {
  state.intel.push({ id: nextId(state), day: state.day, faction: owner, about, kind, text, reliability, truth, data });
  // keep the archive bounded per realm
  if (state.intel.length > 3000) state.intel.splice(0, state.intel.length - 3000);
}

function executePlot(state: GameState, rng: Rng, plot: Plot) {
  state.plots = state.plots.filter((p) => p !== plot);
  const f = state.factions[plot.faction];
  const leader = state.characters[plot.leader];
  const seat = seatOfFaction(state, f.id);
  if (plot.kind === 'coup' || plot.kind === 'mutiny') {
    const power = plotPower(state, plot);
    const def = crownDefense(state, f);
    const chance = clamp(power / (power + def) - (plot.discovered.includes(f.id) ? 0.15 : 0), 0.05, 0.85);
    if (rng.chance(chance)) {
      state.stats.coups++;
      const oldRuler = charById(state, f.ruler);
      addEvent(state, 'coup.success', [f.id], 'public', { faction: f.id, leader: leader.id, oldRuler: oldRuler?.id ?? -1, seat }, { important: true, cinematic: 'betrayal' });
      if (seat) {
        // the crown flees into exile (or is captured)
        if (oldRuler && rng.chance(0.25)) {
          oldRuler.imprisonedBy = -1;
        }
        exilePlayer(state, rng, f, leader.id, 'coup');
      } else {
        if (oldRuler) {
          if (rng.chance(0.4)) killCharacter(state, oldRuler, 'coup');
          else {
            oldRuler.exiled = true;
            oldRuler.role = 'family';
          }
        }
        f.ruler = leader.id;
        leader.role = 'ruler';
        leader.office = undefined;
        leader.loyalty = 100;
        f.dynasty = leader.family;
        f.heir = pickHeirSimple(state, f);
        addModifier(f, 'usurper', state.day + 4 * DAYS_PER_YEAR);
        f.legitimacy = clamp(f.legitimacy - 20, 0, 100);
      }
    } else {
      addEvent(state, 'coup.failed', [f.id], 'public', { faction: f.id, leader: leader.id, seat }, { important: true });
      leader.imprisonedBy = f.id;
      for (const m of plot.members) {
        const c = state.characters[m];
        if (c && rng.chance(0.5)) c.imprisonedBy = f.id;
      }
      f.legitimacy = clamp(f.legitimacy + 2, 0, 100);
    }
  } else if (plot.kind === 'assassination') {
    const target = charById(state, plot.target);
    if (!target || !target.alive) return;
    const spy = charById(state, f.council.intelligence);
    const chance = clamp(0.32 + (leader.stats.itg - (spy?.stats.itg ?? 5)) * 0.03 - (plot.discovered.includes(f.id) ? 0.2 : 0), 0.05, 0.75);
    if (rng.chance(chance)) {
      killCharacter(state, target, 'assassination');
      addEvent(state, 'assassination', [f.id], 'public', { faction: f.id, target: target.id, backer: plot.backer, leader: leader.id }, { important: true, cinematic: target.id === f.ruler ? 'death' : 'betrayal' });
    } else {
      leader.imprisonedBy = f.id;
      addEvent(state, 'assassination.failed', [f.id], 'public', { faction: f.id, target: target.id, leader: leader.id, backer: plot.backer }, { important: true });
      if (plot.backer >= 0) {
        const b = state.factions[plot.backer];
        if (b) {
          addMemory(f.relations[b.id], state.day, 'assassinationAttempt', -50, 0.08, 'محاولة اغتيال');
          f.relations[b.id].claimProvinces = f.relations[b.id].claimProvinces;
        }
      }
    }
  } else if (plot.kind === 'separatism') {
    const p = state.provinces[plot.target];
    if (p && p.owner === f.id && !p.rebels) {
      p.rebels = { strength: Math.round(popTotal(p) * 0.03), cause: 'separatist', leader: leader.id, progress: 30, since: state.day };
      addEvent(state, 'separatism', [f.id], 'public', { faction: f.id, prov: p.id, leader: leader.id }, { important: true });
    }
  } else if (plot.kind === 'defection') {
    const a = state.armies.find((x) => x.id === plot.target);
    const to = plot.backer;
    if (a && to >= 0 && state.factions[to]?.alive) {
      a.faction = to;
      leader.faction = to;
      a.path = [];
      addEvent(state, 'defection', [f.id, to], 'public', { from: f.id, to, leader: leader.id, army: a.name, men: armySize(a) }, { important: true, cinematic: 'betrayal' });
    }
  }
}

/** Succession when a ruler dies, plus regency end and captivity. */
export function successionStep(state: GameState, rng: Rng) {
  for (const f of state.factions) {
    if (!f.alive) continue;
    const ruler = charById(state, f.ruler);
    if (ruler && ruler.alive) {
      if (f.status === 'regency' && ageOf(ruler, state.day) >= 16) {
        f.status = 'ruling';
        f.statusSince = state.day;
        addEvent(state, 'regency.end', [f.id], 'public', { faction: f.id, ruler: ruler.id });
      }
      if (f.status === 'captive' && ruler.imprisonedBy < 0) {
        f.status = 'ruling';
        f.statusSince = state.day;
      }
      if (ruler.imprisonedBy >= 0 && f.status === 'ruling') {
        f.status = 'captive';
        f.statusSince = state.day;
      }
      if (f.heir < 0 || !charById(state, f.heir)?.alive) f.heir = pickHeirSimple(state, f);
      continue;
    }
    // the ruler is dead
    state.stats.rulersDied++;
    const seat = seatOfFaction(state, f.id);
    // a designated heir (if still alive and of this house) takes precedence over the default law
    const designated = charById(state, f.heir);
    const heirId = designated && designated.alive && designated.faction === f.id && designated.imprisonedBy < 0 ? designated.id : pickHeirSimple(state, f);
    const heir = charById(state, heirId);
    if (!heir) {
      if (seat) {
        destroyFaction(state, f, 'noHeir');
        continue;
      }
      // a great house takes the throne
      const nobles = state.characters.filter((c) => c.alive && c.faction === f.id && (c.role === 'noble' || c.role === 'minister' || c.role === 'commander') && ageOf(c, state.day) >= 20);
      if (!nobles.length) {
        destroyFaction(state, f, 'noHeir');
        continue;
      }
      nobles.sort((a, b) => b.reputation + b.stats.dip - (a.reputation + a.stats.dip));
      const nr = nobles[0];
      nr.role = 'ruler';
      nr.office = undefined;
      f.ruler = nr.id;
      f.dynasty = nr.family;
      f.legitimacy = clamp(f.legitimacy - 15, 0, 100);
      addModifier(f, 'usurper', state.day + 2 * DAYS_PER_YEAR);
      addEvent(state, 'dynasty.change', [f.id], 'public', { faction: f.id, ruler: nr.id, oldRuler: ruler?.id ?? -1 }, { important: true });
      f.heir = pickHeirSimple(state, f);
      continue;
    }
    for (const port of PORTFOLIOS) if (f.council[port] === heir.id) f.council[port] = -1;
    heir.role = 'ruler';
    heir.office = undefined;
    heir.loyalty = 100;
    heir.faction = f.id;
    f.ruler = heir.id;
    const age = ageOf(heir, state.day);
    if (age < 16) {
      f.status = 'regency';
      f.statusSince = state.day;
    } else if (f.status !== 'exile') f.status = heir.imprisonedBy >= 0 ? 'captive' : 'ruling';
    f.legitimacy = clamp(f.legitimacy - (age < 16 ? 10 : 4), 0, 100);
    f.heir = pickHeirSimple(state, f);
    if (seat) state.players[seat].title = `${heir.gender === 'f' ? f.title.f : f.title.m} ${heir.name}`;
    addEvent(state, 'succession', [f.id], 'public', { faction: f.id, ruler: heir.id, oldRuler: ruler?.id ?? -1, age, seat, regency: age < 16 }, { important: true, cinematic: seat ? 'coronation' : undefined });
    // a rival claimant may contest a weak succession
    const rivals = state.characters.filter(
      (c) => c.alive && c.faction === f.id && c.family === f.dynasty && c.id !== heir.id && ageOf(c, state.day) >= 18 && c.pers.ambition > 0.6 && c.imprisonedBy < 0,
    );
    if (rivals.length && (age < 16 || f.succession === 'elective' || f.legitimacy < 45) && rng.chance(0.55)) {
      const rival = rivals[0];
      rival.secret = 'pretender';
      rival.loyalty = Math.min(rival.loyalty, 25);
      state.plots.push({ id: nextId(state), kind: 'coup', faction: f.id, leader: rival.id, members: [], target: heir.id, backer: -1, progress: 45, start: state.day, discovered: [f.id], warnings: 1 });
      addEvent(state, 'succession.dispute', [f.id], 'public', { faction: f.id, rival: rival.id, ruler: heir.id }, { important: true });
      // provinces where the pretender is popular rise for him
      const prov = state.provinces.filter((p) => p.owner === f.id && p.id !== f.capital && p.loyalty < 55);
      for (const p of prov.slice(0, 2)) if (!p.rebels) p.rebels = { strength: Math.round(popTotal(p) * 0.02), cause: 'pretender', leader: rival.id, progress: 20, since: state.day };
    }
  }
}

function replenishCourts(state: GameState, rng: Rng, dt: number) {
  for (const f of state.factions) {
    if (!f.alive || f.status === 'exile') continue;
    const court = state.characters.filter((c) => c.alive && c.faction === f.id && c.imprisonedBy < 0);
    const idle = court.filter((c) => (c.role === 'courtier' || c.role === 'noble') && !c.office && ageOf(c, state.day) >= 20);
    if (idle.length < 4 && rng.chance(0.25 * dt)) {
      const fams = state.families.filter((x) => x.faction === f.id);
      const fam = fams.length ? rng.pick(fams).id : f.dynasty;
      newCharacter(state, rng, f.id, rng.chance(0.75) ? 'm' : 'f', rng.int(22, 45), 'courtier', fam);
    }
    const commanders = court.filter((c) => c.role === 'commander');
    const armies = state.armies.filter((a) => a.faction === f.id);
    if (commanders.length < Math.min(4, armies.length + 1) && rng.chance(0.15 * dt)) {
      const fams = state.families.filter((x) => x.faction === f.id);
      const c = newCharacter(state, rng, f.id, rng.chance(0.9) ? 'm' : 'f', rng.int(24, 45), 'commander', fams.length ? rng.pick(fams).id : f.dynasty);
      c.stats.mar = Math.max(c.stats.mar, Math.round(rng.range(8, 15)));
    }
    // children come of age as courtiers
    for (const c of court) if (c.role === 'family' && ageOf(c, state.day) === 18 && c.family !== f.dynasty) c.role = 'courtier';
  }
}

/** Candidates for an office, ranked by competence in that portfolio. */
export function candidatesFor(state: GameState, f: Faction, office: Portfolio): Character[] {
  const st = PORTFOLIO_STAT[office];
  return state.characters
    .filter((c) => c.alive && c.faction === f.id && c.id !== f.ruler && c.imprisonedBy < 0 && !c.exiled && !c.office && ageOf(c, state.day) >= 18 && c.role !== 'consort')
    .sort((a, b) => b.stats[st] - a.stats[st])
    .slice(0, 6);
}

/** NPC realms fill vacant offices and armies' commands. */
export function npcAppointments(state: GameState, f: Faction) {
  for (const port of PORTFOLIOS) {
    const cur = charById(state, f.council[port]);
    if (cur && cur.alive && cur.imprisonedBy < 0 && cur.faction === f.id) continue;
    f.council[port] = -1;
    const cand = candidatesFor(state, f, port)[0];
    if (cand) {
      f.council[port] = cand.id;
      cand.office = port;
      cand.role = 'minister';
    }
  }
  for (const a of state.armies) {
    if (a.faction !== f.id) continue;
    const c = charById(state, a.commander);
    if (c && c.alive && c.imprisonedBy < 0 && c.faction === f.id) continue;
    const cand = state.characters.filter((x) => x.alive && x.faction === f.id && x.role === 'commander' && x.armyId === undefined && x.imprisonedBy < 0).sort((x, y) => y.stats.mar - x.stats.mar)[0];
    a.commander = cand ? cand.id : -1;
    if (cand) cand.armyId = a.id;
  }
}

export { killCharacter };
