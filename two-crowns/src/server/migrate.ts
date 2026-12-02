// Versioned game-state serialisation: older saves are upgraded in place so a
// campaign survives server updates.

import { STATE_VERSION, type GameState } from '../sim/types';

export function migrateState(raw: any): GameState {
  const s = raw as any;
  if (typeof s.version !== 'number') throw new Error('not a Two Crowns save');
  if (s.version > STATE_VERSION) throw new Error(`save version ${s.version} is newer than this server (${STATE_VERSION})`);
  // v1 -> v2: demographic ledger, prisoners, per-turn pace
  if (s.version < 2) {
    s.demo ??= { births: 0, deaths: 0, killed: 0, starved: 0, executed: 0, emigrated: 0, immigrated: 0 };
    for (const f of s.factions) f.prisoners ??= {};
    for (const k of ['saud', 'lina']) s.players[k].pace ??= 'month';
    for (const a of s.armies) a.moveDays ??= 0;
    s.version = 2;
  }
  // v2 -> v3: last completed month's ledger kept separately
  if (s.version < 3) {
    for (const f of s.factions) f.ledgerPrev ??= { income: {}, expense: {}, start: f.treasury, end: f.treasury };
    s.version = 3;
  }
  // v3 -> v4: royal creations (custom institutions) and story arcs. Nothing is
  // invented for older campaigns: they simply start with none.
  if (s.version < 4) {
    s.customs ??= [];
    s.arcs ??= [];
    s.version = 4;
  }
  // v4 -> v5 (3.0): shared adventures, mysteries, ambitions, legacy and standing
  // policies. Older campaigns start with none; their past is not rewritten.
  if (s.version < 5) {
    s.activities ??= [];
    s.mysteries ??= [];
    s.ambitions ??= [];
    s.legacy ??= [];
    s.version = 5;
  }
  s.transient = undefined;
  return s as GameState;
}
