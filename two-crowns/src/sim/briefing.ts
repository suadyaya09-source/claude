// The crown's daily briefing and the clear format of each decision. STUB (implemented next).
import type { Decision, GameState, Seat } from './types';

export interface BriefItem { key: string; tone: 'grave' | 'bad' | 'gold' | 'good' | 'info'; text: string; why?: string; go?: string; action?: any; decree?: string; cta?: string; score: number }
export interface Briefing { greeting: string; summary: string; since: string[]; items: BriefItem[]; suggestions: { label: string; decree?: string; action?: any; go?: string }[]; calm: boolean }

export function briefing(_state: GameState, _seat: Seat): Briefing {
  return { greeting: '', summary: '', since: [], items: [], suggestions: [], calm: true };
}
export interface DecisionBrief { why: string; risks: string[]; unknown: string[]; council: { name: string; portfolio: string; option: string; reason: string; portrait?: number; gender?: 'm' | 'f' }[] }
export function decisionBrief(_state: GameState, _d: Decision, _fid: number): DecisionBrief {
  return { why: '', risks: [], unknown: [], council: [] };
}
