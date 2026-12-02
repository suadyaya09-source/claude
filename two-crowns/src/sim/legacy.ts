// Earned historical titles and justified shames. STUB.
import type { GameEvent, GameState } from './types';
import type { ExtNarration } from './ext';

export function legacyStep(_state: GameState): void {}
export function legacyView(_state: GameState): any {
  return { titles: [] };
}
export function narrateLegacy(_state: GameState, _e: GameEvent, _viewer: number): ExtNarration | null {
  return null;
}
