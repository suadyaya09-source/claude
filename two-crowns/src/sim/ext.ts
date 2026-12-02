// Shared contracts for the 3.0 adventure modules (activities, mysteries,
// generals, ambitions, legacy, standing policies). Each module owns its own
// state, actions, monthly step, view and narration; turn.ts, actions.ts,
// view.ts and narrative.ts only call into them.

export interface ExtNarration {
  text: string;
  tone: 'good' | 'bad' | 'neutral' | 'grave';
  headline?: string | null;
}
export interface ExtResult {
  ok: boolean;
  msg: string;
  partial?: boolean;
}
export const okR = (msg: string, partial = false): ExtResult => ({ ok: true, msg, partial });
export const noR = (msg: string): ExtResult => ({ ok: false, msg });
