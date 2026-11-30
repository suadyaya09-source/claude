import { createGame } from '../../src/sim/create';
import { resolveTurn } from '../../src/sim/turn';
import { PROFILES } from '../../src/sim/ai';
const { state } = createGame({ seed: process.argv[2] ?? 'x1', settings: { difficulty: 'sovereign', solo: false, autoAdvanceMinutes: 0, maxYears: 40, turnLength: 'month' } });
state.players.saud.ai = true; state.players.lina.ai = true;
const t0 = Date.now();
const n = Number(process.argv[3] ?? 120);
for (let m = 0; m < n; m++) resolveTurn(state, { profiles: { 0: PROFILES.adaptive, 1: PROFILES.adaptive } });
console.log('ms/turn', ((Date.now() - t0) / n).toFixed(2), 'errors', state.invariantErrors.length, state.invariantErrors.slice(0, 3), 'alive', state.factions.filter((f) => f.alive).length, 'stats', JSON.stringify(state.stats));
