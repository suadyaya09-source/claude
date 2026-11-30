import { createGame } from '../../src/sim/create';
import type { Difficulty } from '../../src/sim/types';
export function game(seed = 'unit', difficulty: Difficulty = 'sovereign', years = 40) {
  return createGame({ seed, settings: { difficulty, solo: false, autoAdvanceMinutes: 0, maxYears: years, turnLength: 'month' } });
}
