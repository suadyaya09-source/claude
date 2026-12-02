// The simulation's own reading of a royal decree (no AI): standard orders,
// creations of any kind, council and summit requests, questions, and wishes
// that cannot be granted. Every understandable instruction gets a meaningful
// answer: a validated order, a costed proposal, a report, or a reason.

import type { CustomSpec, GameState, Seat } from '../sim/types';
import { interpretCommand, type Interpretation } from '../sim/command';
import { designsFromText, impossibility, wantsCouncil, standingFromText, summonFromText, wantsAmbition, type DesignOutcome } from '../sim/intent';
import { ambitionFromText, AMBITION_AR } from '../sim/ambitions';
import { activityFromText } from '../sim/activities';
import { describeStanding, standingOf } from '../sim/standing';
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
  /** a person summoned to a private audience («نادوا وزير الحرب») */
  summon?: { char: number; name: string } | null;
}

export function decreeRules(state: GameState, seat: Seat, text: string): DecreeReading {
  const fid = state.players[seat].faction;
  const interp = interpretCommand(state, seat, text);
  const info = looksInformational(text);
  const meet = wantsCouncil(text);
  const impossible = impossibility(text);
  const amb = wantsAmbition(text);
  const ambKind = amb.explicit ? ambitionFromText(text) : null;
  const explicitAmbition = !!ambKind && /(طموح|هدف|حلم|اطمح|أطمح|نطمح|غاي)/.test(text);
  const activity = meet.council ? null : activityFromText(state, seat, text);
  const standing = standingFromText(text);
  const summon = meet.council ? null : summonFromText(state, seat, text);
  const designs = meet.council || explicitAmbition ? [] : designsFromText(state, seat, text);
  const dry = (a: any) => {
    const r = applyAction(state, new Rng([1, 2, 3, 4]), fid, a, true);
    return { action: a, ok: r.ok, msg: r.msg };
  };
  const extra: Preview[] = [];
  if (ambKind) extra.push(dry({ t: 'ambitionSet', text: text.trim().slice(0, 200), kind: ambKind, shared: amb.shared }));
  if (activity) extra.push(dry({ t: 'activityPropose', ...activity }));
  if (standing) extra.push(dry({ t: 'setStanding', policy: standing }));
  const previews: Preview[] = [
    ...interp.actions.map((a) => {
      const r = applyAction(state, new Rng([1, 2, 3, 4]), fid, a, true);
      return { action: a, ok: r.ok, msg: r.msg };
    }),
    ...designs.map((d) => projectPreview(state, fid, d.spec, d.note)),
    ...(meet.summit ? [{ action: { t: 'summit', agenda: text.slice(0, 300) }, ok: true, msg: 'دعوة التاج الآخر إلى لقاء ملكي مشترك حول هذا الأمر' }] : []),
    ...extra,
  ];
  const parts: string[] = [];
  if (impossible) parts.push(`【ما لا يمكن】\n${impossible}${designs.length ? '\nوهذا أقرب ما يمكن فعله فعلًا:' : ''}`);
  if (designs.length) parts.push(`【قراءة الديوان】\n${designs.map((d) => `• ${d.spec.name}: ${d.note}`).join('\n')}\nالأرقام أدناه من حساب الديوان؛ اختر الحجم أو المراحل ثم اعتمد.`);
  if (summon) parts.push(`【مقابلة خاصة】\n${summon.name} بين يديك. ادخل مجلس المقابلات وحدّثه بما تريد؛ الحديث لا يستهلك الشهر، ولا يُنفَّذ شيء إلا بأمر تعتمده.`);
  if (ambKind) parts.push(`【طموح ${amb.shared ? 'مشترك ' : ''}للعهد】\nيقيسه الديوان بـ«${AMBITION_AR[ambKind]?.ar ?? ambKind}» من أحوال المملكة الفعلية، بثلاث مراحل. لا مهام مصطنعة: يتحقق حين يتحقق في العالم.`);
  if (activity) parts.push(`【مغامرة مشتركة】\nتُرسل الدعوة إلى التاج الآخر، ولا تتم إلا بموافقته؛ ثم يختار كل تاج دوره في المشهد.`);
  if (standing) parts.push(`【سياسة دائمة】\n${describeStanding({ ...standingOf(state, seat), ...standing }).join('؛ ')}.`);
  const recognized = !!(summon || ambKind || activity || standing);
  // what the order reader could not place is no failure when the request was understood as a 3.0 one
  if (recognized && !interp.actions.length) interp.rejected = [];
  if (meet.council) parts.push(fallbackReport(buildView(state, seat), 'مجلس وزراء نصيحه'));
  else if (info || (!recognized && !interp.actions.length && !interp.rejected.length && !designs.length && !impossible)) parts.push(fallbackReport(buildView(state, seat), text));
  return {
    interp, info, council: meet.council, summit: meet.summit, impossible, designs, previews,
    answer: parts.join('\n\n') || undefined,
    complete: ((interp.actions.length > 0 && interp.rejected.length === 0) || (recognized && !interp.actions.length)) && !info && !designs.length && !meet.council,
    summon,
  };
}
