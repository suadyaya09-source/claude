import { DAYS_PER_MONTH, DAYS_PER_YEAR, FOREVER, MONTH_NAMES, UNITS } from './constants';
import type { Army, Character, Faction, GameState, PopByKlass, Province, Units, GameEvent, Group } from './types';
import { KLASSES, UNIT_TYPES } from './types';
import { Rng } from './rng';

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const approach = (v: number, target: number, rate: number) => v + (target - v) * rate;
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export const round = (v: number, d = 0) => {
  const m = 10 ** d;
  return Math.round(v * m) / m;
};

const nf = new Intl.NumberFormat('ar-SA', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('ar-SA', { maximumFractionDigits: 1 });
export const num = (v: number) => nf.format(Math.round(v));
export const num1 = (v: number) => nf1.format(v);
export const gold = (v: number) => `${num(v)} دينار`;
export const pct = (v: number) => `${num(v * 100)}٪`;

export function monthOf(day: number) {
  return Math.floor(day / DAYS_PER_MONTH) % 12;
}
export function yearOf(state: GameState, day = state.day) {
  return state.startYear + Math.floor(day / DAYS_PER_YEAR);
}
export function dateStr(state: GameState, day = state.day) {
  const d = (day % DAYS_PER_MONTH) + 1;
  const m = monthOf(day);
  return `${d > 1 ? num(d) + ' ' : ''}${MONTH_NAMES[m]} ${num(yearOf(state, day))}`;
}
export function seasonOf(day: number): 'winter' | 'spring' | 'summer' | 'autumn' {
  const m = monthOf(day);
  if (m === 11 || m <= 1) return 'winter';
  if (m <= 4) return 'spring';
  if (m <= 7) return 'summer';
  return 'autumn';
}
export const SEASON_AR = { winter: 'الشتاء', spring: 'الربيع', summer: 'الصيف', autumn: 'الخريف' };

export function ageOf(c: Character, day: number) {
  return Math.floor((day - c.born) / DAYS_PER_YEAR);
}

export function popTotal(p: { pop: PopByKlass }): number {
  let t = 0;
  for (const k of KLASSES) t += p.pop[k];
  return t;
}

export function emptyPop(): PopByKlass {
  return { farmers: 0, artisans: 0, merchants: 0, nobles: 0, clergy: 0, scholars: 0, officials: 0 };
}

export function emptyUnits(): Units {
  return { infantry: 0, archers: 0, cavalry: 0, guards: 0, siege: 0, scouts: 0 };
}

export function armySize(a: { units: Units }): number {
  let t = 0;
  for (const u of UNIT_TYPES) t += a.units[u];
  return t;
}

export function armyWage(a: Army, priceLevel: number): number {
  let w = 0;
  for (const u of UNIT_TYPES) w += a.units[u] * UNITS[u].wage;
  return w * priceLevel;
}

export function armyFood(a: Army): number {
  let f = 0;
  for (const u of UNIT_TYPES) f += a.units[u] * UNITS[u].food;
  return f;
}

export function provincesOf(state: GameState, fid: number): Province[] {
  return state.provinces.filter((p) => p.owner === fid);
}

export function controlledBy(state: GameState, fid: number): Province[] {
  return state.provinces.filter((p) => p.controller === fid);
}

export function armiesOf(state: GameState, fid: number): Army[] {
  return state.armies.filter((a) => a.faction === fid);
}

export function factionPop(state: GameState, fid: number): number {
  let t = 0;
  for (const p of state.provinces) if (p.owner === fid) t += popTotal(p);
  return t;
}

export function factionArmy(state: GameState, fid: number): number {
  let t = 0;
  for (const a of state.armies) if (a.faction === fid) t += armySize(a);
  return t;
}

export function debtOf(f: Faction): number {
  return sum(f.loans.map((l) => l.principal));
}

export function charById(state: GameState, id: number): Character | undefined {
  if (id < 0) return undefined;
  const c = state.characters[id];
  return c && c.id === id ? c : state.characters.find((x) => x.id === id);
}

export function armyById(state: GameState, id: number): Army | undefined {
  return state.armies.find((a) => a.id === id);
}

export function rulerOf(state: GameState, f: Faction): Character | undefined {
  return charById(state, f.ruler);
}

export function rulerTitle(state: GameState, f: Faction): string {
  const r = rulerOf(state, f);
  if (!r) return f.name;
  return `${r.gender === 'f' ? f.title.f : f.title.m} ${r.name}`;
}

/** gendered verb helper: g(char, 'يرفض', 'ترفض') */
export function g(c: { gender: 'm' | 'f' } | undefined, m: string, f: string) {
  return c && c.gender === 'f' ? f : m;
}

export function nextId(state: GameState): number {
  return state.nextId++;
}

export function rngOf(state: GameState): Rng {
  return new Rng(state.rng);
}
export function saveRng(state: GameState, r: Rng) {
  state.rng = r.s;
}

export function isAtWar(state: GameState, a: number, b: number): boolean {
  for (const w of state.wars) {
    if (w.ended) continue;
    if ((w.attackers.includes(a) && w.defenders.includes(b)) || (w.attackers.includes(b) && w.defenders.includes(a))) return true;
  }
  return false;
}

export function warsOf(state: GameState, fid: number) {
  return state.wars.filter((w) => !w.ended && (w.attackers.includes(fid) || w.defenders.includes(fid)));
}

export function enemiesOf(state: GameState, fid: number): number[] {
  const out = new Set<number>();
  for (const w of warsOf(state, fid)) {
    const mine = w.attackers.includes(fid) ? w.defenders : w.attackers;
    mine.forEach((x) => out.add(x));
  }
  return [...out];
}

export function hasTreaty(state: GameState, a: number, b: number, type: string): boolean {
  return state.treaties.some(
    (t) => t.type === type && ((t.a === a && t.b === b) || (t.a === b && t.b === a)) && t.until > state.day,
  );
}

/** Snapshot index of live treaties for hot loops (do not keep across mutations). */
export function treatyIndex(state: GameState) {
  const set = new Set<string>();
  for (const t of state.treaties) {
    if (t.until <= state.day) continue;
    set.add(`${t.a}|${t.b}|${t.type}`);
    set.add(`${t.b}|${t.a}|${t.type}`);
  }
  return (a: number, b: number, type: string) => set.has(`${a}|${b}|${type}`);
}

/** Snapshot of who is at war with whom. */
export function warIndex(state: GameState) {
  const m = new Map<number, Set<number>>();
  for (const w of state.wars) {
    if (w.ended) continue;
    for (const a of w.attackers)
      for (const d of w.defenders) {
        if (!m.has(a)) m.set(a, new Set());
        if (!m.has(d)) m.set(d, new Set());
        m.get(a)!.add(d);
        m.get(d)!.add(a);
      }
  }
  return m;
}

export function treatiesOf(state: GameState, fid: number) {
  return state.treaties.filter((t) => (t.a === fid || t.b === fid) && t.until > state.day);
}

export function alliesOf(state: GameState, fid: number): number[] {
  const out: number[] = [];
  for (const t of state.treaties) {
    if (t.until <= state.day) continue;
    if (t.type === 'alliance' || t.type === 'union' || t.type === 'federation') {
      if (t.a === fid) out.push(t.b);
      else if (t.b === fid) out.push(t.a);
    }
  }
  return [...new Set(out)];
}

export function defendersOf(state: GameState, fid: number): number[] {
  const out = new Set(alliesOf(state, fid));
  for (const t of state.treaties) {
    if (t.until <= state.day) continue;
    if (t.type === 'defensive') {
      if (t.a === fid) out.add(t.b);
      else if (t.b === fid) out.add(t.a);
    }
    if (t.type === 'tributary' && t.b === fid) out.add(t.a); // overlord protects tributary
  }
  return [...out];
}

export function neighborsOfFaction(state: GameState, fid: number): number[] {
  const out = new Set<number>();
  for (const p of state.provinces) {
    if (p.owner !== fid) continue;
    for (const n of p.neighbors) {
      const o = state.provinces[n].owner;
      if (o >= 0 && o !== fid) out.add(o);
    }
  }
  return [...out];
}

export function borderProvinces(state: GameState, fid: number, other: number): Province[] {
  return state.provinces.filter((p) => p.owner === fid && p.neighbors.some((n) => state.provinces[n].owner === other));
}

export function addEvent(
  state: GameState,
  type: string,
  factions: number[],
  vis: GameEvent['vis'],
  data: Record<string, any>,
  opts: { important?: boolean; cinematic?: string } = {},
): GameEvent {
  const ev: GameEvent = { id: nextId(state), day: state.day, type, factions, vis, data, ...opts };
  state.events.push(ev);
  return ev;
}

export function addModifier(f: { modifiers: { id: string; until: number; data?: Record<string, number> }[] }, id: string, until: number, data?: Record<string, number>) {
  const ex = f.modifiers.find((m) => m.id === id);
  if (ex) {
    ex.until = Math.max(ex.until, until);
    if (data) ex.data = { ...(ex.data ?? {}), ...data };
  } else f.modifiers.push({ id, until, data });
}

export function hasModifier(f: { modifiers: { id: string; until: number }[] }, id: string, day: number): boolean {
  return f.modifiers.some((m) => m.id === id && m.until > day);
}

export function modData(f: { modifiers: { id: string; until: number; data?: Record<string, number> }[] }, id: string, day: number) {
  return f.modifiers.find((m) => m.id === id && m.until > day)?.data;
}

export function addMemory(rel: { memories: any[] }, day: number, kind: string, weight: number, decay = 0.25, note?: string) {
  rel.memories.push({ day, kind, weight, decay, note });
  if (rel.memories.length > 30) rel.memories.splice(0, rel.memories.length - 30);
}

export function groupAvgLoyalty(f: Faction): number {
  let tw = 0;
  let t = 0;
  for (const k of Object.keys(f.groups) as Group[]) {
    const w = 10 + f.groups[k].influence;
    t += f.groups[k].loyalty * w;
    tw += w;
  }
  return t / tw;
}

export function transient(state: GameState) {
  if (!state.transient) state.transient = { capitalLost: [], capitalRevolution: [], battles: [] };
  return state.transient;
}

export function forever() {
  return FOREVER;
}

export function factionName(state: GameState, id: number): string {
  if (id < 0) return 'لا أحد';
  return state.factions[id]?.name ?? '؟';
}

export function playerFaction(state: GameState, seat: 'saud' | 'lina'): Faction {
  return state.factions[state.players[seat].faction];
}

export function seatOfFaction(state: GameState, fid: number): 'saud' | 'lina' | undefined {
  if (state.players.saud.faction === fid) return 'saud';
  if (state.players.lina.faction === fid) return 'lina';
  return undefined;
}

export function otherSeat(s: 'saud' | 'lina'): 'saud' | 'lina' {
  return s === 'saud' ? 'lina' : 'saud';
}

/** BFS distances from one province over land, honouring an access mask. */
export function bfsDistances(state: GameState, from: number, allowed: (id: number) => boolean, maxLen = 99): Int16Array {
  const dist = new Int16Array(state.provinces.length).fill(-1);
  dist[from] = 0;
  const q = [from];
  for (let h = 0; h < q.length; h++) {
    const cur = q[h];
    if (dist[cur] >= maxLen) continue;
    for (const n of state.provinces[cur].neighbors) {
      if (dist[n] >= 0) continue;
      dist[n] = dist[cur] + 1;
      if (!allowed(n)) continue; // reachable as a destination, not as a corridor
      q.push(n);
    }
  }
  return dist;
}

/** BFS path over land (and optionally sea) adjacency. */
export function findPath(
  state: GameState,
  from: number,
  to: number,
  opts: { sea?: boolean; maxLen?: number; avoid?: (p: Province) => boolean } = {},
): number[] | null {
  if (from === to) return [];
  const prev = new Map<number, number>();
  const q = [from];
  prev.set(from, -1);
  while (q.length) {
    const cur = q.shift()!;
    const p = state.provinces[cur];
    const nbrs = opts.sea ? [...p.neighbors, ...p.seaNeighbors] : p.neighbors;
    for (const n of nbrs) {
      if (prev.has(n)) continue;
      const np = state.provinces[n];
      if (np.terrain === 'sea' && !opts.sea) continue;
      if (opts.avoid && n !== to && opts.avoid(np)) continue;
      prev.set(n, cur);
      if (n === to) {
        const path: number[] = [];
        let c = to;
        while (c !== from) {
          path.unshift(c);
          c = prev.get(c)!;
        }
        if (opts.maxLen && path.length > opts.maxLen) return null;
        return path;
      }
      q.push(n);
    }
  }
  return null;
}

export function dist(a: { x: number; y: number }, b: { x: number; y: number }) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function dayInMonth(day: number) {
  return day % DAYS_PER_MONTH;
}
