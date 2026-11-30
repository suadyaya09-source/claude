// Runs one complete AI-vs-AI campaign headlessly and summarises what happened.
import { createGame } from '../../src/sim/create';
import { resolveTurn } from '../../src/sim/turn';
import { PROFILES, type AIProfile } from '../../src/sim/ai';
import { checkInvariants } from '../../src/sim/invariants';
import { debtOf, factionArmy, factionPop } from '../../src/sim/util';
import type { Difficulty, GameState, Seat } from '../../src/sim/types';

export interface Job {
  i: number;
  seed: string;
  difficulty: Difficulty;
  years: number;
  saud: string;
  lina: string;
}

export interface SeatResult {
  strategy: string;
  survived: boolean;
  thriving: boolean;
  status: string;
  defeatReason: string | null;
  provStart: number;
  provEnd: number;
  popStart: number;
  popEnd: number;
  treasuryEnd: number;
  debtEnd: number;
  peakDebt: number;
  defaults: number;
  warsFought: number;
  battlesWon: number;
  battlesLost: number;
  stability: number;
  legitimacy: number;
  coups: number;
  famines: number;
  rulersDied: number;
  exiled: boolean;
  restored: boolean;
}

export interface CampaignResult {
  job: Job;
  turns: number;
  ms: number;
  saud: SeatResult;
  lina: SeatResult;
  npcStart: number;
  npcAliveEnd: number;
  npcDestroyed: number;
  npcGrew: number;
  npcShrank: number;
  regimesSpawned: number;
  stats: GameState['stats'];
  battles: number;
  smallerWon: number;
  invariantErrors: string[];
  bothFallen: boolean;
  bilateralBond: number;
}

export function runCampaign(job: Job): CampaignResult {
  const t0 = Date.now();
  const { state } = createGame({ seed: job.seed, settings: { difficulty: job.difficulty, solo: false, autoAdvanceMinutes: 0, maxYears: job.years, turnLength: 'month' } });
  state.players.saud.ai = true;
  state.players.lina.ai = true;
  const profiles: Record<number, AIProfile> = { 0: PROFILES[job.saud], 1: PROFILES[job.lina] };
  const start = state.factions.map((f) => ({ prov: state.provinces.filter((p) => p.owner === f.id).length, pop: factionPop(state, f.id) }));
  const peakDebt = [0, 0];
  const nStart = state.factions.length;
  let turns = 0;
  while (!state.over && turns < job.years * 12 + 2) {
    resolveTurn(state, { profiles });
    turns++;
    for (const s of [0, 1]) peakDebt[s] = Math.max(peakDebt[s], debtOf(state.factions[s]));
  }
  checkInvariants(state);
  const battleEvents = state.events.filter((e) => e.type === 'battle');
  const seat = (s: Seat, idx: number): SeatResult => {
    const f = state.factions[state.players[s].faction];
    const provEnd = state.provinces.filter((p) => p.owner === f.id).length;
    const survived = f.alive && !state.players[s].defeated && f.status !== 'exile' && f.status !== 'fallen';
    const wars = state.wars.filter((w) => w.attackers.includes(f.id) || w.defenders.includes(f.id)).length;
    let won = 0;
    let lost = 0;
    for (const e of battleEvents) {
      if (e.data.winner === f.id) won++;
      else if (e.data.att === f.id || e.data.def === f.id) lost++;
    }
    return {
      strategy: idx === 0 ? job.saud : job.lina,
      survived,
      thriving: survived && provEnd >= start[f.id].prov && f.stability >= 50,
      status: f.status,
      defeatReason: state.players[s].defeatReason ?? null,
      provStart: start[f.id].prov,
      provEnd,
      popStart: start[f.id].pop,
      popEnd: factionPop(state, f.id),
      treasuryEnd: Math.round(f.treasury),
      debtEnd: Math.round(debtOf(f)),
      peakDebt: Math.round(peakDebt[idx]),
      defaults: f.creditDefaults,
      warsFought: wars,
      battlesWon: won,
      battlesLost: lost,
      stability: Math.round(f.stability),
      legitimacy: Math.round(f.legitimacy),
      coups: state.events.filter((e) => (e.type === 'coup.success' || e.type === 'revolution') && e.factions.includes(f.id)).length,
      famines: state.events.filter((e) => e.type === 'famine' && e.factions.includes(f.id)).length,
      rulersDied: state.events.filter((e) => e.type === 'succession' && e.factions.includes(f.id)).length,
      exiled: state.events.some((e) => e.type === 'crown.exiled' && e.factions[0] === f.id),
      restored: state.events.some((e) => e.type === 'crown.restored' && e.factions[0] === f.id),
    };
  };
  let npcGrew = 0;
  let npcShrank = 0;
  for (const f of state.factions.slice(2, nStart)) {
    const end = state.provinces.filter((p) => p.owner === f.id).length;
    if (end > start[f.id].prov) npcGrew++;
    if (end < start[f.id].prov) npcShrank++;
  }
  return {
    job,
    turns,
    ms: Date.now() - t0,
    saud: seat('saud', 0),
    lina: seat('lina', 1),
    npcStart: nStart - 2,
    npcAliveEnd: state.factions.slice(2).filter((f) => f.alive).length,
    npcDestroyed: state.factions.slice(2, nStart).filter((f) => !f.alive).length,
    npcGrew,
    npcShrank,
    regimesSpawned: state.factions.length - nStart,
    stats: state.stats,
    battles: battleEvents.length,
    smallerWon: battleEvents.filter((e) => (e.data.winner === e.data.att ? e.data.menA < e.data.menD : e.data.menD < e.data.menA)).length,
    invariantErrors: state.invariantErrors.slice(0, 5),
    bothFallen: state.endReason === 'bothFallen',
    bilateralBond: Math.round(state.bilateral.bond),
  };
  void factionArmy;
}
