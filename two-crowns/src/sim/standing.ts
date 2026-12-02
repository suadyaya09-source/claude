// Standing royal policies: routine the court carries out every month on the
// crown's instructions, within the limits the crown set (a treasury reserve,
// a monthly budget). Important decisions stay with the crown; routine does not
// need a monthly order. Everything here goes through the same ledger and the
// same rules as a hand-given order.

import type { Action, GameEvent, GameState, Seat, StandingPolicies } from './types';
import { DEFAULT_STANDING, SEATS } from './types';
import type { Rng } from './rng';
import { addEvent, clamp, gold, num } from './util';
import { applyAction } from './actions';
import { proposeOrResolve } from './ai';
import { noR, okR, type ExtNarration, type ExtResult } from './ext';

export function standingOf(state: GameState, seat: Seat): StandingPolicies {
  return { ...DEFAULT_STANDING, ...(state.players[seat].standing ?? {}) };
}

const LIMIT = 1_000_000;
function clean(p: Partial<StandingPolicies>): Partial<StandingPolicies> {
  const out: Partial<StandingPolicies> = {};
  const n = (v: unknown, max: number) => clamp(Math.round(Number(v) || 0), 0, max);
  if (p.reserve !== undefined) out.reserve = n(p.reserve, LIMIT);
  if (p.payArmy !== undefined) out.payArmy = n(p.payArmy, LIMIT);
  if (p.foodBelow !== undefined) out.foodBelow = clamp(Number(p.foodBelow) || 0, 0, 24);
  if (p.foodBudget !== undefined) out.foodBudget = n(p.foodBudget, LIMIT);
  if (p.continueWorks !== undefined) out.continueWorks = !!p.continueWorks;
  if (p.keepTreaties !== undefined) out.keepTreaties = !!p.keepTreaties;
  if (p.reportSuspicious !== undefined) out.reportSuspicious = !!p.reportSuspicious;
  return out;
}

export function describeStanding(p: StandingPolicies): string[] {
  const out: string[] = [];
  if (p.reserve > 0) out.push(`الإبقاء على ${gold(p.reserve)} في الخزينة على الأقل`);
  if (p.payArmy > 0) out.push(`دفع متأخرات الجند تلقائيًا حتى ${gold(p.payArmy)} شهريًا`);
  if (p.foodBelow > 0 && p.foodBudget > 0) out.push(`استيراد الحبوب إذا قلّ الغذاء عن ${num(p.foodBelow)} أشهر، حتى ${gold(p.foodBudget)} شهريًا`);
  out.push(p.continueWorks ? 'مواصلة البناء المعتمد دون إبطاء' : 'إبطاء البناء إذا نزلت الخزينة عن الاحتياطي');
  if (p.keepTreaties) out.push('تجديد الاتفاقات قبل انقضائها');
  if (p.reportSuspicious) out.push('رفع كل ما يريب إلى العرش');
  return out;
}

export function applySetStanding(state: GameState, fid: number, a: Extract<Action, { t: 'setStanding' }>, dry: boolean): ExtResult {
  const seat = SEATS.find((s) => state.players[s].faction === fid);
  if (!seat) return noR('السياسات الدائمة للعرشين فقط');
  const patch = clean(a.policy ?? {});
  if (!Object.keys(patch).length) return noR('لا تغيير في السياسات الدائمة');
  const next = { ...standingOf(state, seat), ...patch };
  if (dry) return okR(`السياسات الدائمة: ${describeStanding(next).join('؛ ')}`);
  state.players[seat].standing = next;
  return okR(`اعتُمدت السياسات الدائمة: ${describeStanding(next).join('؛ ')}.`);
}

/** Run each crown's routine for the month. Called after the month's finances are settled. */
export function standingStep(state: GameState, rng: Rng) {
  for (const seat of SEATS) {
    const slot = state.players[seat];
    if (slot.ai || slot.defeated || !slot.standing) continue;
    const p = standingOf(state, seat);
    const fid = slot.faction;
    const f = state.factions[fid];
    if (!f?.alive || f.status === 'exile') continue;
    const spendable = () => Math.max(0, f.treasury - p.reserve);

    // soldiers' pay
    if (p.payArmy > 0 && f.arrears.army > 1) {
      const amount = Math.floor(Math.min(p.payArmy, f.arrears.army, spendable()));
      if (amount >= 1) {
        const r = applyAction(state, rng, fid, { t: 'payArrears', amount });
        if (r.ok) addEvent(state, 'standing.paid', [fid], [fid], { amount, left: Math.round(f.arrears.army) });
      } else addEvent(state, 'standing.held', [fid], [fid], { what: 'pay', reserve: p.reserve });
    }

    // grain in a shortage
    if (p.foodBelow > 0 && p.foodBudget > 0) {
      const months = foodMonths(state, fid);
      if (months < p.foodBelow) {
        const amount = Math.floor(Math.min(p.foodBudget, spendable()));
        if (amount >= 20) {
          const r = applyAction(state, rng, fid, { t: 'importFood', amount });
          addEvent(state, r.ok ? 'standing.food' : 'standing.failed', [fid], [fid], { amount, months: Math.round(months * 10) / 10, msg: r.msg });
        } else addEvent(state, 'standing.held', [fid], [fid], { what: 'food', reserve: p.reserve });
      }
    }

    // construction under the reserve
    if (!p.continueWorks && p.reserve > 0 && f.treasury < p.reserve) {
      let slowed = 0;
      for (const c of state.customs) {
        if (c.faction !== fid || c.status !== 'building' || c.funding <= 0.5) continue;
        c.funding = 0.5;
        c.history.push({ day: state.day, text: 'أُبطئ البناء بموجب السياسة الدائمة: الخزينة دون الاحتياطي.' });
        slowed++;
      }
      if (slowed) addEvent(state, 'standing.slowed', [fid], [fid], { count: slowed, reserve: p.reserve });
    }

    // agreements about to lapse
    if (p.keepTreaties) {
      for (const t of state.treaties) {
        if (t.a !== fid && t.b !== fid) continue;
        if (!['alliance', 'defensive', 'trade', 'nonaggression'].includes(t.type)) continue;
        if (t.until > state.day + 45 || t.until <= state.day) continue;
        const other = t.a === fid ? t.b : t.a;
        if (!state.factions[other]?.alive) continue;
        const key = `renew_${t.id}`;
        if (f.lastAction[key]) continue;
        f.lastAction[key] = state.day;
        proposeOrResolve(state, rng, { id: state.nextId++, type: t.type as any, from: fid, to: other, day: state.day, expires: state.day + 45, status: 'pending' } as any);
        addEvent(state, 'standing.renew', [fid, other], [fid], { type: t.type, with: other });
      }
    }
  }
}

function foodMonths(state: GameState, fid: number): number {
  let pop = 0;
  let food = state.factions[fid].granary;
  for (const p of state.provinces) {
    if (p.owner !== fid) continue;
    food += p.food;
    pop += p.pop.farmers + p.pop.artisans + p.pop.merchants + p.pop.nobles + p.pop.clergy + p.pop.scholars + p.pop.officials;
  }
  return food / Math.max(1, pop);
}

const TREATY_AR: Record<string, string> = { alliance: 'الحلف', defensive: 'الحلف الدفاعي', trade: 'الاتفاق التجاري', nonaggression: 'معاهدة عدم الاعتداء' };

export function narrateStanding(state: GameState, e: GameEvent, _viewer: number): ExtNarration | null {
  const d = e.data;
  switch (e.type) {
    case 'standing.paid':
      return { text: `بموجب السياسة الدائمة دُفع ${gold(d.amount)} من متأخرات الجند${d.left > 1 ? `، وبقي ${gold(d.left)}` : ''}.`, tone: 'good' };
    case 'standing.food':
      return { text: `بموجب السياسة الدائمة استُوردت حبوب بـ${gold(d.amount)} لأن الغذاء نزل إلى ${num(d.months)} أشهر.`, tone: 'good' };
    case 'standing.failed':
      return { text: `تعذّر تنفيذ السياسة الدائمة لاستيراد الحبوب: ${d.msg}`, tone: 'bad' };
    case 'standing.held':
      return { text: d.what === 'pay' ? `لم تُدفع متأخرات الجند تلقائيًا: الخزينة عند حد الاحتياطي (${gold(d.reserve)}).` : `لم تُستورد الحبوب تلقائيًا: الخزينة عند حد الاحتياطي (${gold(d.reserve)}).`, tone: 'bad' };
    case 'standing.slowed':
      return { text: `أُبطئ العمل في ${num(d.count)} من المشاريع لأن الخزينة نزلت عن الاحتياطي (${gold(d.reserve)}).`, tone: 'neutral' };
    case 'standing.renew':
      return { text: `عرض الديوان تجديد ${TREATY_AR[d.type] ?? 'الاتفاق'} مع ${state.factions[d.with]?.name ?? 'جارنا'} قبل انقضائه.`, tone: 'neutral' };
  }
  return null;
}
