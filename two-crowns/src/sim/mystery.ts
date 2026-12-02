// Historical mysteries and investigations with fixed underlying truth. STUB.
import type { Action, GameEvent, GameState } from './types';
import type { Rng } from './rng';
import { noR, type ExtNarration, type ExtResult } from './ext';

type MysteryAction = Extract<Action, { t: 'mysteryInvestigate' | 'mysteryAccuse' | 'mysteryClose' }>;

export function applyMysteryAction(_state: GameState, _rng: Rng, _fid: number, _a: MysteryAction, _dry: boolean): ExtResult {
  return noR('غير متاح بعد');
}
export function mysteryStep(_state: GameState, _rng: Rng): void {}
export function mysteriesView(_state: GameState, _fid: number): any[] {
  return [];
}
export function narrateMystery(_state: GameState, _e: GameEvent, _viewer: number): ExtNarration | null {
  return null;
}
