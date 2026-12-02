// A tiny observable store shared by the whole client.
import { useSyncExternalStore } from 'react';
import type { PlayerView } from '../sim/view';
import type { Geo, Seat, Action } from '../sim/types';
import type { Chapter } from '../sim/story';

export type Route = 'menu' | 'create' | 'join' | 'lobby' | 'game' | 'about';
export type ScreenId =
  | 'dashboard' | 'map' | 'council' | 'treasury' | 'military' | 'diplomacy' | 'intel' | 'society' | 'cities'
  | 'letters' | 'chronicle' | 'crises' | 'settings' | 'end'
  | 'projects' | 'story' | 'archive' | 'notifications' | 'audience'
  | 'palace' | 'legacy' | 'city' | 'mysteries';

export interface Toast { id: number; text: string; tone?: 'good' | 'bad' | 'info' }
export interface Preview { action: Action; ok: boolean; msg: string; plan?: any; note?: string }
export interface Interp { rid: string; via: string; understood: string[]; rejected: string[]; previews: Preview[]; answer?: string; note?: string; costUsd?: number; at?: number; summon?: { char: number; name: string } | null }
export interface AiReply { persona: string; title: string; text: string; proposals: Preview[]; via: 'ai' | 'rules'; note?: string; council?: { portfolio: string; speaker: string; stance: string; text: string }[]; costUsd?: number }
export interface AiMsg { role: 'user' | 'assistant'; text: string; at: number; seat?: Seat; proposals?: Preview[]; note?: string; council?: AiReply['council']; pending?: boolean; rid?: string }
export interface Cine { id: number; kind: string; headline: string; text: string; tone: string }
export type { Chapter };
export interface Prose { text: string | null; via?: string; note?: string; pending?: boolean }
export type PlayStyle = 'adventure' | 'kingdom' | 'expert';
export interface Prefs {
  music: boolean; sfx: boolean; motion: boolean; volume: number;
  musicVol: number; sfxVol: number; // music, interface sounds
  ambVol: number; notifyVol: number; // ambience, announcements (3.0)
  numerals: 'arab' | 'latn'; textScale: number;
  /** how much of the simulation the interface shows (3.0); the simulation itself is identical */
  style: PlayStyle;
  /** assistance, independent of difficulty (3.0) */
  help: { explain: boolean; suggest: boolean; simple: boolean };
  introDone: boolean;
}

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
  prefs: Prefs;
  /** this crown's monthly chapters, newest first */
  chapters: Chapter[];
  chaptersState: 'idle' | 'loading' | 'loaded' | 'end';
  /** a chapter that has just been written (shown once, after the cinematics) */
  freshChapter: Chapter | null;
  prose: Record<number, Prose>;
  /** the server's plans for design variants, by request id */
  plans: Record<string, Preview>;
  /** peaceful fast-forward: a pending request, why it cannot run now, and the last result */
  ff: { by: Seat; months: number } | null;
  ffBlockers: string[];
  ffResult: { months: number; reason: string | null; asked?: number; at: number } | null;
  /** a person summoned from the decree, waiting in the audience hall */
  audienceWith: number | null;
  focusProvince: number | null;
  pendingMove: number | null; // army id waiting for a destination on the map
  lastTurnSeen: number;
}

const PREFS_KEY = 'tc.prefs';
const DEFAULT_PREFS: Prefs = { music: true, sfx: true, motion: true, volume: 0.6, musicVol: 0.55, sfxVol: 0.8, ambVol: 0.45, notifyVol: 0.8, numerals: 'arab', textScale: 1, style: 'adventure', help: { explain: true, suggest: true, simple: true }, introDone: false };
function loadPrefs(): Prefs {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') };
  } catch {
    return { ...DEFAULT_PREFS };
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
  chapters: [],
  chaptersState: 'idle',
  freshChapter: null,
  prose: {},
  plans: {},
  ff: null,
  ffBlockers: [],
  ffResult: null,
  audienceWith: null,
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
    applyPrefs(state.prefs);
  }
  for (const s of subs) s();
}
const prefHooks: ((p: Prefs) => void)[] = [];
/** Modules that follow a preference (numerals, text size, motion) register here. */
export function onPrefs(fn: (p: Prefs) => void) {
  prefHooks.push(fn);
  fn(state.prefs);
}
function applyPrefs(p: Prefs) {
  document.documentElement.classList.toggle('reduce-motion', !p.motion);
  document.documentElement.style.setProperty('--text-scale', String(p.textScale || 1));
  for (const h of prefHooks) h(p);
}
export function setPrefs(patch: Partial<Prefs>) {
  setState((s) => ({ prefs: { ...s.prefs, ...patch } }));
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
