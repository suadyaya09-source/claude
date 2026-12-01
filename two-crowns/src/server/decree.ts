// The simulation's own reading of a royal decree (no AI): standard orders,
// creations of any kind, council and summit requests, questions, and wishes
// that cannot be granted. Every understandable instruction gets a meaningful
// answer: a validated order, a costed proposal, a report, or a reason.

import type { CustomSpec, GameState, Seat } from '../sim/types';
import { interpretCommand, type Interpretation } from '../sim/command';
import { designsFromText, impossibility, wantsCouncil, type DesignOutcome } from '../sim/intent';
import { applyAction } from '../sim/actions';
import { Rng } from '../sim/rng';
import { planFor } from '../sim/custom';
import { buildView } from '../sim/view';
import { fallbackReport, looksInformational } from './ai/digest';

export interface Preview {
  action: any;
  ok: boolean;
  msg: string;
  plan?: ReturnType<typeof planFor>['plan'];
  note?: string;
}

/** A royal creation offered for confirmation, with the simulation's own plan. */
export function projectPreview(state: GameState, fid: number, specIn: CustomSpec, note: string): Preview {
  const { spec, plan } = planFor(state, fid, specIn);
  const dry = applyAction(state, new Rng([1, 2, 3, 4]), fid, { t: 'customFound', spec }, true);
  return { action: { t: 'customFound', spec }, ok: plan.ok && dry.ok, msg: dry.msg, plan, note };
}

export interface DecreeReading {
  interp: Interpretation;
  info: boolean;
  council: boolean;
  summit: boolean;
  impossible: string | null;
  designs: DesignOutcome[];
  previews: Preview[];
  answer?: string;
  /** a plain order the rules understood completely (no AI needed) */
  complete: boolean;
}

export function decreeRules(state: GameState, seat: Seat, text: string): DecreeReading {
  const fid = state.players[seat].faction;
  const interp = interpretCommand(state, seat, text);
  const info = looksInformational(text);
  const meet = wantsCouncil(text);
  const impossible = impossibility(text);
  const designs = meet.council ? [] : designsFromText(state, seat, text);
  const previews: Preview[] = [
    ...interp.actions.map((a) => {
      const r = applyAction(state, new Rng([1, 2, 3, 4]), fid, a, true);
      return { action: a, ok: r.ok, msg: r.msg };
    }),
    ...designs.map((d) => projectPreview(state, fid, d.spec, d.note)),
    ...(meet.summit ? [{ action: { t: 'summit', agenda: text.slice(0, 300) }, ok: true, msg: 'دعوة التاج الآخر إلى لقاء ملكي مشترك حول هذا الأمر' }] : []),
  ];
  const parts: string[] = [];
  if (impossible) parts.push(`【ما لا يمكن】\n${impossible}${designs.length ? '\nوهذا أقرب ما يمكن فعله فعلًا:' : ''}`);
  if (designs.length) parts.push(`【قراءة الديوان】\n${designs.map((d) => `• ${d.spec.name}: ${d.note}`).join('\n')}\nالأرقام أدناه من حساب الديوان؛ اختر الحجم أو المراحل ثم اعتمد.`);
  if (meet.council) parts.push(fallbackReport(buildView(state, seat), 'مجلس وزراء نصيحه'));
  else if (info || (!interp.actions.length && !interp.rejected.length && !designs.length && !impossible)) parts.push(fallbackReport(buildView(state, seat), text));
  return {
    interp, info, council: meet.council, summit: meet.summit, impossible, designs, previews,
    answer: parts.join('\n\n') || undefined,
    complete: interp.actions.length > 0 && interp.rejected.length === 0 && !info && !designs.length && !meet.council,
  };
}
