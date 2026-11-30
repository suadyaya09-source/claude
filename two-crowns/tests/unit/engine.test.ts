import { describe, expect, it } from 'vitest';
import { Rng, hashNoise } from '../../src/sim/rng';
import { resolveTurn, totalHumans } from '../../src/sim/turn';
import { checkInvariants } from '../../src/sim/invariants';
import { ledgerBalanceError, credit, pay, transferGold } from '../../src/sim/ledger';
import { neighborsOfFaction, popTotal, armySize } from '../../src/sim/util';
import { PROFILES } from '../../src/sim/ai';
import { game } from './helpers';

describe('random numbers', () => {
  it('is deterministic per seed and differs across seeds', () => {
    const a = Rng.fromSeed('x');
    const b = Rng.fromSeed('x');
    const c = Rng.fromSeed('y');
    const sa = Array.from({ length: 50 }, () => a.next());
    expect(Array.from({ length: 50 }, () => b.next())).toEqual(sa);
    expect(Array.from({ length: 50 }, () => c.next())).not.toEqual(sa);
    expect(hashNoise('s', 1, 2)).toBe(hashNoise('s', 1, 2));
  });
});

describe('world creation', () => {
  it('builds a valid world for many seeds', () => {
    for (let i = 0; i < 12; i++) {
      const { state, geo } = game('w' + i);
      expect(state.factions.length).toBeGreaterThanOrEqual(17);
      expect(geo.cells.length).toBe(state.provinces.length);
      // the two crowns are neighbours and of comparable size
      expect(neighborsOfFaction(state, 0)).toContain(1);
      const p0 = state.provinces.filter((p) => p.owner === 0).length;
      const p1 = state.provinces.filter((p) => p.owner === 1).length;
      expect(Math.abs(p0 - p1)).toBeLessThanOrEqual(2);
      for (const f of state.factions) {
        expect(state.characters[f.ruler]?.alive).toBe(true);
        expect(state.provinces[f.capital].owner).toBe(f.id);
      }
      expect(state.characters[state.factions[0].ruler].name).toBe('سعود');
      expect(state.characters[state.factions[1].ruler].name).toBe('لينا');
      expect(checkInvariants(state)).toEqual([]);
    }
  });
  it('gives every realm the required attributes', () => {
    const { state } = game('attrs');
    for (const f of state.factions) {
      expect(f.name).toBeTruthy();
      expect(f.treasury).toBeGreaterThan(0);
      expect(Object.keys(f.groups).length).toBe(8);
      expect(f.relations.length).toBe(state.factions.length);
      expect(['primogeniture', 'seniority', 'elective', 'designation']).toContain(f.succession);
    }
  });
});

describe('simulation', () => {
  it('is fully deterministic from the same seed and orders', () => {
    const a = game('det').state;
    const b = game('det').state;
    for (const s of [a, b]) {
      s.players.saud.ai = true;
      s.players.lina.ai = true;
      for (let i = 0; i < 18; i++) resolveTurn(s, { profiles: { 0: PROFILES.aggressive, 1: PROFILES.peaceful } });
    }
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('keeps the books and the census consistent for years', () => {
    const { state } = game('books', 'merciless');
    state.players.saud.ai = true;
    state.players.lina.ai = true;
    for (let i = 0; i < 60; i++) {
      const before = totalHumans(state);
      resolveTurn(state, { profiles: { 0: PROFILES.borrowing, 1: PROFILES.irrational } });
      for (const f of state.factions) {
        expect(Math.abs(ledgerBalanceError(f))).toBeLessThan(0.5);
        expect(f.treasury).toBeGreaterThanOrEqual(0);
      }
      for (const p of state.provinces) for (const k of Object.keys(p.pop) as (keyof typeof p.pop)[]) expect(p.pop[k]).toBeGreaterThanOrEqual(0);
      for (const a of state.armies) expect(armySize(a)).toBeGreaterThanOrEqual(0);
      expect(totalHumans(state)).toBeGreaterThan(before * 0.8);
    }
    expect(state.invariantErrors).toEqual([]);
  });

  it('never lets money appear from an invalid source', () => {
    const { state } = game('ledger');
    const f = state.factions[0];
    expect(() => credit(f, 'magic', 1000)).toThrow();
    const before = f.treasury;
    expect(pay(f, 'court', before + 10_000)).toBe(before);
    expect(f.treasury).toBe(0);
    const g = state.factions[1];
    const sum = f.treasury + g.treasury;
    transferGold(g, f, 500);
    expect(f.treasury + g.treasury).toBeCloseTo(sum, 6);
  });

  it('lets the NPC world move on its own', () => {
    const { state } = game('npc');
    state.players.saud.ai = true;
    state.players.lina.ai = true;
    const owners0 = state.provinces.map((p) => p.owner).join(',');
    for (let i = 0; i < 48; i++) resolveTurn(state);
    expect(state.provinces.map((p) => p.owner).join(',')).not.toBe(owners0);
    expect(state.stats.battles + state.stats.wars).toBeGreaterThan(0);
    expect(state.events.filter((e) => e.type === 'treaty.signed' || e.type === 'peace').length).toBeGreaterThan(0);
  });

  it('ages characters and lets them die', () => {
    const { state } = game('ages');
    state.players.saud.ai = true;
    state.players.lina.ai = true;
    for (let i = 0; i < 120; i++) resolveTurn(state);
    expect(state.characters.filter((c) => !c.alive).length).toBeGreaterThan(5);
    expect(state.characters.length).toBeGreaterThan(400);
    expect(popTotal(state.provinces[state.factions[0].capital])).toBeGreaterThan(0);
  });
});
