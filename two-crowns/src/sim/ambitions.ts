// Personal royal ambitions measured by the simulation. STUB.
import type { Action, AmbitionKind, GameEvent, GameState, Seat } from './types';
import type { Rng } from './rng';
import { noR, type ExtNarration, type ExtResult } from './ext';

type AmbitionAction = Extract<Action, { t: 'ambitionSet' | 'ambitionDrop' }>;

export function applyAmbitionAction(_state: GameState, _rng: Rng, _fid: number, _a: AmbitionAction, _dry: boolean): ExtResult {
  return noR('غير متاح بعد');
}
export function ambitionStep(_state: GameState): void {}
export function ambitionsView(_state: GameState, _seat: Seat): any[] {
  return [];
}
/** The closest measurable ambition for a ruler's own words (null when none fits). */
export function ambitionFromText(_text: string): AmbitionKind | null {
  return null;
}
export function narrateAmbition(_state: GameState, _e: GameEvent, _viewer: number): ExtNarration | null {
  return null;
}
