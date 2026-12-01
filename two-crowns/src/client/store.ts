// A tiny observable store shared by the whole client.
import { useSyncExternalStore } from 'react';
import type { PlayerView } from '../sim/view';
import type { Geo, Seat, Action } from '../sim/types';

export type Route = 'menu' | 'create' | 'join' | 'lobby' | 'game' | 'about';
export type ScreenId =
  | 'dashboard' | 'map' | 'council' | 'treasury' | 'military' | 'diplomacy' | 'intel' | 'society' | 'cities'
  | 'letters' | 'chronicle' | 'crises' | 'settings' | 'end';

export interface Toast { id: number; text: string; tone?: 'good' | 'bad' | 'info' }
export interface Preview { action: Action; ok: boolean; msg: string }
export interface Interp { rid: string; via: string; understood: string[]; rejected: string[]; previews: Preview[]; answer?: string; note?: string; costUsd?: number; at?: number }
export interface AiReply { persona: string; title: string; text: string; proposals: Preview[]; via: 'ai' | 'rules'; note?: string; council?: { portfolio: string; speaker: string; stance: string; text: string }[]; costUsd?: number }
export interface AiMsg { role: 'user' | 'assistant'; text: string; at: number; seat?: Seat; proposals?: Preview[]; note?: string; council?: AiReply['council']; pending?: boolean; rid?: string }
export interface Cine { id: number; kind: string; headline: string; text: string; tone: string }

export interface AppState {
  route: Route;
  conn: 'idle' | 'connecting' | 'open' | 'closed' | 'denied';
  code: string | null;
  seat: Seat | null;
  lobby: any | null;
  geo: Geo | null;
  view: PlayerView | null;
  online: Record<Seat, boolean>;
  rewindRequest: Seat | null;
  aiAssist: boolean;
  screen: ScreenId;
  toasts: Toast[];
  cine: Cine[];
  interps: Record<string, Interp>;
  /** AI conversations by persona (this seat's own, plus the shared summit) */
  aiThreads: Record<string, AiMsg[]>;
  prefs: { music: boolean; sfx: boolean; motion: boolean; volume: number };
  focusProvince: number | null;
  pendingMove: number | null; // army id waiting for a destination on the map
  lastTurnSeen: number;
}

const PREFS_KEY = 'tc.prefs';
function loadPrefs(): AppState['prefs'] {
  try {
    return { music: true, sfx: true, motion: true, volume: 0.6, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') };
  } catch {
    return { music: true, sfx: true, motion: true, volume: 0.6 };
  }
}

let state: AppState = {
  route: 'menu',
  conn: 'idle',
  code: null,
  seat: null,
  lobby: null,
  geo: null,
  view: null,
  online: { saud: false, lina: false },
  rewindRequest: null,
  aiAssist: false,
  screen: 'dashboard',
  toasts: [],
  cine: [],
  interps: {},
  aiThreads: {},
  prefs: loadPrefs(),
  focusProvince: null,
  pendingMove: null,
  lastTurnSeen: 0,
};
const subs = new Set<() => void>();

export function getState() {
  return state;
}
export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
  const p = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...p };
  if (p.prefs) {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(state.prefs));
    } catch {}
    document.documentElement.classList.toggle('reduce-motion', !state.prefs.motion);
  }
  for (const s of subs) s();
}
export function useApp<T>(sel: (s: AppState) => T): T {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => sel(state),
  );
}
let toastId = 1;
export function toast(text: string, tone: Toast['tone'] = 'info') {
  const id = toastId++;
  setState((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, tone }] }));
  setTimeout(() => setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 4200);
}
export function go(screen: ScreenId) {
  setState({ screen });
  window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
}
