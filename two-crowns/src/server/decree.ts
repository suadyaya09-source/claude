// The simulation's own reading of a royal decree (no AI): standard orders,
// creations of any kind, council and summit requests, questions, and wishes
// that cannot be granted. Every understandable instruction gets a meaningful
// answer: a validated order, a costed proposal, a report, or a reason.

import type { CustomSpec, GameState, Seat } from '../sim/types';
import { interpretCommand, type Interpretation } from '../sim/command';
import { designsFromText, impossibility, wantsCouncil, standingFromText, summonFromText, wantsAmbition, budgetFromText, discussionFromText, investigationFromText, goalFromText, type DesignOutcome } from '../sim/intent';
import { ambitionFromText, AMBITION_AR } from '../sim/ambitions';
import { activityFromText } from '../sim/activities';
import { describeStanding, standingOf } from '../sim/standing';
import { applyAction } from '../sim/actions';
import { Rng } from '../sim/rng';
import { planFor } from '../sim/custom';
import { buildView } from '../sim/view';
import { fallbackReport, looksInformational } from './ai/digest';
import { relationshipGoal, diplomaticPlan } from './royal-intent';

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
  const relationship = relationshipGoal(state, seat, text);
  if (relationship) {
    const previews = diplomaticPlan(state, seat, relationship, text);
    return {
      interp: {actions: [], understood: [], rejected: []}, info: false, council: false, summit: false,
      impossible: null, designs: [], previews, complete: true,
      answer: 'فهمت أن غايتك توثيق العلاقة مع ' + relationship.name + '. أقترح خطوات دبلوماسية حقيقية أدناه؛ اختر ما يناسبك. لا أستطيع ضمان موافقة الطرف الآخر أو رفع المودة بمجرد الأمر، لكن يمكن تحسينها بالأفعال مع الوقت.',
    };
  }
  const meet = wantsCouncil(text);
  const impossible = impossibility(text);
  const amb = wantsAmbition(text);
  const ambKind = amb.explicit ? ambitionFromText(text) : null;
  const explicitAmbition = !!ambKind && /(طموح|هدف|حلم|اطمح|أطمح|نطمح|غاي)/.test(text);
  const activity = meet.council ? null : activityFromText(state, seat, text);
  const standing = standingFromText(text);
  const summon = meet.council ? null : summonFromText(state, seat, text) ?? discussionFromText(state, seat, text);
  const budget = budgetFromText(state, seat, text);
  const probe = investigationFromText(state, seat, text);
  const goal = budget || probe || summon ? null : goalFromText(text);
  let designs = meet.council || explicitAmbition ? [] : designsFromText(state, seat, text);
  // a broad goal: the realm's real levers, and one costed creation the diwan would suggest
  const GOAL_DESIGN: Record<string, string> = {
    poverty: 'أبي أسس برنامج رعاية لمكافحة الفقر', economy: 'أبي أبني سوق كبير للتجار', army: 'آمر ببناء أكاديمية تجنيد وتأهيل عسكري',
    learning: 'أبي أؤسس مدرسة كبيرة للعلم', health: 'أبي أبني بيمارستان كبير', stability: 'أبي أسس ديوان مظالم ينصف الناس',
  };
  if (goal && !designs.length) designs = designsFromText(state, seat, GOAL_DESIGN[goal]).slice(0, 1);
  // the same request must not be read twice: an invitation is not a building order,
  // and «رواتب الجند… ٣٠٠» in a routine policy is not a call to recruit 300 men
  if (activity) designs = [];
  if (standing) interp.actions = interp.actions.filter((a) => !['recruit', 'payArrears', 'importFood', 'buyGrain'].includes(a.t));
  const dry = (a: any) => {
    const r = applyAction(state, new Rng([1, 2, 3, 4]), fid, a, true);
    return { action: a, ok: r.ok, msg: r.msg };
  };
  const extra: Preview[] = [];
  if (ambKind) extra.push(dry({ t: 'ambitionSet', text: text.trim().slice(0, 200), kind: ambKind, shared: amb.shared }));
  if (activity) extra.push(dry({ t: 'activityPropose', ...activity }));
  if (standing) extra.push(dry({ t: 'setStanding', policy: standing }));
  const f = state.factions[fid];
  if (budget) extra.push(dry({ t: 'setSpending', kind: budget.kind, level: budget.level }));
  if (probe) for (const c of probe.chars) extra.push(dry({ t: 'investigate', char: c.id }));
  const lever = (kind: keyof typeof f.spending, by: number) => {
    if (f.spending[kind] < 2) extra.push(dry({ t: 'setSpending', kind, level: Math.min(2, Math.round((f.spending[kind] + by) * 100) / 100) }));
  };
  if (goal === 'poverty') {
    lever('welfare', 0.3);
    if (!f.policies.granaryRelief) extra.push(dry({ t: 'setPolicy', key: 'granaryRelief', value: true }));
  } else if (goal === 'economy') {
    lever('maintenance', 0.2);
    if (!f.policies.merchantCharter) extra.push(dry({ t: 'setPolicy', key: 'merchantCharter', value: true }));
  } else if (goal === 'army') lever('militaryPay', 0.2);
  else if (goal === 'learning') lever('education', 0.3);
  else if (goal === 'health') lever('welfare', 0.3);
  else if (goal === 'stability') {
    lever('welfare', 0.2);
    extra.push(dry({ t: 'celebrate', kind: 'festival' }));
  }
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
  if (budget) parts.push(`【ميزانية】\nرفع مخصصات ${budget.label} إلى ${Math.round(budget.level * 100)}٪ من المعتاد؛ يظهر أثرها في الأشهر التالية، وكلفتها من الخزينة كل شهر.`);
  if (probe) parts.push(probe.named ? `【تحقيق سري】\nيتحرى صاحب الخبر عن ${probe.chars[0].name} في صمت. قد يكشف شيئًا وقد لا يجد شيئًا؛ ولو عُرف الأمر غضب صاحبه.` : `【تحقيق سري】\nأي وزير تقصد؟ هؤلاء أقل رجال المجلس رضًا عن العرش فيما يعرفه الديوان: ${probe.chars.map((c) => c.name).join('، ')}. اعتمد التحقيق مع من تشاء منهم، أو سمِّ غيره.`);
  if (goal) parts.push(`【خطة الديوان】\n${({ poverty: 'للفقر أدوات حقيقية دون رفع الضرائب: زيادة الرعاية، وفتح المخازن للمحتاجين، ومؤسسة دائمة ترعاهم. لكلٍّ كلفة من الخزينة، وأثره يظهر خلال أشهر.', economy: 'تنمية الاقتصاد دون ضرائب جديدة: طرق وأسواق، وامتيازات للتجار، ومشروع يجذب القوافل. الأثر بطيء لكنه يتراكم.', army: 'تطوير الجيش: رواتب منتظمة ترفع المعنويات، وتدريب منظم، وأكاديمية تخرّج الضباط. لكلٍّ كلفة دائمة.', learning: 'نشر العلم: مخصصات أكبر للتعليم، ومدرسة كبيرة تخرّج العلماء والكتّاب مع الوقت.', health: 'صحة الناس: رعاية أوسع، وبيمارستان يقاوم الأوبئة.', stability: 'تهدئة البلاد: رعاية أوسع، واحتفال يجمع الناس، وديوان ينصف المظلومين.' } as Record<string, string>)[goal]}\nاعتمد ما تشاء من البنود أدناه؛ لا يُنفَّذ شيء دون موافقتك.`);
  const recognized = !!(summon || ambKind || activity || standing || budget || probe || goal);
  // what the order reader could not place is no failure when the request was understood as a 3.0 one
  if (recognized && !interp.actions.length) interp.rejected = [];
  if (meet.council) parts.push(fallbackReport(buildView(state, seat), 'مجلس وزراء نصيحه'));
  else if (info || (!recognized && !interp.actions.length && !designs.length && !impossible)) {
    // never a bare "not understood": the realm as it stands, and how to ask for anything
    if (!info && interp.rejected.length) {
      interp.rejected = [];
      parts.push('【لم يجد الديوان أمرًا محددًا】\nهذا حال المملكة الآن. اطلب ما تشاء بكلماتك: سؤالًا، أو أمرًا، أو مشروعًا، أو مقابلة أحد رجال البلاط.');
    }
    parts.push(fallbackReport(buildView(state, seat), text));
  }
  return {
    interp, info, council: meet.council, summit: meet.summit, impossible, designs, previews,
    answer: parts.join('\n\n') || undefined,
    complete: ((interp.actions.length > 0 && interp.rejected.length === 0) || (recognized && !interp.actions.length)) && !info && !designs.length && !meet.council,
    summon,
  };
}
