// Armies led by their commanders' own judgement, and commanders' reports. STUB.
import type { GameEvent, GameState } from './types';
import type { Rng } from './rng';
import { noR, type ExtNarration, type ExtResult } from './ext';

export function applyDelegate(_state: GameState, _fid: number, _a: { armyId: number; on: boolean }, _dry: boolean): ExtResult {
  return noR('غير متاح بعد');
}
export function delegatedArmiesStep(_state: GameState, _rng: Rng): void {}
/** Short reports for the crown's briefing: supply, morale, sieges, threats, what delegated armies did. */
export function warReports(_state: GameState, _fid: number): { text: string; tone: 'good' | 'bad' | 'grave' | 'neutral'; armyId?: number }[] {
  return [];
}
export function narrateCommander(_state: GameState, _e: GameEvent, _viewer: number): ExtNarration | null {
  return null;
}
