// Shared adventures of the two crowns (القصر المشترك). STUB — implemented in 3.0 work.
import type { Action, GameEvent, GameState, Seat } from './types';
import type { Rng } from './rng';
import { noR, type ExtNarration, type ExtResult } from './ext';

type ActivityAction = Extract<Action, { t: 'activityPropose' | 'activityRespond' | 'activityChoice' }>;

export function applyActivityAction(_state: GameState, _rng: Rng, _fid: number, _a: ActivityAction, _dry: boolean): ExtResult {
  return noR('غير متاح بعد');
}
export function activitiesStep(_state: GameState, _rng: Rng): void {}
export function activitiesView(_state: GameState, _seat: Seat): any[] {
  return [];
}
export function narrateActivity(_state: GameState, _e: GameEvent, _viewer: number): ExtNarration | null {
  return null;
}
