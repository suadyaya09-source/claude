// Peaceful fast-forward: several months pass at once, only with both crowns'
// consent, and only while nothing needs them. It stops the moment something
// does — a decision, a war, an invitation, a crisis, a defeat — so no one is
// ever carried past a moment that matters.

import type { GameEvent, GameState } from './types';
import { SEATS } from './types';
import { warsOf } from './util';

function humans(state: GameState): number[] {
  return SEATS.filter((s) => !state.players[s].ai && !state.players[s].defeated).map((s) => state.players[s].faction);
}

/** Why the months cannot pass quietly right now (empty: they can). */
export function ffBlockers(state: GameState): string[] {
  const out: string[] = [];
  if (state.over) return ['انتهت الحملة'];
  const hs = humans(state);
  const mine = (fid: number) => hs.includes(fid);
  if (hs.some((fid) => warsOf(state, fid).length)) out.push('حرب قائمة');
  if (state.decisions.some((d) => mine(d.faction) && !d.resolved)) out.push('مسائل تنتظر القرار');
  if ((state.activities ?? []).some((a) => a.status === 'invited' || a.status === 'scene')) out.push('مغامرة مشتركة تنتظر');
  if (state.customs.some((c) => c.status === 'awaiting')) out.push('مشروع مشترك ينتظر الموافقة');
  if (state.inbox.some((i) => mine(i.faction) && i.status === 'pending')) out.push('عروض دبلوماسية تنتظر الرد');
  if (state.provinces.some((p) => mine(p.owner) && (p.famine || p.rebels || (p.siege && !mine(p.siege.by))))) out.push('أزمة قائمة في المملكة');
  if (state.plots.some((p) => mine(p.faction) && p.discovered.includes(p.faction))) out.push('مؤامرة مكشوفة لم تُحسم');
  return out;
}

const STOP_TYPES = /^(war\.declared|battle|siege\.start|capital\.fallen|coup|plot\.discovered|assassination|revolt|famine|epidemic|mystery\.opened|activity\.proposed|custom\.(completed|collapsed|abandoned|destroyed)|ambition\.achieved|legacy\.title|crown\.|ruler\.)/;

/** After a month passed: why the fast-forward must stop (null: it may go on). */
export function ffInterruption(state: GameState, sinceEventId: number): string | null {
  const hs = humans(state);
  const fresh = state.events.filter((e: GameEvent) => e.id > sinceEventId && e.factions.some((f) => hs.includes(f)));
  const hit = fresh.find((e) => e.important || STOP_TYPES.test(e.type));
  if (hit) return 'حدث مهم يستدعي العرش';
  const b = ffBlockers(state);
  return b.length ? b[0] : null;
}
