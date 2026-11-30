import { describe, expect, it } from 'vitest';
import { fightBattle } from '../../src/sim/military';
import { Rng } from '../../src/sim/rng';
import { newArmy } from '../../src/sim/actions';
import { declareWar } from '../../src/sim/diplomacy';
import type { GameState } from '../../src/sim/types';
import { game } from './helpers';

function setup(seed: string) {
  const { state } = game(seed);
  const rng = Rng.fromSeed(seed);
  state.wars = [];
  declareWar(state, rng, 0, 1, 'conquest');
  return { state, rng };
}
function army(state: GameState, f: number, loc: number, men: number, q: Partial<{ training: number; morale: number; cav: number }> = {}) {
  const a = newArmy(state, f, loc, 'test');
  a.units.cavalry = Math.round(men * (q.cav ?? 0.15));
  a.units.archers = Math.round(men * 0.2);
  a.units.infantry = men - a.units.cavalry - a.units.archers;
  a.training = q.training ?? 0.5;
  a.morale = q.morale ?? 0.7;
  a.equipment = 0.6;
  state.armies.push(a);
  return a;
}

describe('battles', () => {
  it('lets numbers, terrain, morale and leadership all matter', () => {
    let largeWinsOpen = 0;
    let smallWinsDefended = 0;
    const N = 160;
    for (let i = 0; i < N; i++) {
      const { state } = setup('c' + (i % 4));
      const rng = new Rng([i * 7 + 1, 11, 13, i + 17]);
      const plains = state.provinces.find((p) => p.terrain === 'plains')!;
      plains.buildings.walls = 0;
      const a1 = army(state, 0, plains.id, 10000);
      const d1 = army(state, 1, plains.id, 6700);
      if (fightBattle(state, rng, plains, [a1], [d1]).attackerWon) largeWinsOpen++;
      const hill = state.provinces.find((p) => p.terrain === 'mountains' || p.terrain === 'hills')!;
      hill.buildings.walls = 2;
      hill.controller = 1;
      const a2 = army(state, 0, hill.id, 9000, { morale: 0.45, training: 0.35, cav: 0.4 });
      const d2 = army(state, 1, hill.id, 5000, { morale: 0.9, training: 0.8 });
      if (!fightBattle(state, rng, hill, [a2], [d2]).attackerWon) smallWinsDefended++;
    }
    expect(largeWinsOpen / N).toBeGreaterThan(0.6);
    expect(largeWinsOpen / N).toBeLessThan(0.99);
    expect(smallWinsDefended / N).toBeGreaterThan(0.2);
  });

  it('records casualties as deaths, wounded and prisoners without inventing men', () => {
    const { state } = setup('cas');
    const rng = new Rng([5, 6, 7, 8]);
    const p = state.provinces.find((x) => x.terrain === 'plains')!;
    const a = army(state, 0, p.id, 8000);
    const d = army(state, 1, p.id, 8000);
    const before = 16000;
    const res = fightBattle(state, rng, p, [a], [d]);
    const after = Object.values(a.units).reduce((x, y) => x + y, 0) + Object.values(d.units).reduce((x, y) => x + y, 0) + a.wounded + d.wounded;
    const prisoners = Object.values(state.factions[res.winner].prisoners).reduce((x, y) => x + y, 0);
    expect(after + prisoners + state.demo.killed).toBeLessThanOrEqual(before + 2);
    expect(after + prisoners + state.demo.killed).toBeGreaterThanOrEqual(before - 2);
  });
});
