// Delegated generals: a commander leads an entrusted army by real orders, in
// keeping with who they are; the crown hears reports it could actually know.
import { describe, expect, it } from 'vitest';
import { game } from './helpers';
import { resolveTurn } from '../../src/sim/turn';
import { applyAction } from '../../src/sim/actions';
import { delegatedArmiesStep, narrateCommander, temperamentOf, warReports } from '../../src/sim/delegation';
import { declareWar } from '../../src/sim/diplomacy';
import { Rng } from '../../src/sim/rng';
import { armySize, isAtWar } from '../../src/sim/util';
import { createGame } from '../../src/sim/create';
import type { Army, Character, GameState } from '../../src/sim/types';

/** a well-mixed generator for trial n (tiny seeds give correlated first draws) */
const R = (n = 1) => {
  const r = new Rng([(n * 2654435761) >>> 0, (n * 40503 + 17) >>> 0, (0x9e3779b9 ^ n) >>> 0, (12345 + n * 7919) >>> 0]);
  for (let i = 0; i < 8; i++) r.float();
  return r;
};

function frontier(s: GameState) {
  const fid = s.players.saud.faction;
  const f = s.factions[fid];
  const partner = s.players.lina.faction;
  for (const p of s.provinces) {
    if (p.owner !== fid || p.controller !== fid || p.id === f.capital) continue;
    for (const n of p.neighbors) {
      const q = s.provinces[n];
      if (q.owner >= 0 && q.owner !== fid && q.owner !== partner && s.factions[q.owner].alive && q.terrain !== 'sea') return { fid, P: p, Q: q, enemy: q.owner };
    }
  }
  throw new Error('no frontier');
}

/** Our army A at P, an enemy army at Q (next door) `ratio` times as large; at war. */
function scenario(seed: string, ratio: number, pers: Partial<Character['pers']>, extra: Partial<Character> = {}) {
  const { state: s } = game(seed);
  const { fid, P, Q, enemy } = frontier(s);
  const r = declareWar(s, new Rng([1, 1, 1, 1]), fid, enemy, 'conquest');
  if ('error' in r) throw new Error(r.error);
  const A = s.armies.find((a) => a.faction === fid)!;
  let c = s.characters.find((x) => x.id === A.commander && x.alive);
  if (!c) {
    c = s.characters.find((x) => x.alive && x.faction === fid && x.id !== s.factions[fid].ruler && x.armyId === undefined && !x.office)!;
    A.commander = c.id;
    c.armyId = A.id;
  }
  Object.assign(c.pers, pers);
  c.stats.mar = 10;
  c.loyalty = 70;
  c.born = s.day - 360 * 35;
  Object.assign(c, extra);
  A.location = P.id;
  A.path = [];
  A.morale = 0.7;
  A.stance = 'defend';
  A.delegated = true;
  for (const x of s.armies) if (x.faction === fid && x.id !== A.id) x.location = s.factions[fid].capital;
  const enemies = s.armies.filter((a) => a.faction === enemy);
  const E = enemies[0] ?? s.armies.find((a) => a.faction !== fid)!;
  for (const x of enemies) if (x.id !== E.id) x.location = s.factions[enemy].capital;
  E.faction = enemy;
  E.location = Q.id;
  const k = (armySize(A) * ratio) / Math.max(1, armySize(E));
  for (const u of Object.keys(E.units) as (keyof Army['units'])[]) E.units[u] = Math.round(E.units[u] * k);
  return { s, fid, A, E, c, P, Q, enemy };
}
const lastReport = (s: GameState, army: number) => [...s.events].reverse().find((e) => e.type === 'commander.report' && e.data.army === army);

describe('delegating an army', () => {
  it('is refused without a living commander, and can be taken back', () => {
    const { s, fid, A } = scenario('dlg-refuse', 1, {});
    A.delegated = false;
    const cmd = A.commander;
    A.commander = -1;
    const r = applyAction(s, R(), fid, { t: 'delegate', armyId: A.id, on: true });
    expect(r.ok).toBe(false);
    expect(r.msg).toBe('لا قائد لهذا الجيش');
    A.commander = cmd;
    expect(applyAction(s, R(), fid, { t: 'delegate', armyId: A.id, on: true }).ok).toBe(true);
    expect(A.delegated).toBe(true);
    expect(applyAction(s, R(), fid, { t: 'delegate', armyId: A.id, on: false }).ok).toBe(true);
    expect(A.delegated).toBe(false);
    // not someone else's army
    expect(applyAction(s, R(), s.players.lina.faction, { t: 'delegate', armyId: A.id, on: true }).ok).toBe(false);
  });

  it('the commander acts alone at war, through real orders, and reports it', () => {
    const { s, fid, A } = scenario('dlg-act', 0.4, { courage: 0.5, prudence: 0.5 });
    const other = s.armies.find((a) => a.faction === fid && a.id !== A.id)!;
    const otherLoc = other.location;
    delegatedArmiesStep(s, R());
    const e = lastReport(s, A.id)!;
    expect(e).toBeTruthy();
    expect(['attack', 'relieve']).toContain(e.data.kind);
    expect(A.path.length).toBeGreaterThan(0); // a real move order was applied
    expect(other.location).toBe(otherLoc); // armies not entrusted are left alone
    expect(other.path.length).toBe(0);
    expect(narrateCommander(s, e, fid)!.text.length).toBeGreaterThan(10);
  });

  it('reckless and cautious commanders decide differently in the same situation', () => {
    let retreatsCautious = 0;
    let retreatsReckless = 0;
    let attacksReckless = 0;
    for (let i = 0; i < 12; i++) {
      const a = scenario('dlg-temper', 1.5, { courage: 0.2, prudence: 0.85 });
      expect(temperamentOf(a.s, a.c).cautious).toBe(true);
      delegatedArmiesStep(a.s, R(i + 1));
      if (lastReport(a.s, a.A.id)?.data.kind === 'retreat') retreatsCautious++;
      const b = scenario('dlg-temper', 1.5, { courage: 0.9, prudence: 0.15 });
      expect(temperamentOf(b.s, b.c).reckless).toBe(true);
      delegatedArmiesStep(b.s, R(i + 1));
      const k = lastReport(b.s, b.A.id)?.data.kind;
      if (k === 'retreat') retreatsReckless++;
      if (k === 'attack') attacksReckless++;
    }
    expect(retreatsCautious).toBe(12);
    expect(retreatsReckless).toBe(0);
    expect(attacksReckless).toBeGreaterThan(0);
  });

  it('a disloyal commander sometimes simply does not move', () => {
    let excuses = 0;
    let moves = 0;
    for (let i = 0; i < 30; i++) {
      const a = scenario('dlg-disloyal', 0.4, { courage: 0.5, prudence: 0.5 }, { loyalty: 10 } as any);
      delegatedArmiesStep(a.s, R(i + 1));
      const k = lastReport(a.s, a.A.id)?.data.kind;
      if (k === 'excuse') excuses++;
      else if (a.A.path.length) moves++;
    }
    expect(excuses).toBeGreaterThan(5);
    expect(moves).toBeGreaterThan(5);
  });

  it("follows the crown's own march when the crown gives one", () => {
    const { s, fid, A } = scenario('dlg-obey', 0.4, { courage: 0.5, prudence: 0.5 });
    const f = s.factions[fid];
    f.lastAction[`dlg_${A.id}`] = -5; // the commander's own last choice was elsewhere
    const target = s.provinces.find((p) => p.owner === fid && p.id !== A.location && p.id !== f.capital && p.neighbors.length)!;
    expect(applyAction(s, R(), fid, { t: 'move', armyId: A.id, target: target.id }).ok).toBe(true);
    const path = A.path.slice();
    delegatedArmiesStep(s, R());
    expect(lastReport(s, A.id)!.data.kind).toBe('obey');
    expect(A.path).toEqual(path);
  });

  it('in peacetime puts down a revolt in our own land', () => {
    const { state: s } = game('dlg-peace');
    const fid = s.players.saud.faction;
    const f = s.factions[fid];
    const A = s.armies.find((a) => a.faction === fid && armySize(a) > 300)!;
    let c = s.characters.find((x) => x.id === A.commander && x.alive);
    if (!c) {
      c = s.characters.find((x) => x.alive && x.faction === fid && x.id !== f.ruler && x.armyId === undefined && !x.office)!;
      A.commander = c.id;
      c.armyId = A.id;
    }
    c.loyalty = 80;
    A.delegated = true;
    A.path = [];
    A.location = f.capital;
    const p = s.provinces.find((x) => x.owner === fid && x.id !== f.capital && f.capital !== undefined && s.provinces[f.capital].neighbors.includes(x.id))!;
    p.rebels = { strength: 200, cause: 'peasant', leader: -1, progress: 10, since: s.day } as any;
    expect(isAtWar(s, fid, s.players.lina.faction)).toBe(false);
    delegatedArmiesStep(s, R());
    const e = lastReport(s, A.id)!;
    expect(e.data.kind).toBe('suppress');
    expect(A.path[A.path.length - 1]).toBe(p.id);
  });
});

describe('war reports for the briefing', () => {
  it('report threats and requests the crown can know, and not what it cannot', () => {
    const { s, fid, A, Q, P } = scenario('dlg-report', 2.5, { courage: 0.5, prudence: 0.5 });
    const reports = warReports(s, fid);
    expect(reports.some((r) => r.text.includes(Q.settlement.name || Q.name))).toBe(true); // the enemy next door, estimated
    expect(reports.some((r) => r.text.includes('مددًا') && r.armyId === A.id)).toBe(true); // the commander asks for help
    // a siege of our province is grave news
    P.siege = { by: s.provinces[Q.id].owner, progress: 40 } as any;
    const r2 = warReports(s, fid);
    expect(r2[0].tone).toBe('grave');
    // an enemy army far away is not seen
    const enemyFar = s.armies.find((a) => a.faction === Q.owner && a.location !== Q.id);
    if (enemyFar) {
      const town = s.provinces[enemyFar.location].settlement.name;
      const near = s.provinces.some((p) => (p.owner === fid || p.controller === fid) && (p.id === enemyFar.location || p.neighbors.includes(enemyFar.location)));
      if (!near && town) expect(r2.some((r) => r.text.includes(town) && r.text.includes('جيش معادٍ'))).toBe(false);
    }
    // supply and pay problems of our own armies
    A.supply = 0.2;
    A.arrears = 2;
    const r3 = warReports(s, fid);
    expect(r3.some((r) => r.armyId === A.id && r.text.includes('المؤن'))).toBe(true);
  });
});

describe('the wider war still works', () => {
  it('NPC realms keep making war for two years without errors or broken books', () => {
    const { state: s } = createGame({ seed: 'dlg-npc', settings: { difficulty: 'merciless', solo: true, autoAdvanceMinutes: 0, maxYears: 40, turnLength: 'month' } });
    for (let i = 0; i < 24; i++) resolveTurn(s);
    expect(s.invariantErrors).toEqual([]);
    expect(s.wars.length).toBeGreaterThan(0);
    expect(s.events.some((e) => e.type === 'battle')).toBe(true);
  });

  it('a crown at war with entrusted armies plays two years cleanly, with reports', () => {
    const { s, fid } = scenario('dlg-campaign', 1, { courage: 0.6, prudence: 0.4 });
    for (const a of s.armies) {
      if (a.faction !== fid) continue;
      const c = s.characters.find((x) => x.id === a.commander && x.alive);
      if (c) a.delegated = true;
    }
    for (let i = 0; i < 24; i++) resolveTurn(s);
    expect(s.invariantErrors).toEqual([]);
    expect(s.events.filter((e) => e.type === 'commander.report').length).toBeGreaterThan(0);
  });

  it('is deterministic', () => {
    const run = () => {
      const { s, fid } = scenario('dlg-det', 1.2, { courage: 0.7, prudence: 0.3 });
      for (let i = 0; i < 6; i++) resolveTurn(s);
      return JSON.stringify(s.armies.filter((a) => a.faction === fid)) + s.events.filter((e) => e.type === 'commander.report').length;
    };
    expect(run()).toBe(run());
  });
});
