// Campaign creation: geography -> provinces -> realms -> people -> opening crises.

import { BUILDING_INFO, DAYS_PER_YEAR, DIFFICULTY, FOREVER, GOVERNMENTS, KIND_TITLE, TERRAIN } from './constants';
import { CULTURES, FAITHS, HOUSE, KINGDOM_NAMES, makeName, regionName, townName } from './names';
import { Rng, hashNoise, seedFromString } from './rng';
import { financeStep, foodStep, updateTradeRoutes } from './economy';
import type {
  AIPersonality, Army, Beliefs, Building, Character, CharRole, Emblem, Faction, FactionKind, Family, GameState, Geo,
  Government, Group, Personality, Portfolio, Province, Relation, Seat, Settings, SuccessionLaw, Treaty,
} from './types';
import { BUILDINGS, GROUPS, PORTFOLIOS, STATE_VERSION } from './types';
import { emptyPop, emptyUnits, popTotal, clamp, dist, findPath } from './util';
import { generateGeography, geoFromCells, type Cell } from './worldgen';

export interface PlayerSetup {
  kingdomName?: string;
  capitalName?: string;
  government?: Government;
  emblem?: Partial<Emblem>;
  dynastyName?: string;
}

export interface CreateOptions {
  seed: string;
  settings: Settings;
  saud?: PlayerSetup;
  lina?: PlayerSetup;
  createdAt?: number;
}

const FACTION_COLORS = [
  '#7a2e2e', '#2e5a3a', '#2f4f7a', '#8a6a1f', '#5c3a6e', '#2c6d6a', '#8c4a2b', '#4a5a24', '#6e2f4f', '#3d4f5e',
  '#7d5c2e', '#355e7d', '#6b3b2a', '#4b6b4b', '#7a4060', '#56602c', '#2e4e4e', '#704a1a', '#3f3f6e', '#6a5040',
];
const EMBLEM_SHAPES: Emblem['shape'][] = ['crescent', 'star', 'falcon', 'palm', 'sword', 'lion', 'tower', 'rose', 'sun', 'horse', 'ship', 'key'];
const DIVISIONS: Emblem['division'][] = ['plain', 'bend', 'chief', 'pale', 'border', 'chevron'];

const TRAITS_POS = ['عادل', 'كريم', 'شجاع', 'حكيم', 'صبور', 'تقي', 'مثقف', 'داهية', 'حازم', 'متواضع', 'وفيّ'];
const TRAITS_NEG = ['طموح', 'متكبر', 'متهور', 'جشع', 'ماكر', 'قاسٍ', 'كسول', 'متردد', 'غيور', 'مسرف'];

interface KindSpec {
  kind: FactionKind;
  size: number;
  pref: Partial<Record<string, number>>;
}

function makeRelation(): Relation {
  return { opinion: 0, trust: 50, memories: [], truceUntil: 0, embargo: false, claimProvinces: [], lastGiftDay: -9999, envoyUntil: 0 };
}

function personality(rng: Rng, bias: Partial<Personality> = {}): Personality {
  const r = () => clamp(rng.normal(0.5, 0.2), 0, 1);
  return {
    ambition: clamp(bias.ambition ?? r(), 0, 1),
    loyalty: clamp(bias.loyalty ?? r(), 0, 1),
    courage: clamp(bias.courage ?? r(), 0, 1),
    honesty: clamp(bias.honesty ?? r(), 0, 1),
    greed: clamp(bias.greed ?? r(), 0, 1),
    piety: clamp(bias.piety ?? r(), 0, 1),
    cruelty: clamp(bias.cruelty ?? clamp(rng.normal(0.3, 0.2), 0, 1), 0, 1),
    prudence: clamp(bias.prudence ?? r(), 0, 1),
  };
}

function beliefs(rng: Rng): Beliefs {
  const r = () => clamp(rng.normal(0, 0.45), -1, 1);
  return { hawk: r(), reform: r(), central: r(), faithful: r() };
}

function stat(rng: Rng, mean = 9, sd = 3.5) {
  return Math.round(clamp(rng.normal(mean, sd), 1, 20));
}

export function createGame(opts: CreateOptions): { state: GameState; geo: Geo } {
  const rng = Rng.fromSeed(opts.seed);
  const diff = DIFFICULTY[opts.settings.difficulty];
  let attempt = 0;
  // geography + realm placement; retry until the opening is valid
  for (;;) {
    attempt++;
    const sub = rng.fork('world' + attempt);
    const geoRes = generateGeography(opts.seed + ':' + attempt, sub);
    const land = geoRes.cells.filter((c) => c.terrain !== 'sea');
    if (land.length < 150) continue;
    const placed = placeRealms(geoRes.cells, sub, opts);
    if (!placed && attempt < 60) continue;
    if (!placed) throw new Error('could not place realms');
    const geoVersion = `${opts.seed}:${attempt}`;
    const geo = geoFromCells(geoVersion, geoRes);
    const state = buildState(opts, geoRes.cells, placed, sub, geoVersion, diff.startDebt);
    return { state, geo };
  }
}

interface Placement {
  owner: number[]; // per cell
  specs: (KindSpec & { capital: number; nameIdx: number; isPlayer?: Seat })[];
}

function terrainCost(t: string, kind: FactionKind): number {
  const base: Record<string, number> = { plains: 1, valley: 1, oasis: 1.3, steppe: 1.6, hills: 2, desert: 2.8, marsh: 2.2, mountains: 3.5, sea: 999 };
  let c = base[t] ?? 2;
  if (kind === 'tribal' && (t === 'desert' || t === 'steppe' || t === 'oasis')) c *= 0.45;
  if (kind === 'imamate' && (t === 'mountains' || t === 'hills')) c *= 0.4;
  return c;
}

function placeRealms(cells: Cell[], rng: Rng, opts: CreateOptions): Placement | null {
  const land = cells.filter((c) => c.terrain !== 'sea');
  const fert = (c: Cell) => TERRAIN[c.terrain].capacity * (c.river ? 1.3 : 1) * (c.coastal ? 1.1 : 1);
  const good = land.filter((c) => fert(c) >= 0.9 && c.x > 160 && c.x < 1440 && c.y > 130 && c.y < 870);
  if (good.length < 10) return null;

  // players: two good cells 250-420 apart in the central band
  let saudCap = -1;
  let linaCap = -1;
  for (let i = 0; i < 200 && saudCap < 0; i++) {
    const a = rng.pick(good);
    if (a.x < 380 || a.x > 1220 || a.y < 220 || a.y > 780) continue;
    const cand = good.filter((b) => b.id !== a.id && dist(a, b) > 220 && dist(a, b) < 380);
    if (!cand.length) continue;
    const b = rng.pick(cand);
    saudCap = a.id;
    linaCap = b.id;
  }
  if (saudCap < 0) return null;

  const mid = { x: (cells[saudCap].x + cells[linaCap].x) / 2, y: (cells[saudCap].y + cells[linaCap].y) / 2 };
  const empireCands = land.filter((c) => fert(c) >= 0.75 && dist(c, mid) > 380 && dist(c, mid) < 600);
  if (!empireCands.length) return null;
  const empireCap = rng.pick(empireCands).id;

  // NPC realm roster
  const roster: KindSpec[] = [
    { kind: 'empire', size: 26, pref: {} },
    { kind: 'sultanate', size: 15, pref: {} },
    { kind: 'sultanate', size: 11, pref: {} },
    { kind: 'kingdom', size: 10, pref: {} },
    { kind: 'kingdom', size: 9, pref: {} },
    { kind: 'kingdom', size: 9, pref: {} },
    { kind: 'emirate', size: 7, pref: {} },
    { kind: 'emirate', size: 6, pref: {} },
    { kind: 'emirate', size: 6, pref: {} },
    { kind: 'emirate', size: 5, pref: {} },
    { kind: 'tribal', size: 9, pref: { desert: 3, steppe: 3, oasis: 3 } },
    { kind: 'tribal', size: 8, pref: { desert: 3, steppe: 3, oasis: 3 } },
    { kind: 'tribal', size: 7, pref: { desert: 3, steppe: 3, oasis: 3 } },
    { kind: 'imamate', size: 6, pref: { mountains: 4, hills: 3 } },
    { kind: 'republic', size: 3, pref: { coastal: 5 } },
    { kind: 'citystate', size: 2, pref: { coastal: 5 } },
    { kind: 'citystate', size: 2, pref: { coastal: 5 } },
  ];
  // scale realm sizes to the available land (leave ~15% unclaimed wilderness)
  const totalTarget = roster.reduce((a, r) => a + r.size, 0) + 18;
  const scale = Math.max(0.8, Math.min(1.5, (land.length * 0.85) / totalTarget));
  for (const r of roster) r.size = Math.max(2, Math.round(r.size * scale));
  const playerSize = Math.round(9 * Math.min(1.25, scale));
  const nameIdxByKind: Record<string, number[]> = {};
  KINGDOM_NAMES.forEach((k, i) => (nameIdxByKind[k.kind] ??= []).push(i));
  const usedNames = new Set<number>();
  const takeName = (kind: string) => {
    const opts2 = (nameIdxByKind[kind] ?? []).filter((i) => !usedNames.has(i));
    const i = opts2.length ? opts2[0] : KINGDOM_NAMES.findIndex((_, j) => !usedNames.has(j));
    usedNames.add(i);
    return i;
  };

  const specs: Placement['specs'] = [];
  specs.push({ kind: 'kingdom', size: playerSize, pref: {}, capital: saudCap, nameIdx: -1, isPlayer: 'saud' });
  specs.push({ kind: 'kingdom', size: playerSize, pref: {}, capital: linaCap, nameIdx: -1, isPlayer: 'lina' });
  specs.push({ ...roster[0], capital: empireCap, nameIdx: takeName('empire') });
  const caps = [saudCap, linaCap, empireCap];
  for (const r of roster.slice(1)) {
    const cands = land.filter((c) => {
      if (caps.some((k) => dist(cells[k], c) < (r.kind === 'citystate' || r.kind === 'republic' ? 150 : 190))) return false;
      if (r.pref.coastal && !c.coastal) return false;
      return true;
    });
    if (!cands.length) continue;
    const pick = rng.weighted(cands, (c) => {
      let w = 0.2 + fert(c);
      for (const [t, m] of Object.entries(r.pref)) if (c.terrain === t) w *= m ?? 1;
      return w;
    });
    if (!pick) continue;
    caps.push(pick.id);
    specs.push({ ...r, capital: pick.id, nameIdx: takeName(r.kind) });
  }
  if (specs.length < 15) return null;

  // multi-source Dijkstra growth with target sizes
  const owner = new Array(cells.length).fill(-1);
  const counts = new Array(specs.length).fill(0);
  const heap: [number, number, number][] = []; // cost, cell, faction
  const push = (x: [number, number, number]) => {
    heap.push(x);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  specs.forEach((s, fi) => push([0, s.capital, fi]));
  while (heap.length) {
    const [cost, cid, fi] = pop();
    if (owner[cid] >= 0) continue;
    if (counts[fi] >= specs[fi].size) continue;
    owner[cid] = fi;
    counts[fi]++;
    for (const n of cells[cid].neighbors) {
      const nc = cells[n];
      if (nc.terrain === 'sea' || owner[n] >= 0) continue;
      push([cost + terrainCost(nc.terrain, specs[fi].kind) + hashNoise(opts.seed, cid, n) * 0.4, n, fi]);
    }
  }

  // constraints: players share a border; the empire borders at least one player
  const borders = (a: number, b: number) => cells.some((c) => owner[c.id] === a && c.neighbors.some((n) => owner[n] === b));
  if (!borders(0, 1)) return null;
  if (!borders(2, 0) && !borders(2, 1)) {
    // allow one realm between them, but then the empire must be within 2 steps
    return null;
  }
  if (counts[0] < 7 || counts[1] < 7) return null;
  return { owner, specs };
}

function emblemFor(rng: Rng, color: string, custom?: Partial<Emblem>): Emblem {
  return {
    shape: custom?.shape ?? rng.pick(EMBLEM_SHAPES),
    field: custom?.field ?? color,
    accent: custom?.accent ?? rng.pick(['#d8b45a', '#e8dcc0', '#c9a24a', '#f0e6cf']),
    division: custom?.division ?? rng.pick(DIVISIONS),
  };
}

function aiFor(rng: Rng, kind: FactionKind): AIPersonality {
  const r = () => clamp(rng.normal(0.5, 0.2), 0.05, 0.95);
  const p = { aggression: r(), greed: r(), honor: r(), caution: r(), diplomacy: r(), zeal: r() };
  if (kind === 'empire') p.aggression = clamp(p.aggression + 0.25, 0, 1);
  if (kind === 'tribal') p.aggression = clamp(p.aggression + 0.1, 0, 1);
  if (kind === 'republic' || kind === 'citystate') {
    p.aggression *= 0.5;
    p.diplomacy = clamp(p.diplomacy + 0.2, 0, 1);
  }
  if (kind === 'imamate') p.zeal = clamp(p.zeal + 0.3, 0, 1);
  return p;
}

function buildState(opts: CreateOptions, cells: Cell[], pl: Placement, rng: Rng, geoVersion: string, debtMult: number): GameState {
  const startYear = 600 + rng.int(0, 180);
  const day = 0;
  const usedTown = new Set<string>();
  const usedRegion = new Set<string>();

  const provinces: Province[] = cells.map((c) => {
    const cap = TERRAIN[c.terrain].capacity * (c.river ? 1.35 : 1) * (c.coastal ? 1.12 : 1);
    const base = c.terrain === 'sea' ? 0 : Math.round((22000 + 70000 * cap) * rng.range(0.75, 1.25));
    const p: Province = {
      id: c.id,
      name: c.terrain === 'sea' ? '' : regionName(rng, c.terrain, usedRegion),
      terrain: c.terrain,
      x: c.x,
      y: c.y,
      neighbors: c.neighbors.filter((n) => cells[n].terrain !== 'sea'),
      seaNeighbors: c.neighbors.filter((n) => cells[n].terrain === 'sea'),
      elevation: c.elevation,
      moisture: c.moisture,
      river: c.river,
      coastal: c.coastal,
      climate: c.climate,
      settlement: { name: '', kind: c.terrain === 'sea' ? 'none' : 'village' },
      owner: -1,
      controller: -1,
      cores: [],
      culture: 0,
      faith: 0,
      pop: emptyPop(),
      farmland: c.terrain === 'sea' ? 0 : rng.range(0.55, 0.85),
      buildings: Object.fromEntries(BUILDINGS.map((b) => [b, 0])) as Record<Building, number>,
      devastation: 0,
      food: 0,
      unrest: rng.range(5, 25),
      loyalty: rng.range(50, 75),
      disease: 0,
      immunity: rng.range(0.05, 0.2),
      literacy: rng.range(0.04, 0.12),
      health: rng.range(0.45, 0.65),
      trade: 0,
      prosperity: rng.range(0.35, 0.6),
      famine: 0,
      hungerShare: 0,
      refugees: 0,
      lastOwnerChange: -9999,
      ownerHistory: [],
    };
    if (base > 0) {
      const urban = c.coastal ? 0.16 : c.river ? 0.13 : 0.08;
      p.pop.farmers = Math.round(base * (0.83 - urban));
      p.pop.artisans = Math.round(base * urban * 0.62);
      p.pop.merchants = Math.round(base * (0.022 + urban * 0.18));
      p.pop.nobles = Math.round(base * 0.011);
      p.pop.clergy = Math.round(base * 0.018);
      p.pop.scholars = Math.round(base * 0.007);
      p.pop.officials = Math.round(base * 0.012);
      p.food = popTotal(p) * rng.range(3, 6);
    }
    return p;
  });

  // settlements ranked by population
  const landProv = provinces.filter((p) => p.terrain !== 'sea');
  const ranked = [...landProv].sort((a, b) => popTotal(b) - popTotal(a));
  ranked.forEach((p, i) => {
    p.settlement = { name: townName(rng, usedTown), kind: i < landProv.length * 0.14 ? 'city' : i < landProv.length * 0.55 ? 'town' : 'village' };
  });

  // factions
  const factions: Faction[] = [];
  const families: Family[] = [];
  const characters: Character[] = [];
  const nf = pl.specs.length;

  pl.specs.forEach((spec, fid) => {
    const isPlayer = spec.isPlayer;
    const setup = isPlayer ? opts[isPlayer] ?? {} : undefined;
    const kn = spec.nameIdx >= 0 ? KINGDOM_NAMES[spec.nameIdx] : undefined;
    const defaultPlayerName = isPlayer === 'saud' ? 'مملكة السُّهى' : 'مملكة الزُّهرة';
    const name = (setup?.kingdomName?.trim() || kn?.name || defaultPlayerName).slice(0, 40);
    const short = setup?.kingdomName?.trim() ? name.replace(/^(مملكة|سلطنة|إمارة)\s+/, '') : kn?.short ?? name.replace(/^مملكة\s+/, '');
    const color = isPlayer === 'saud' ? '#1f4e5f' : isPlayer === 'lina' ? '#7b2d43' : FACTION_COLORS[(fid + 3) % FACTION_COLORS.length];
    const gov: Government = setup?.government ?? (spec.kind === 'tribal' ? 'tribal' : spec.kind === 'imamate' ? 'pious' : spec.kind === 'republic' || spec.kind === 'citystate' ? 'mercantile' : rng.pick(['central', 'shura', 'central', 'pious', 'justice', 'mercantile'] as Government[]));
    const succession: SuccessionLaw = spec.kind === 'tribal' ? 'seniority' : spec.kind === 'republic' ? 'elective' : spec.kind === 'imamate' ? 'elective' : isPlayer ? 'designation' : rng.pick(['primogeniture', 'primogeniture', 'designation', 'seniority'] as SuccessionLaw[]);
    const culture = isPlayer ? 0 : spec.kind === 'tribal' ? 1 : spec.kind === 'citystate' || spec.kind === 'republic' ? 2 : spec.kind === 'imamate' ? 3 : rng.int(0, CULTURES.length - 1);
    const faith = isPlayer ? 0 : spec.kind === 'imamate' ? 1 : rng.weighted([0, 1, 2, 3], (i) => (i === 0 ? 3 : 1))!;
    const ai = aiFor(rng, spec.kind);
    const f: Faction = {
      id: fid,
      name,
      short,
      kind: spec.kind,
      title: KIND_TITLE[spec.kind],
      color,
      emblem: emblemFor(rng, color, setup?.emblem),
      seat: isPlayer,
      alive: true,
      status: 'ruling',
      statusSince: 0,
      ruler: -1,
      heir: -1,
      dynasty: -1,
      succession,
      femaleRulers: isPlayer ? true : spec.kind === 'republic' || spec.kind === 'citystate' ? true : rng.chance(0.35),
      government: gov,
      capital: spec.capital,
      originalCapital: spec.capital,
      culture,
      faith,
      treasury: 0,
      loans: [],
      creditDefaults: 0,
      lastDefaultDay: -9999,
      arrears: { army: 0, officials: 0, maintenance: 0 },
      taxes: { land: 0.1, trade: 0.08, poll: 0.02, nobles: 0.03 },
      spending: { court: 1, welfare: 1, education: 1, maintenance: 1, officialPay: 1, militaryPay: 1, intel: 1 },
      policies: {
        granaryRelief: true,
        priceControls: false,
        conscription: spec.kind === 'tribal' ? 'levy' : 'volunteer',
        merchantCharter: gov === 'mercantile',
        landReform: false,
        religiousPatronage: gov === 'pious',
        openBorders: false,
        rationing: false,
      },
      priceLevel: 1,
      inflation: 0.002,
      coinPurity: 1,
      merchantConfidence: rng.range(50, 70),
      corruption: rng.range(0.1, 0.2),
      legitimacy: rng.range(55, 75),
      prestige: spec.kind === 'empire' ? 70 : rng.range(30, 55),
      stability: 60,
      warExhaustion: 0,
      aggressiveExpansion: 0,
      granary: 0,
      merchantCapital: 0,
      groups: Object.fromEntries(GROUPS.map((g) => [g, { loyalty: clamp(rng.normal(58, 9), 25, 85), influence: 30 }])) as Record<Group, { loyalty: number; influence: number }>,
      council: Object.fromEntries(PORTFOLIOS.map((p) => [p, -1])) as Record<Portfolio, number>,
      manpower: 0,
      fleet: { faction: fid, ships: 0, location: spec.capital, morale: 0.7 },
      relations: [],
      intel: [],
      spyMissions: [],
      ai,
      modifiers: [],
      ledger: { income: {}, expense: {}, start: 0, end: 0 },
      ledgerPrev: { income: {}, expense: {}, start: 0, end: 0 },
      ledgerYear: { income: {}, expense: {}, start: 0, end: 0 },
      history: [],
      overlord: -1,
      exileHost: -1,
      restorationSupport: 0,
      gdpPrev: 0,
      gdp: 0,
      unemployment: 0.06,
      poverty: 0.25,
      inequality: 0.4,
      lastAction: {},
      rewinds: 0,
      prisoners: {},
    };
    if (gov === 'tribal' || spec.kind === 'tribal') f.taxes = { land: 0.07, trade: 0.06, poll: 0.01, nobles: 0.02 };
    if (spec.kind === 'republic' || spec.kind === 'citystate') f.taxes = { land: 0.06, trade: 0.11, poll: 0.01, nobles: 0.03 };
    factions.push(f);
  });

  // ownership & cores
  for (const p of provinces) {
    const o = pl.owner[p.id];
    if (o === undefined || o < 0 || p.terrain === 'sea') continue;
    p.owner = o;
    p.controller = o;
    p.cores = [o];
    const f = factions[o];
    p.culture = hashNoise(opts.seed, 'cul', p.id) < 0.82 ? f.culture : (f.culture + 1) % CULTURES.length;
    p.faith = hashNoise(opts.seed, 'fai', p.id) < 0.85 ? f.faith : (f.faith + 1) % FAITHS.length;
    p.ownerHistory.push({ day: 0, owner: o });
  }
  // capitals
  for (const f of factions) {
    const cap = provinces[f.capital];
    const setup = f.seat ? opts[f.seat] : undefined;
    if (setup?.capitalName?.trim()) {
      cap.settlement.name = setup.capitalName.trim().slice(0, 30);
    }
    cap.settlement.kind = 'capital';
    cap.buildings.walls = f.kind === 'empire' ? 4 : f.kind === 'citystate' || f.kind === 'republic' ? 3 : 2 + (rng.chance(0.4) ? 1 : 0);
    cap.buildings.market = 1 + (rng.chance(0.5) ? 1 : 0);
    cap.buildings.granary = 1;
    cap.buildings.madrasa = rng.chance(0.6) ? 1 : 0;
    cap.loyalty = 75;
    // urbanise capitals
    cap.pop.artisans = Math.round(cap.pop.artisans * 1.6);
    cap.pop.merchants = Math.round(cap.pop.merchants * 1.6);
    cap.pop.officials = Math.round(cap.pop.officials * 2.2);
    cap.pop.scholars = Math.round(cap.pop.scholars * 2);
  }
  // random buildings across the realm
  for (const p of landProv) {
    if (p.owner < 0) {
      p.loyalty = 0;
      continue;
    }
    for (const b of BUILDINGS) {
      const info = BUILDING_INFO[b];
      if (info.needs && !info.needs(p)) continue;
      if (p.settlement.kind === 'capital') continue;
      const chance = b === 'walls' ? 0.25 : b === 'irrigation' && (p.river || p.terrain === 'oasis') ? 0.55 : b === 'port' && p.coastal ? 0.5 : b === 'road' ? 0.3 : 0.12;
      if (rng.chance(chance)) p.buildings[b] = 1;
    }
    if (p.coastal && factions[p.owner].kind !== 'tribal' && p.settlement.kind !== 'village' && rng.chance(0.5)) p.buildings.port = Math.max(1, p.buildings.port);
  }
  // unowned land: thin population
  for (const p of landProv) if (p.owner < 0) for (const k of Object.keys(p.pop) as (keyof typeof p.pop)[]) p.pop[k] = Math.round(p.pop[k] * 0.35);

  // relations and intel
  for (const f of factions) {
    f.relations = factions.map(() => makeRelation());
    f.intel = factions.map((o) => (o.id === f.id ? 1 : 0.15));
  }
  const neighbors = (a: number) => {
    const s = new Set<number>();
    for (const p of provinces) if (p.owner === a) for (const n of p.neighbors) if (provinces[n].owner >= 0 && provinces[n].owner !== a) s.add(provinces[n].owner);
    return s;
  };
  for (const f of factions) {
    const nb = neighbors(f.id);
    for (const o of factions) {
      if (o.id === f.id) continue;
      const rel = f.relations[o.id];
      rel.opinion = Math.round(rng.normal(nb.has(o.id) ? -5 : 8, 18));
      rel.trust = Math.round(clamp(rng.normal(45, 12), 10, 80));
      if (nb.has(o.id)) f.intel[o.id] = 0.35;
      if (f.faith !== o.faith) rel.opinion -= 6;
    }
  }

  // historical claims on border provinces (grievances)
  for (const f of factions) {
    if (f.kind === 'citystate') continue;
    const nb = [...neighbors(f.id)];
    for (const o of nb) {
      if (!rng.chance(f.kind === 'empire' ? 0.55 : 0.22)) continue;
      const border = provinces.filter((p) => p.owner === o && p.neighbors.some((n) => provinces[n].owner === f.id) && p.settlement.kind !== 'capital');
      if (!border.length) continue;
      const target = rng.pick(border);
      if (!target.cores.includes(f.id)) target.cores.push(f.id);
      f.relations[o].claimProvinces.push(target.id);
      factions[o].relations[f.id].opinion -= 10;
      f.relations[o].memories.push({ day: -rng.int(400, 4000), kind: 'lostProvince', weight: -15, decay: 0.05, note: target.name });
    }
  }

  // characters
  let cid = 0;
  const newChar = (fid: number, gender: 'm' | 'f', age: number, role: CharRole, family: number, statMean = 9): Character => {
    const nm = makeName(rng, gender);
    const c: Character = {
      id: cid++,
      ...nm,
      gender,
      born: day - Math.round(age * DAYS_PER_YEAR + rng.int(0, 359)),
      faction: fid,
      family,
      role,
      stats: { int: stat(rng, statMean), mar: stat(rng, statMean), dip: stat(rng, statMean), ste: stat(rng, statMean), itg: stat(rng, statMean) },
      pers: personality(rng),
      beliefs: beliefs(rng),
      traits: [],
      reputation: Math.round(clamp(rng.normal(50, 15), 5, 95)),
      wealth: Math.round(rng.range(50, 600)),
      health: clamp(rng.normal(0.85 - Math.max(0, age - 45) * 0.01, 0.1), 0.2, 1),
      alive: true,
      loyalty: Math.round(clamp(rng.normal(62, 14), 10, 95)),
      opinionOfRuler: Math.round(rng.normal(15, 20)),
      memories: [],
      spouse: -1,
      parents: [],
      children: [],
      secret: 'none',
      secretTarget: -1,
      exposedTo: [],
      location: fid >= 0 ? factions[fid].capital : 0,
      imprisonedBy: -1,
      exiled: false,
      portrait: rng.int(1, 1e9),
      lastPromiseDay: -9999,
    };
    const tp = rng.pick(TRAITS_POS);
    const tn = rng.pick(TRAITS_NEG);
    c.traits = rng.chance(0.7) ? [tp] : [];
    if (rng.chance(0.5)) c.traits.push(tn);
    if (c.traits.includes('طموح')) c.pers.ambition = clamp(c.pers.ambition + 0.25, 0, 1);
    if (c.traits.includes('وفيّ')) c.pers.loyalty = clamp(c.pers.loyalty + 0.25, 0, 1);
    if (c.traits.includes('جشع')) c.pers.greed = clamp(c.pers.greed + 0.25, 0, 1);
    if (c.traits.includes('شجاع')) c.pers.courage = clamp(c.pers.courage + 0.25, 0, 1);
    if (c.traits.includes('ماكر')) c.pers.honesty = clamp(c.pers.honesty - 0.25, 0, 1);
    if (c.traits.includes('تقي')) c.pers.piety = clamp(c.pers.piety + 0.25, 0, 1);
    if (c.traits.includes('قاسٍ')) c.pers.cruelty = clamp(c.pers.cruelty + 0.3, 0, 1);
    characters.push(c);
    return c;
  };
  let famId = 0;
  const newFamily = (fid: number, kind: Family['kind'], name?: string): Family => {
    const fam: Family = { id: famId++, name: name ?? `آل ${rng.pick(HOUSE)}`, faction: fid, kind, prestige: Math.round(rng.range(20, 70)), wealth: Math.round(rng.range(500, 6000)), seat: factions[fid]?.capital ?? 0 };
    families.push(fam);
    return fam;
  };

  for (const f of factions) {
    const fprov = provinces.filter((p) => p.owner === f.id);
    const setup = f.seat ? opts[f.seat] : undefined;
    const dyn = newFamily(f.id, 'dynasty', setup?.dynastyName?.trim() ? setup.dynastyName.trim().slice(0, 30) : undefined);
    dyn.prestige = 60 + rng.int(0, 30);
    f.dynasty = dyn.id;
    let ruler: Character;
    if (f.seat) {
      const gender = f.seat === 'saud' ? 'm' : 'f';
      ruler = newChar(f.id, gender, rng.int(21, 25), 'ruler', dyn.id);
      ruler.name = f.seat === 'saud' ? 'سعود' : 'لينا';
      // equal stat budget for both crowns, different distribution
      const budget = 52;
      const w = [rng.range(0.6, 1.4), rng.range(0.6, 1.4), rng.range(0.6, 1.4), rng.range(0.6, 1.4), rng.range(0.6, 1.4)];
      const tw = w.reduce((a, b) => a + b, 0);
      const vals = w.map((x) => Math.max(5, Math.round((x / tw) * budget)));
      ruler.stats = { int: vals[0], mar: vals[1], dip: vals[2], ste: vals[3], itg: vals[4] };
      ruler.health = 0.95;
      ruler.loyalty = 100;
      ruler.secret = 'none';
      ruler.traits = [rng.pick(TRAITS_POS)];
    } else {
      const female = f.femaleRulers && rng.chance(0.25);
      ruler = newChar(f.id, female ? 'f' : 'm', rng.int(20, 68), 'ruler', dyn.id, 10);
    }
    f.ruler = ruler.id;
    ruler.loyalty = 100;
    ruler.opinionOfRuler = 100;
    const rulerAge = Math.floor((day - ruler.born) / DAYS_PER_YEAR);

    // consort and children for older NPC rulers
    if (!f.seat && rulerAge > 24 && rng.chance(0.8)) {
      const sp = newChar(f.id, ruler.gender === 'm' ? 'f' : 'm', clamp(rulerAge + rng.int(-8, 3), 18, 70), 'consort', dyn.id);
      sp.spouse = ruler.id;
      ruler.spouse = sp.id;
      const nKids = rulerAge > 30 ? rng.int(1, 4) : rng.int(0, 2);
      for (let k = 0; k < nKids; k++) {
        const kidAge = rng.int(0, Math.max(0, Math.min(rulerAge - 18, 30)));
        const kid = newChar(f.id, rng.chance(0.5) ? 'm' : 'f', kidAge, 'family', dyn.id);
        kid.father = ruler.gender === 'm' ? ruler.name : sp.name;
        kid.nisba = ruler.nisba;
        kid.parents = [ruler.id, sp.id];
        ruler.children.push(kid.id);
        sp.children.push(kid.id);
      }
    }
    // siblings / cousins (potential heirs and rivals)
    const nSib = f.seat ? 2 : rng.int(0, 2);
    for (let k = 0; k < nSib; k++) {
      const sib = newChar(f.id, rng.chance(0.55) ? 'm' : 'f', clamp(rulerAge + rng.int(-6, 8), 14, 80), 'family', dyn.id);
      sib.father = ruler.father;
      sib.nisba = ruler.nisba;
      if (f.seat && k === 0) {
        // the opening's "unreliable family member": ambitious, loyal on the surface
        sib.pers.ambition = clamp(rng.range(0.6, 0.9), 0, 1);
        sib.pers.loyalty = clamp(rng.range(0.25, 0.55), 0, 1);
        sib.gender = 'm';
        sib.name = rng.pick(['مشعل', 'نواف', 'طلال', 'فهد', 'راكان', 'مازن', 'ثامر', 'زياد']);
        sib.born = ruler.born + rng.int(-6 * 360, -1 * 360); // older cousin/uncle line
        sib.father = rng.pick(['مبارك', 'جابر', 'عقيل', 'غانم']);
        sib.traits = ['طموح'];
      }
    }
    // noble houses
    const nNobles = f.kind === 'citystate' ? 1 : f.kind === 'empire' ? 5 : 3;
    for (let k = 0; k < nNobles; k++) {
      const fam = newFamily(f.id, f.kind === 'tribal' ? 'tribal' : 'noble');
      fam.seat = rng.pick(fprov).id;
      newChar(f.id, rng.chance(0.85) ? 'm' : 'f', rng.int(28, 66), 'noble', fam.id).location = fam.seat;
    }
    // merchant houses / bankers
    const nMerch = f.kind === 'republic' || f.kind === 'citystate' ? 3 : 1 + (rng.chance(0.5) ? 1 : 0);
    for (let k = 0; k < nMerch; k++) {
      const fam = newFamily(f.id, 'merchant', `بيت ${rng.pick(HOUSE)}`);
      fam.wealth = Math.round(rng.range(4000, 15000));
      const m = newChar(f.id, rng.chance(0.85) ? 'm' : 'f', rng.int(30, 62), 'merchant', fam.id);
      m.wealth = Math.round(rng.range(1500, 6000));
      m.stats.ste = Math.max(m.stats.ste, 10);
    }
    newChar(f.id, 'm', rng.int(40, 72), 'cleric', newFamily(f.id, 'scholarly').id).stats.int += 3;
    newChar(f.id, rng.chance(0.75) ? 'm' : 'f', rng.int(30, 70), 'scholar', newFamily(f.id, 'scholarly').id).stats.int += 5;
    // council
    for (const port of PORTFOLIOS) {
      const fams = families.filter((x) => x.faction === f.id && x.kind !== 'merchant');
      const fam = rng.pick(fams);
      const m = newChar(f.id, rng.chance(0.85) ? 'm' : 'f', rng.int(30, 68), 'minister', fam.id);
      m.office = port;
      f.council[port] = m.id;
    }
    // commanders
    const nCmd = f.kind === 'empire' ? 4 : f.kind === 'citystate' ? 1 : 2;
    for (let k = 0; k < nCmd; k++) {
      const fams = families.filter((x) => x.faction === f.id);
      const m = newChar(f.id, rng.chance(0.92) ? 'm' : 'f', rng.int(26, 62), 'commander', rng.pick(fams).id);
      m.stats.mar = Math.max(m.stats.mar, stat(rng, 11));
    }
    // courtiers / candidates for office
    for (let k = 0; k < 3; k++) {
      const fams = families.filter((x) => x.faction === f.id);
      newChar(f.id, rng.chance(0.75) ? 'm' : 'f', rng.int(24, 60), 'courtier', rng.pick(fams).id);
    }
    // secrets (hidden motivations) — a few per realm
    const pool = characters.filter((c) => c.faction === f.id && c.role !== 'ruler' && c.role !== 'consort');
    for (const c of pool) {
      const roll = rng.float();
      if (c.role === 'minister' && c.pers.greed > 0.6 && roll < 0.35) c.secret = 'embezzler';
      else if (roll < 0.05) {
        c.secret = 'foreignAgent';
        const nb = [...neighbors(f.id)];
        c.secretTarget = nb.length ? rng.pick(nb) : -1;
        if (c.secretTarget < 0) c.secret = 'none';
      } else if (roll < 0.08 && c.role === 'commander') c.secret = 'coward';
      else if (roll < 0.11) c.secret = 'debtor';
      else if (roll < 0.14 && c.pers.piety > 0.65) c.secret = 'zealot';
    }

    // heir by law
    f.heir = -1;
  }

  // player openings: the ambitious relative is a pretender; a council member may be in the empire's pay
  const empire = factions.find((f) => f.kind === 'empire')!;
  for (const seat of ['saud', 'lina'] as Seat[]) {
    const f = factions.find((x) => x.seat === seat)!;
    const fam = characters.filter((c) => c.faction === f.id && c.role === 'family' && c.family === f.dynasty);
    const rival = fam.find((c) => c.traits.includes('طموح'));
    if (rival) {
      rival.secret = 'pretender';
      rival.loyalty = Math.round(rng.range(35, 55));
    }
    if (rng.chance(0.5)) {
      const mins = characters.filter((c) => c.faction === f.id && c.role === 'minister' && c.secret === 'none');
      if (mins.length) {
        const m = rng.pick(mins);
        m.secret = 'foreignAgent';
        m.secretTarget = empire.id;
      }
    }
  }

  const state: GameState = {
    version: STATE_VERSION,
    id: opts.seed,
    seed: opts.seed,
    createdAt: opts.createdAt ?? 0,
    settings: opts.settings,
    day,
    startYear,
    turn: 1,
    rng: rng.fork('sim').s,
    nextId: 1000,
    provinces,
    factions,
    characters,
    families,
    armies: [],
    wars: [],
    treaties: [],
    plots: [],
    decisions: [],
    scheduled: [],
    intel: [],
    inbox: [],
    proposals: [],
    events: [],
    climate: Array.from({ length: 6 }, () => ({ rain: rng.normal(0, 0.5), droughtYears: 0, locusts: 0 })),
    tradeRoutes: [],
    players: {
      saud: { seat: 'saud', faction: 0, title: 'الملك سعود', ready: false, orders: [], autoAdvance: false, defeated: false, ai: false, lastSeen: 0, pace: 'month' },
      lina: { seat: 'lina', faction: 1, title: 'الملكة لينا', ready: false, orders: [], autoAdvance: false, defeated: false, ai: opts.settings.solo, lastSeen: 0, pace: 'month' },
    },
    bilateral: {
      bond: 30,
      trust: 45,
      interdependence: 10,
      standing: 0,
      letters: [],
      projects: [],
      moments: [],
      aidGiven: { saud: 0, lina: 0 },
      refusals: { saud: 0, lina: 0 },
      lastMomentDay: -9999,
      sharedVictories: 0,
    },
    stats: { battles: 0, wars: 0, rulersDied: 0, coups: 0, revolts: 0, famines: 0, epidemics: 0, defaults: 0, factionsDestroyed: 0 },
    over: false,
    geoVersion,
    processed: [],
    customs: [],
    activities: [],
    mysteries: [],
    ambitions: [],
    legacy: [],
    arcs: [],
    invariantErrors: [],
    demo: { births: 0, deaths: 0, killed: 0, starved: 0, executed: 0, emigrated: 0, immigrated: 0 },
  };

  // derived: heirs, treasuries, armies, granaries, merchant capital
  for (const f of factions) {
    const fprov = provinces.filter((p) => p.owner === f.id);
    const pop = fprov.reduce((a, p) => a + popTotal(p), 0);
    f.treasury = Math.round(pop * rng.range(0.006, 0.012) + 1500);
    f.granary = Math.round(pop * rng.range(0.4, 0.9));
    f.merchantCapital = Math.round(pop * 0.05 + rng.range(5000, 20000));
    f.manpower = Math.round(pop * 0.012);
    if (fprov.some((p) => p.coastal) && f.kind !== 'tribal') {
      f.fleet.ships = f.kind === 'republic' || f.kind === 'citystate' ? rng.int(14, 26) : rng.int(3, 12);
      f.fleet.location = (fprov.find((p) => p.coastal && p.buildings.port > 0) ?? fprov.find((p) => p.coastal))!.id;
    }
    const armyMen = Math.round(pop * (f.kind === 'empire' ? 0.011 : f.kind === 'tribal' ? 0.012 : 0.009) * rng.range(0.85, 1.15));
    const cmdrs = characters.filter((c) => c.faction === f.id && c.role === 'commander');
    const mkArmy = (loc: number, men: number, name: string, cmd: number): Army => {
      const units = emptyUnits();
      const cavShare = f.kind === 'tribal' ? 0.42 : f.government === 'tribal' ? 0.3 : 0.14;
      units.cavalry = Math.round(men * cavShare);
      units.archers = Math.round(men * 0.18);
      units.guards = Math.round(men * (f.kind === 'empire' ? 0.08 : 0.04));
      units.scouts = Math.round(men * 0.03);
      units.siege = Math.round(men * 0.02);
      units.infantry = Math.max(0, men - units.cavalry - units.archers - units.guards - units.scouts - units.siege);
      const a: Army = {
        id: state.nextId++,
        faction: f.id,
        name,
        location: loc,
        units,
        wounded: 0,
        training: rng.range(0.4, 0.65),
        experience: rng.range(0.05, 0.3),
        morale: rng.range(0.6, 0.8),
        equipment: rng.range(0.5, 0.75),
        supply: 2,
        fatigue: 0,
        loyalty: rng.range(0.6, 0.85),
        readiness: 0.5,
        mobilized: false,
        commander: cmd,
        path: [],
        stance: 'defend',
        joint: false,
        arrears: 0,
        moveDays: 0,
        homeProvince: loc,
      };
      if (cmd >= 0) characters[cmd].armyId = a.id;
      return a;
    };
    const armyNames = ['جيش العاصمة', 'جيش الثغور', 'جيش الميمنة', 'جيش الميسرة'];
    state.armies.push(mkArmy(f.capital, Math.round(armyMen * 0.6), armyNames[0], cmdrs[0]?.id ?? -1));
    // border army at a province bordering the most hostile neighbour
    const borderProv = fprov.filter((p) => p.neighbors.some((n) => provinces[n].owner >= 0 && provinces[n].owner !== f.id));
    if (borderProv.length && armyMen > 1500) {
      state.armies.push(mkArmy(rng.pick(borderProv).id, Math.round(armyMen * 0.4), armyNames[1], cmdrs[1]?.id ?? -1));
    } else state.armies[state.armies.length - 1].units.infantry += Math.round(armyMen * 0.4);
    // farmers become soldiers
    let men = 0;
    for (const a of state.armies) if (a.faction === f.id) men += Object.values(a.units).reduce((x, y) => x + y, 0);
    const cap = provinces[f.capital];
    cap.pop.farmers = Math.max(1000, cap.pop.farmers - men);

    // debt: everyone inherits some; players inherit the opening debt
    const debt = f.seat ? Math.round(rng.range(14000, 24000) * debtMult) : Math.round(pop * rng.range(0, 0.02));
    if (debt > 500) {
      const merchFam = families.filter((x) => x.faction === f.id && x.kind === 'merchant');
      const lenderName = merchFam.length ? rng.pick(merchFam).name : 'تجار المدينة';
      const parts = f.seat ? 2 : 1;
      for (let k = 0; k < parts; k++) {
        f.loans.push({
          id: state.nextId++,
          lender: { kind: 'merchants', id: merchFam[0]?.id ?? -1, name: lenderName },
          principal: Math.round(debt / parts),
          rate: rng.range(0.07, 0.12),
          startDay: -rng.int(200, 1500),
          dueDay: (f.seat ? rng.int(10, 40) : rng.int(36, 96)) * 30 + k * 360,
          missed: 0,
        });
      }
    }
  }
  // heirs
  for (const f of factions) f.heir = pickHeirSimple(state, f);

  // balance the two crowns: compensate the weaker realm's starting treasury
  const power = (fid: number) => {
    const fp = provinces.filter((p) => p.owner === fid);
    const pop = fp.reduce((a, p) => a + popTotal(p), 0);
    const food = fp.reduce((a, p) => a + popTotal(p) * TERRAIN[p.terrain].fertility * (p.river ? 1.2 : 1), 0);
    const trade = fp.filter((p) => p.coastal).length * 15000;
    return pop + food * 0.5 + trade;
  };
  const ps = power(0);
  const pli = power(1);
  const weaker = ps < pli ? 0 : 1;
  const gap = Math.abs(ps - pli) / Math.max(ps, pli);
  factions[weaker].treasury += Math.round(gap * 40000);
  factions[weaker].granary += Math.round(gap * 200000);

  // treaties among NPCs
  const T = (type: Treaty['type'], a: number, b: number, secret = false, until = FOREVER, terms?: Treaty['terms']) =>
    state.treaties.push({ id: state.nextId++, type, a, b, secret, since: -rng.int(30, 3000), until, terms });
  for (const f of factions) {
    if (f.seat) continue;
    for (const o of factions) {
      if (o.id <= f.id || o.seat) continue;
      const op = f.relations[o.id].opinion + o.relations[f.id].opinion;
      if (op > 30 && rng.chance(0.3)) T(rng.chance(0.5) ? 'alliance' : 'defensive', f.id, o.id);
      else if (op > 0 && rng.chance(0.25)) T('trade', f.id, o.id);
    }
  }
  // tributaries of the empire
  const small = factions.filter((f) => !f.seat && (f.kind === 'emirate' || f.kind === 'citystate') && neighbors(empire.id).has(f.id));
  for (const s of small.slice(0, 2)) {
    T('tributary', empire.id, s.id, false, FOREVER, { tribute: Math.round(provinces.filter((p) => p.owner === s.id).length * 45) });
    s.overlord = empire.id;
  }

  // ---- player opening problems ----
  const saud = factions[0];
  const lina = factions[1];
  const disputeWithEachOther = rng.chance(0.45);
  if (disputeWithEachOther) {
    const holder = rng.chance(0.5) ? saud : lina;
    const other = holder === saud ? lina : saud;
    const border = provinces.filter((p) => p.owner === holder.id && p.neighbors.some((n) => provinces[n].owner === other.id) && p.settlement.kind !== 'capital');
    if (border.length) {
      const p = rng.pick(border);
      if (!p.cores.includes(other.id)) p.cores.push(other.id);
      other.relations[holder.id].claimProvinces.push(p.id);
      state.events.push({ id: state.nextId++, day: 0, type: 'opening.dispute', factions: [holder.id, other.id], vis: 'public', data: { prov: p.id, holder: holder.id, claimant: other.id } });
    }
  }
  // the empire claims a player province
  for (const pf of [saud, lina]) {
    const border = provinces.filter((p) => p.owner === pf.id && p.neighbors.some((n) => provinces[n].owner === empire.id) && p.settlement.kind !== 'capital');
    if (border.length) {
      const p = rng.pick(border);
      if (!p.cores.includes(empire.id)) p.cores.push(empire.id);
      if (!empire.relations[pf.id].claimProvinces.includes(p.id)) empire.relations[pf.id].claimProvinces.push(p.id);
      empire.relations[pf.id].opinion -= 8;
    }
  }
  // a fragile agreement: one crown pays tribute to the empire under an old treaty, or holds a truce with a neighbour
  const fragile = rng.pick([saud, lina]);
  if (neighbors(empire.id).has(fragile.id) && rng.chance(0.5)) {
    T('tributary', empire.id, fragile.id, false, 24 * 30 + rng.int(0, 12) * 30, { tribute: rng.int(120, 220), note: 'معاهدة الخضوع القديمة' });
    fragile.overlord = empire.id;
    fragile.groups.nobles.loyalty -= 8;
    state.events.push({ id: state.nextId++, day: 0, type: 'opening.tribute', factions: [fragile.id, empire.id], vis: 'public', data: { payer: fragile.id, to: empire.id } });
  } else {
    const nbs = [...neighbors(fragile.id)].filter((x) => x !== 0 && x !== 1);
    if (nbs.length) {
      const o = rng.pick(nbs);
      fragile.relations[o].truceUntil = rng.int(10, 20) * 30;
      factions[o].relations[fragile.id].truceUntil = fragile.relations[o].truceUntil;
      fragile.relations[o].opinion -= 15;
      factions[o].relations[fragile.id].opinion -= 20;
      factions[o].relations[fragile.id].memories.push({ day: -300, kind: 'war', weight: -20, decay: 0.1, note: 'الحرب السابقة' });
      state.events.push({ id: state.nextId++, day: 0, type: 'opening.truce', factions: [fragile.id, o], vis: 'public', data: { a: fragile.id, b: o, until: fragile.relations[o].truceUntil } });
    }
  }
  // uncertain harvest: the climate zone of one capital starts dry
  const dryCap = rng.pick([saud, lina]);
  state.climate[provinces[dryCap.capital].climate].rain = rng.range(-1.1, -0.6);

  // starting sovereigns' mutual impressions
  saud.relations[1].opinion = Math.round(rng.range(5, 25)) - (disputeWithEachOther ? 10 : 0);
  lina.relations[0].opinion = Math.round(rng.range(5, 25)) - (disputeWithEachOther ? 10 : 0);
  saud.intel[1] = 0.45;
  lina.intel[0] = 0.45;

  // NPC wars at the start (the world is already in motion)
  if (rng.chance(0.6)) {
    const npcs = factions.filter((f) => !f.seat && f.kind !== 'citystate');
    for (let k = 0; k < 6; k++) {
      const a = rng.pick(npcs);
      const nb = [...neighbors(a.id)].filter((x) => !factions[x].seat && factions[x].overlord !== a.id && a.overlord !== x);
      if (!nb.length) continue;
      const b = rng.pick(nb);
      const target = provinces.filter((p) => p.owner === b && p.neighbors.some((n) => provinces[n].owner === a.id) && p.settlement.kind !== 'capital');
      if (!target.length) continue;
      state.wars.push({
        id: state.nextId++,
        name: `حرب ${factions[a.id].short} و${factions[b].short}`,
        attackers: [a.id],
        defenders: [b],
        goal: { kind: 'conquest', provinces: [rng.pick(target).id] },
        start: -rng.int(30, 240),
        score: 0,
        battles: [],
        casualties: {},
      });
      a.relations[b].opinion -= 30;
      factions[b].relations[a.id].opinion -= 40;
      state.stats.wars++;
      break;
    }
  }

  // trade routes between major cities
  const majors = landProv.filter((p) => p.settlement.kind === 'capital' || (p.settlement.kind === 'city' && (p.coastal || p.terrain === 'oasis' || p.river)));
  const routes: GameState['tradeRoutes'] = [];
  const usedPairs = new Set<string>();
  for (const a of majors) {
    const near = majors
      .filter((b) => b.id !== a.id)
      .sort((x, y) => dist(a, x) - dist(a, y))
      .slice(0, 2);
    for (const b of near) {
      const key = [a.id, b.id].sort((x, y) => x - y).join('-');
      if (usedPairs.has(key) || dist(a, b) > 520) continue;
      usedPairs.add(key);
      const path = findPath(state, a.id, b.id, { maxLen: 12 });
      if (!path) continue;
      routes.push({ id: routes.length, name: `طريق ${a.settlement.name} - ${b.settlement.name}`, path: [a.id, ...path], value: 0, disrupted: false });
    }
  }
  state.tradeRoutes = routes;
  // trade competition: if a route crosses both crowns, the opening includes a toll dispute
  const shared = routes.find((r) => r.path.some((p) => provinces[p].owner === 0) && r.path.some((p) => provinces[p].owner === 1));
  if (shared) {
    for (const f of [saud, lina]) f.modifiers.push({ id: 'tollDispute', until: 18 * 30, data: { route: shared.id } });
    state.events.push({ id: state.nextId++, day: 0, type: 'opening.tolls', factions: [0, 1], vis: [0, 1], data: { route: shared.id } });
  }

  // initial derived values
  for (const p of provinces) if (p.owner >= 0) p.loyalty = clamp(p.loyalty, 30, 85);
  primeLedgers(state);
  state.events.push({ id: state.nextId++, day: 0, type: 'coronation', factions: [0, 1], vis: 'public', data: { saud: saud.ruler, lina: lina.ruler }, important: true, cinematic: 'coronation' });
  return state;
}

/** The inherited books: what the previous reign's last month looked like (run on a copy). */
function primeLedgers(state: GameState) {
  const copy: GameState = JSON.parse(JSON.stringify(state));
  const rng = new Rng(seedFromString(state.seed + ':prime'));
  copy.demo = { births: 0, deaths: 0, killed: 0, starved: 0, executed: 0, emigrated: 0, immigrated: 0 };
  updateTradeRoutes(copy);
  const figs = foodStep(copy, rng, 1);
  for (const f of copy.factions) {
    f.ledger = { income: {}, expense: {}, start: f.treasury, end: f.treasury };
    financeStep(copy, f, figs.get(f.id)!, rng, 1);
    const real = state.factions[f.id];
    real.ledgerPrev = { ...f.ledger, start: real.treasury, end: real.treasury };
    real.ledger = { income: {}, expense: {}, start: real.treasury, end: real.treasury };
    real.ledgerYear = { income: {}, expense: {}, start: real.treasury, end: real.treasury };
    real.gdp = f.gdp;
    real.gdpPrev = f.gdp;
  }
}

export function pickHeirSimple(state: GameState, f: Faction): number {
  const ruler = state.characters[f.ruler];
  const dyn = state.characters.filter((c) => c.alive && c.faction === f.id && c.family === f.dynasty && c.id !== f.ruler && c.imprisonedBy < 0 && !c.exiled);
  const age = (c: Character) => (state.day - c.born) / DAYS_PER_YEAR;
  const eligible = dyn.filter((c) => (f.femaleRulers || c.gender === 'm') && age(c) >= 0);
  if (!eligible.length) return -1;
  if (f.succession === 'primogeniture' || f.succession === 'designation') {
    const kids = eligible.filter((c) => ruler && c.parents.includes(ruler.id)).sort((a, b) => a.born - b.born);
    if (kids.length) return kids[0].id;
    return eligible.sort((a, b) => a.born - b.born)[0].id;
  }
  if (f.succession === 'seniority') {
    const adults = eligible.filter((c) => age(c) >= 16).sort((a, b) => a.born - b.born);
    return (adults[0] ?? eligible[0]).id;
  }
  // elective: most capable adult
  const adults = eligible.filter((c) => age(c) >= 18);
  const best = (adults.length ? adults : eligible).sort(
    (a, b) => b.stats.dip + b.stats.ste + b.stats.int + b.reputation / 10 - (a.stats.dip + a.stats.ste + a.stats.int + a.reputation / 10),
  )[0];
  return best.id;
}

export { GOVERNMENTS };
