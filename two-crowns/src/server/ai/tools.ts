// Function tools the model may call. Read tools only ever see the asking
// crown's fog-of-war view. The one "action" tool does not act: it validates
// proposed orders (schema + a dry run through the simulation) and hands them to
// the player, who must confirm before anything is queued. Orders still take
// effect only when the month is resolved by the simulation.

import type { Action, GameState, Seat } from '../../sim/types';
import type { PlayerView } from '../../sim/view';
import { applyAction } from '../../sim/actions';
import { Rng } from '../../sim/rng';
import { actionSchema } from '../protocol';
import { SECTIONS, characterDetail, factionLine, findCharacter, findFaction, findProvince, provinceDetail, proposalsDigest, realmSection, worldReport } from './digest';

export const ORDER_TYPES = [
  'setTax', 'setSpending', 'setPolicy', 'loan', 'repay', 'debase', 'importFood', 'buyGrain', 'releaseGrain', 'build', 'recruit', 'disband', 'move',
  'stance', 'mobilize', 'drill', 'payArrears', 'splitArmy', 'mergeArmies', 'setCommander', 'buildShips', 'appoint', 'dismiss', 'reward', 'investigate',
  'imprison', 'release', 'exile', 'execute', 'concede', 'celebrate', 'propose', 'respond', 'declareWar', 'breakTreaty', 'gift', 'embargo', 'denounce',
  'envoy', 'demand', 'spy', 'recallSpies', 'transfer', 'aid', 'decide', 'restore', 'jointArmy', 'fundProject', 'shareIntel',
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
  reportId: N('integer'), tribute: N('number'), secret: N('boolean'),
};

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
  propose_orders: fn('propose_orders', "Validate concrete orders and present them to the ruler for confirmation. Nothing is executed until the ruler confirms; orders take effect when the month is resolved. Use exact ids from the reports. Fill unused fields with null. Rates are fractions (0.12 = 12%). Spending level 1 = normal (0..2). For transfer/aid 'to' is 'saud' or 'lina'; for loan 'lender' is 'merchants' or a realm id.", {
    orders: { type: 'array', maxItems: 8, items: { type: 'object', additionalProperties: false, required: Object.keys(ORDER_PROPS), properties: ORDER_PROPS } },
    rationale: { type: 'string' },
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
}

/** Turn the model's flat, nullable order object into a protocol action. */
export function toAction(raw: Record<string, unknown>): unknown {
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) if (v !== null && v !== undefined) o[k] = v;
  if (o.t === 'setPolicy' && typeof o.value === 'string') o.value = o.value === 'true' ? true : o.value === 'false' ? false : o.value;
  if (typeof o.lender === 'string' && /^\d+$/.test(o.lender)) o.lender = Number(o.lender);
  if (typeof o.to === 'string' && /^\d+$/.test(o.to)) o.to = Number(o.to);
  return o;
}

export interface ToolContext {
  state: () => GameState;
  seat: Seat;
  view: () => PlayerView;
  /** which order types this persona may propose (null = any) */
  allow: ((a: Action) => boolean) | null;
  proposals: Proposal[];
  memory: string[];
}

export function validateOrders(ctx: ToolContext, orders: Record<string, unknown>[]): Proposal[] {
  const st = ctx.state();
  const fid = st.players[ctx.seat].faction;
  const out: Proposal[] = [];
  for (const raw of orders.slice(0, 8)) {
    const parsed = actionSchema.safeParse(toAction(raw));
    if (!parsed.success) {
      out.push({ action: raw as any, ok: false, msg: `أمر غير مكتمل أو غير صالح (${String(raw.t)})` });
      continue;
    }
    const a = parsed.data as Action;
    if (ctx.allow && !ctx.allow(a)) {
      out.push({ action: a, ok: false, msg: 'هذا الأمر خارج صلاحية من يقترحه' });
      continue;
    }
    // the simulation decides whether the realm can actually do this (dry run, no change)
    const r = applyAction(st, new Rng([1, 2, 3, 4]), fid, a, true);
    out.push({ action: a, ok: r.ok, msg: r.msg });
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
      for (const r of res) if (!ctx.proposals.some((p) => JSON.stringify(p.action) === JSON.stringify(r.action))) ctx.proposals.push(r);
      ctx.proposals.splice(10);
      return res.map((r, i) => `${i + 1}. ${r.ok ? 'صالح، بانتظار موافقة العاهل' : 'مرفوض'}: ${r.msg}`).join('\n') || 'لم تُقدَّم أوامر';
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
