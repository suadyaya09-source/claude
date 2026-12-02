// Function tools the model may call. Read tools only ever see the asking
// crown's fog-of-war view. The one "action" tool does not act: it validates
// proposed orders (schema + a dry run through the simulation) and hands them to
// the player, who must confirm before anything is queued. Orders still take
// effect only when the month is resolved by the simulation.

import type { Action, GameState, Seat } from '../../sim/types';
import type { PlayerView } from '../../sim/view';
import { applyAction } from '../../sim/actions';
import { Rng } from '../../sim/rng';
import { normalizeAr } from '../../sim/command';
import { actionSchema } from '../protocol';
import { planFor, type CustomPlan } from '../../sim/custom';
import { BUILDINGS, CUSTOM_CATEGORIES, CUSTOM_KINDS, CUSTOM_OPS, CUSTOM_SCALES, EFFECT_TARGETS, GROUPS, type CustomCategory } from '../../sim/types';
import { SECTIONS, characterDetail, factionLine, findCharacter, findFaction, findProvince, provinceDetail, proposalsDigest, realmSection, worldReport } from './digest';

export const ORDER_TYPES = [
  'setTax', 'setSpending', 'setPolicy', 'loan', 'repay', 'debase', 'importFood', 'buyGrain', 'releaseGrain', 'build', 'recruit', 'disband', 'move',
  'stance', 'mobilize', 'drill', 'payArrears', 'splitArmy', 'mergeArmies', 'setCommander', 'buildShips', 'appoint', 'dismiss', 'reward', 'investigate',
  'imprison', 'release', 'exile', 'execute', 'concede', 'celebrate', 'propose', 'respond', 'declareWar', 'breakTreaty', 'gift', 'embargo', 'denounce',
  'envoy', 'demand', 'spy', 'recallSpies', 'transfer', 'aid', 'decide', 'restore', 'jointArmy', 'fundProject', 'shareIntel',
  'customManage', 'customApprove', 'summit',
  // 3.0
  'activityPropose', 'activityRespond', 'activityChoice', 'ambitionSet', 'setStanding', 'mentor', 'delegate', 'mysteryInvestigate', 'mysteryAccuse',
] as const;

const N = (t: string) => ({ type: [t, 'null'] });
const ORDER_PROPS: Record<string, unknown> = {
  t: { type: 'string', enum: [...ORDER_TYPES], description: 'order type' },
  kind: N('string'), rate: N('number'), level: N('number'), key: N('string'), value: N('string'), lender: N('string'), amount: N('number'),
  months: N('integer'), loanId: N('integer'), province: N('integer'), building: N('string'), unit: N('string'), count: N('integer'), armyId: N('integer'),
  target: N('integer'), stance: N('string'), on: N('boolean'), share: N('number'), a: N('integer'), b: N('integer'), char: N('integer'), office: N('string'),
  promise: N('string'), to: N('string'), ptype: N('string'), goal: N('string'), provinces: { type: ['array', 'null'], items: { type: 'integer' } },
  treatyId: N('integer'), gold: N('number'), food: N('number'), agents: N('integer'), missionId: N('integer'), decisionId: N('integer'), option: N('string'),
  custom: N('string'), warId: N('integer'), note: N('string'), project: N('string'), projectId: N('integer'), proposalId: N('integer'), accept: N('boolean'),
  reportId: N('integer'), tribute: N('number'), secret: N('boolean'), id: N('integer'), op: { type: ['string', 'null'], enum: [...CUSTOM_OPS, null] }, agenda: N('string'),
  // 3.0: shared adventures (kind visit|expedition|hunt|festival|summit|inauguration|humanitarian|trade|gift|ruins), ambitions, standing policies, investigations
  place: N('integer'), scale: N('string'), choice: N('string'), method: N('string'), suspect: N('integer'), text: N('string'), shared: N('boolean'),
  reserve: N('number'), payArmy: N('number'), foodBelow: N('number'), foodBudget: N('number'), continueWorks: N('boolean'), keepTreaties: N('boolean'), reportSuspicious: N('boolean'),
};
const nullableEnum = (vals: readonly string[]) => ({ type: ['string', 'null'], enum: [...vals, null] });

const fn = (name: string, description: string, properties: Record<string, unknown>) => ({
  type: 'function' as const,
  name,
  description,
  strict: true,
  parameters: { type: 'object', additionalProperties: false, required: Object.keys(properties), properties },
});

export const TOOL_DEFS = {
  get_report: fn('get_report', "One section of the ruler's own realm report (authorised figures only). Sections: overview, treasury, food, military, society, provinces, court, crises (pending decisions), advice (the council's current counsel), partner (the other crown as known), intel, events (recent chronicle).", {
    section: { type: 'string', enum: [...SECTIONS] },
  }),
  get_world: fn('get_world', 'The known world: other realms (estimates from our diplomats and spies), wars between others, news headlines. Optional focus: a realm name.', {
    focus: N('string'),
  }),
  find_province: fn('find_province', 'Details of one province by id or name (ours in full, others as far as we know).', { query: { type: 'string' } }),
  find_realm: fn('find_realm', 'What we know about one realm by id, name or ruler name.', { query: { type: 'string' } }),
  find_person: fn('find_person', 'What we know about one person (our court, foreign rulers, the other crown) by id or name.', { query: { type: 'string' } }),
  propose_orders: fn('propose_orders', "Validate concrete orders and present them to the ruler for confirmation. Nothing is executed until the ruler confirms; orders take effect when the month is resolved. Use exact ids from the reports. For envoy target is a numeric realm id (NOT to); for gift/propose to is a realm id written as a string. For activityPropose kind is REQUIRED; scale modest is a safe default, and place may be null. When a tool reports a missing field, correct it and call again. Never claim an invalid order is ready. Fill unused fields with null. Rates are fractions (0.12 = 12%). Spending level 1 = normal (0..2). For transfer/aid 'to' is 'saud' or 'lina'; for loan 'lender' is 'merchants' or a realm id. Shared adventures with the other crown: activityPropose {kind: visit|expedition|hunt|festival|summit|humanitarian|trade|gift|ruins, place?, scale: modest|grand, note} (the other crown must accept). Ambitions: ambitionSet {text (the ruler's words), kind: learning|trade|poverty|navy|capital|federation|diplomacy|army|peace|wealth|expansion|faith|restore|empire, shared}. Standing routine: setStanding {reserve, payArmy, foodBelow, foodBudget, continueWorks, keepTreaties, reportSuspicious} (only the fields to change). mentor {char}; delegate {armyId, on}; mysteryInvestigate {id, method: audit|witness|spy|interrogate, suspect?}; mysteryAccuse {id, suspect}.", {
    orders: { type: 'array', maxItems: 8, items: { type: 'object', additionalProperties: false, required: Object.keys(ORDER_PROPS), properties: ORDER_PROPS } },
    rationale: { type: 'string' },
  }),
  design_project: fn('design_project', "Design a royal creation the ruler asked for: any institution, building, law, reform, programme, research effort, initiative, new city, or a joint project with the other crown. Never refuse an idea because it is unfamiliar: pick the closest kind, field and effect primitives. The simulation computes cost, duration, staff, capacity and every effect, validates the place and prerequisites, and returns the plan and cheaper alternatives; it is then shown to the ruler for confirmation. Location: a town or province name or #id of ours, or null for the capital.", {
    name: { type: 'string' },
    kind: { type: 'string', enum: [...CUSTOM_KINDS] },
    category: { type: 'string', enum: [...CUSTOM_CATEGORIES] },
    scale: { type: 'string', enum: [...CUSTOM_SCALES] },
    location: N('string'),
    purpose: { type: 'string' },
    effects: { type: 'array', maxItems: 3, items: { type: 'object', additionalProperties: false, required: ['target', 'group', 'building'], properties: { target: { type: 'string', enum: [...EFFECT_TARGETS] }, group: nullableEnum(GROUPS), building: nullableEnum(BUILDINGS) } } },
    reactions: { type: 'array', maxItems: 3, items: { type: 'object', additionalProperties: false, required: ['group', 'sign'], properties: { group: { type: 'string', enum: [...GROUPS] }, sign: { type: 'integer', enum: [1, -1] } } } },
    phased: { type: 'boolean' },
    joint_with_other_crown: { type: 'boolean' },
    our_share: N('number'),
    benefits: { type: 'array', maxItems: 4, items: { type: 'string' } },
    drawbacks: { type: 'array', maxItems: 4, items: { type: 'string' } },
    risks: { type: 'array', maxItems: 4, items: { type: 'string' } },
    milestones: { type: 'array', maxItems: 4, items: { type: 'string' } },
  }),
  remember: fn('remember', 'Store one short note in your persistent personal memory of this ruler (promises, slights, favours, preferences). Use sparingly.', {
    note: { type: 'string' },
  }),
};
export type ToolName = keyof typeof TOOL_DEFS;

export interface Proposal {
  action: Action;
  ok: boolean;
  msg: string;
  plan?: CustomPlan;
  note?: string;
}

/** Turn the model's flat, nullable order object into a protocol action. */
export function toAction(raw: Record<string, unknown>, view?: PlayerView): unknown {
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) if (v !== null && v !== undefined) o[k] = v;
  if (o.t === 'setPolicy' && typeof o.value === 'string') o.value = o.value === 'true' ? true : o.value === 'false' ? false : o.value;
  if (typeof o.lender === 'string' && /^\d+$/.test(o.lender)) o.lender = Number(o.lender);
  const idFields = ['province','armyId','target','a','b','char','loanId','treatyId','missionId','decisionId','warId','projectId','proposalId','reportId','id','place','suspect'];
  const numericId = (v: unknown) => typeof v === 'string' && /^#?\d+$/.test(normalizeAr(v)) ? Number(normalizeAr(v).replace(/^#/,'')) : v;
  for (const k of idFields) if (k in o) o[k]=numericId(o[k]);
  if ('to' in o && o.t !== 'transfer' && o.t !== 'aid') o.to=numericId(o.to);
  if (view) {
    const partner=view.partner;
    const namedRealm = (v: unknown) => {
      if(typeof v!=='string')return v;
      const n=normalizeAr(v).replace(/^(?:الملك|الملكه)\s+/, '');
      if(n==='lina'||n==='saud'||n==='لينا'||n==='سعود'||n==='التاج الاخر') {
        const target=n==='lina'||n==='لينا'?'lina':n==='saud'||n==='سعود'?'saud':partner.seat;
        return target===view.me.seat?view.me.faction:partner.faction;
      }
      const hits=view.factions.filter(f=>[f.name,f.short,f.ruler].some(s=>normalizeAr(s||'')===n));
      return hits.length===1?hits[0].id:v;
    };
    if(['envoy','denounce','embargo','declareWar','demand','spy'].includes(String(o.t))) {
      const v=o.target??o.to;
      if(v!==undefined)o.target=namedRealm(numericId(v));
    }
    if(['gift','propose'].includes(String(o.t))) {
      const v=o.to??o.target;
      if(v!==undefined)o.to=namedRealm(numericId(v));
    }
    if(['transfer','aid'].includes(String(o.t))) {
      const v=o.to??o.target;
      const n=typeof v==='string'?normalizeAr(v).replace(/^(?:الملك|الملكه)\s+/,''):v;
      if(n==='لينا'||n==='lina')o.to='lina';
      else if(n==='سعود'||n==='saud')o.to='saud';
      else if(n==='التاج الاخر'||numericId(v)===partner.faction)o.to=partner.seat;
    }
  }
  if(o.t==='activityPropose') {
    if(o.kind===undefined && typeof o.ptype==='string')o.kind=o.ptype;
    if(o.scale===undefined)o.scale='modest';
  }
  if (o.t === 'setStanding') {
    const policy: Record<string, unknown> = {};
    for (const k of ['reserve', 'payArmy', 'foodBelow', 'foodBudget', 'continueWorks', 'keepTreaties', 'reportSuspicious']) if (k in o) { policy[k] = o[k]; delete o[k]; }
    o.policy = policy;
  }
  return o;
}

export interface ToolContext {
  state: () => GameState;
  seat: Seat;
  view: () => PlayerView;
  /** which order types this persona may propose (null = any) */
  allow: ((a: Action) => boolean) | null;
  /** which fields of royal creation this persona may design (null = any) */
  designFields?: CustomCategory[] | null;
  proposals: Proposal[];
  memory: string[];
}

export function validateOrders(ctx: ToolContext, orders: Record<string, unknown>[]): Proposal[] {
  const st = ctx.state();
  const fid = st.players[ctx.seat].faction;
  const out: Proposal[] = [];
  for (const raw of orders.slice(0, 8)) {
    const parsed = actionSchema.safeParse(toAction(raw, ctx.view()));
    if (!parsed.success) {
      const fields=parsed.error.issues.map(i=>i.path.join('.')||'نوع الأمر').filter(Boolean);
      out.push({ action: raw as any, ok: false, msg: 'يحتاج الأمر إلى استكمال: '+[...new Set(fields)].join('، ')+'؛ أعد اقتراحه بالبيانات الصحيحة.' });
      continue;
    }
    const a = parsed.data as Action;
    if (ctx.allow && !ctx.allow(a)) {
      out.push({ action: a, ok: false, msg: 'هذا الأمر خارج صلاحية من يقترحه' });
      continue;
    }
    // the simulation decides whether the realm can actually do this (dry run, no change)
    const r = applyAction(st, new Rng([1, 2, 3, 4]), fid, a, true);
    const target = a.t==='envoy' ? st.factions[a.target] : undefined;
    const label = target ? 'إيفاد سفير إلى '+target.name+'؛ كلفته '+Math.round(60*st.factions[fid].priceLevel)+' دينار لمدة ٦ أشهر.' : '';
    out.push({ action: a, ok: r.ok, msg: r.msg || (r.ok ? label || 'أمر صالح؛ سيُنفّذ بعد الاعتماد عند انتهاء الشهر.' : 'تعذّر تنفيذ الأمر في الظروف الحالية.') });
  }
  return out;
}

const cap = (s: string, n = 3500) => (s.length > n ? s.slice(0, n) + '…' : s);

export function runTool(ctx: ToolContext, name: string, argsJson: string): string {
  let args: any = {};
  try {
    args = JSON.parse(argsJson || '{}');
  } catch {
    return 'خطأ: معاملات غير صالحة';
  }
  const v = ctx.view();
  switch (name as ToolName) {
    case 'get_report':
      return SECTIONS.includes(args.section) ? cap(realmSection(v, args.section) + (args.section === 'overview' ? `\nالعروض الدبلوماسية المعلّقة: ${proposalsDigest(v)}` : '')) : 'قسم غير معروف';
    case 'get_world':
      return cap(worldReport(v, args.focus ?? undefined));
    case 'find_province': {
      const p = findProvince(v, String(args.query ?? ''));
      return p ? provinceDetail(v, p) : 'لا نعرف إقليمًا بهذا الاسم';
    }
    case 'find_realm': {
      const f = findFaction(v, String(args.query ?? ''));
      return f ? factionLine(v, f) : 'لا نعرف مملكة بهذا الاسم';
    }
    case 'find_person': {
      const c = findCharacter(v, String(args.query ?? ''));
      return c ? characterDetail(v, c) : 'لا نعرف شخصًا بهذا الاسم';
    }
    case 'propose_orders': {
      if (!ctx.allow && ctx.allow !== null) return 'لا يحق لك اقتراح أوامر';
      const res = validateOrders(ctx, Array.isArray(args.orders) ? args.orders : []);
      for (const r of res) {
        if(r.ok) ctx.proposals.splice(0,ctx.proposals.length,...ctx.proposals.filter(p=>p.ok||p.action.t!==r.action.t||!p.msg.startsWith('يحتاج الأمر إلى استكمال')));
        if (!ctx.proposals.some((p) => JSON.stringify(p.action) === JSON.stringify(r.action))) ctx.proposals.push(r);
      }
      ctx.proposals.sort((a,b)=>Number(b.ok)-Number(a.ok));
      ctx.proposals.splice(10);
      return res.map((r, i) => `${i + 1}. ${r.ok ? 'صالح، بانتظار موافقة العاهل' : 'مرفوض'}: ${r.msg}`).join('\n') || 'لم تُقدَّم أوامر';
    }
    case 'design_project': {
      if (ctx.proposals.filter((p) => p.action.t === 'customFound').length >= 3) return 'ثلاثة تصاميم تكفي في جواب واحد';
      const st = ctx.state();
      const fid = st.players[ctx.seat].faction;
      if (ctx.designFields && !ctx.designFields.includes(args.category)) return `هذا خارج اختصاصك؛ يصممه من يختص بالمجال ${args.category}`;
      const place = args.location ? findProvince(v, String(args.location).replace(/^#/, '')) : undefined;
      if (args.location && (!place || place.owner !== fid)) return `الموقع «${args.location}» ليس من أرضنا؛ اختر إقليمًا من أقاليمنا أو اترك الموقع فارغًا للعاصمة`;
      const partner = args.joint_with_other_crown ? (ctx.seat === 'saud' ? 'lina' : 'saud') : null;
      const { spec, plan } = planFor(st, fid, {
        name: args.name, kind: args.kind, category: args.category, scale: args.scale, location: place?.id ?? st.factions[fid].capital,
        purpose: args.purpose, phased: !!args.phased, partner, share: partner ? Number(args.our_share ?? 0.5) : undefined,
        effects: (args.effects ?? []).map((e: any) => ({ target: e.target, group: e.group ?? undefined, building: e.building ?? undefined })),
        reactions: args.reactions ?? [],
        notes: { benefits: args.benefits, drawbacks: args.drawbacks, risks: args.risks, milestones: args.milestones },
      } as any);
      const dry = applyAction(st, new Rng([1, 2, 3, 4]), fid, { t: 'customFound', spec }, true);
      ctx.proposals.push({ action: { t: 'customFound', spec }, ok: plan.ok && dry.ok, msg: dry.msg, plan });
      return [
        `${plan.ok ? 'خطة صالحة، تُعرض على العاهل' : 'لا يمكن البدء كما صُمّم'}: «${spec.name}» (${spec.kind}/${spec.category}/${spec.scale}${spec.phased ? '، على مراحل' : ''}${partner ? '، مشترك' : ''}) في ${st.provinces[spec.location]?.settlement.name}`,
        `الكلفة ${Math.round(plan.cost)} دينار على ${plan.months} شهرًا؛ القسط ${plan.instalment} شهريًا؛ التشغيل ${plan.monthly} شهريًا؛ العاملون ${plan.staff}؛ الطاقة ${plan.capacity} ${plan.capacityUnit}`,
        `الآثار: ${plan.effects.map((e) => `${e.label}: ${e.perMonth}`).join('؛ ')}`,
        plan.politics.length ? `ردود الفئات: ${plan.politics.map((p) => `${p.label} ${p.delta > 0 ? '+' : ''}${p.delta}`).join('، ')}` : '',
        `القدرة على الدفع: ${plan.affordability.verdict} (الخزينة ${plan.affordability.treasury}، صافي الشهر الماضي ${plan.affordability.netMonthly})`,
        plan.problems.length ? `موانع: ${plan.problems.join('؛ ')}` : '',
        plan.warnings.length ? `تحذيرات: ${plan.warnings.join('؛ ')}` : '',
        plan.alternatives.length ? `بدائل: ${plan.alternatives.map((a) => `${a.label} — ${a.cost} دينار على ${a.months} شهرًا، قسط ${a.instalment}`).join('؛ ')}` : '',
      ].filter(Boolean).join('\n');
    }
    case 'remember': {
      const note = String(args.note ?? '').trim().slice(0, 200);
      if (note && !ctx.memory.includes(note)) {
        ctx.memory.push(note);
        ctx.memory.splice(0, Math.max(0, ctx.memory.length - 16));
      }
      return 'حُفظ';
    }
  }
  return 'أداة غير معروفة';
}
