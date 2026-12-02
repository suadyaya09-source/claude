// Personal royal ambitions. A ruler states an ambition in their own words; the
// court translates it into a measurable aim the simulation can track (literacy,
// trade income, ships, years of peace…) with three progressive milestones set
// from where the realm stands today. There are no tasks, rewards or points:
// a milestone is reached only when the realm really changes.

import type { Action, Ambition, AmbitionKind, GameEvent, GameState, Seat } from './types';
import { AMBITION_KINDS, SEATS } from './types';
import type { Rng } from './rng';
import { addEvent, armySize, clamp, dateStr, debtOf, hasTreaty, num, popTotal } from './util';
import { noR, okR, type ExtNarration, type ExtResult } from './ext';

type AmbitionAction = Extract<Action, { t: 'ambitionSet' | 'ambitionDrop' }>;

export const AMBITION_AR: Record<AmbitionKind, { ar: string; desc: string }> = {
  learning: { ar: 'العلم والتعليم', desc: 'تُقاس بنسبة القراءة في الأقاليم وبالمؤسسات التعليمية القائمة' },
  trade: { ar: 'التجارة والأسواق', desc: 'تُقاس بدخل المكوس الشهري' },
  poverty: { ar: 'القضاء على الفقر', desc: 'تُقاس بنسبة الفقر بين الرعية' },
  navy: { ar: 'قوة بحرية', desc: 'تُقاس بعدد سفن الأسطول' },
  capital: { ar: 'عاصمة زاهرة', desc: 'تُقاس بازدهار العاصمة ومنشآتها ومؤسساتها' },
  federation: { ar: 'اتحاد العرشين', desc: 'تُقاس بدرجة العهد مع التاج الآخر: تجارة، ثم حلف، ثم حلف التاجين، ثم الاتحاد' },
  diplomacy: { ar: 'مكانة بين الأمم', desc: 'تُقاس بالهيبة وبعدد الممالك الصديقة' },
  army: { ar: 'جيش قوي', desc: 'تُقاس بعدد الجند وتدريبهم' },
  peace: { ar: 'سلام دائم', desc: 'تُقاس بالأشهر المتصلة دون حرب' },
  wealth: { ar: 'خزينة عامرة', desc: 'تُقاس بما في الخزينة بعد طرح الديون' },
  expansion: { ar: 'توسيع المملكة', desc: 'تُقاس بعدد الأقاليم' },
  faith: { ar: 'رعاية الدين', desc: 'تُقاس برضا المؤسسة الدينية وبالمؤسسات الدينية القائمة' },
  restore: { ar: 'استعادة العرش', desc: 'تُقاس بعودة الحكم وبشرعية العرش' },
  empire: { ar: 'إمبراطورية مشتركة', desc: 'تُقاس بمجموع أقاليم التاجين' },
};

// ------------------------------------------------------------------ words → ambition

const norm = (s: string) =>
  s
    .replace(/[ً-ْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي');

// order matters: the more specific aims first
const RULES: [AmbitionKind, RegExp][] = [
  ['empire', /(امبراطوري|امبراطوريه|امبراطور)/],
  ['restore', /(استعاد|نستعيد|استرجاع|استرد|اعيد السلال|نعيد السلال|احيا السلال|العوده للعرش|عرش ابا)/],
  ['federation', /(اتحاد|نتحد|يتحد|فدرال|فيدرال|توحيد العرش|توحيد المملكت|وحده العرش|حلف التاجين)/],
  ['poverty', /(فقر|الفقرا|فقير|المحتاج|الجوع|العوز)/],
  ['navy', /(بحري|اسطول|سفن|سفينه|مراكب|الموانئ|سيد البحار|البحار)/],
  ['learning', /(جامع|علم|تعليم|مدارس|مدرسه|العلما|معرف|كتب|مكتب|اكاديمي|تعلم)/],
  ['capital', /(عاصم|مدينه جميل|اجمل مدين)/],
  ['trade', /(تجار|اسواق|سوق|تجاري|قوافل|ثروه تجاري)/],
  ['faith', /(دين|ايمان|مساجد|مسجد|الشريع|التقوي|العباد)/],
  ['peace', /(سلام|السلم|بلا حروب|بدون حروب|بلا حرب|ننهي الحروب)/],
  ['diplomacy', /(دبلوماس|احترام|هيبه دولي|مكانه|سمعه|يحترمنا|نفوذ دولي|بين الامم)/],
  ['army', /(جيش|عسكري|قوه عسكري|جنود|الجند|فرسان)/],
  ['expansion', /(توسع|توسيع|فتح|نفتح|ضم|نضم|اراضي جديد|اقاليم جديد)/],
  ['wealth', /(ثروه|غني|غنا|خزينه|اموال|ذهب|ثري)/],
];

/** The closest measurable ambition for a ruler's own words (null when none fits). */
export function ambitionFromText(text: string): AmbitionKind | null {
  const t = norm(String(text ?? ''));
  for (const [k, re] of RULES) if (re.test(t)) return k;
  return null;
}

// ------------------------------------------------------------------ metrics from the real state

interface Metric {
  label: (target: number) => string;
  value: (state: GameState, fids: number[]) => number;
  dir: 'up' | 'down';
  unit: string;
}

const own = (state: GameState, fid: number) => state.provinces.filter((p) => p.owner === fid);
const activeCustoms = (state: GameState, fids: number[], cats: string[]) =>
  state.customs.filter((c) => (fids.includes(c.faction) || fids.includes(c.partnerFaction)) && c.status === 'active' && cats.includes(c.spec.category)).length;

function literacy(state: GameState, fids: number[]) {
  let w = 0;
  let s = 0;
  for (const fid of fids)
    for (const p of own(state, fid)) {
      const n = popTotal(p);
      w += n;
      s += p.literacy * n;
    }
  return w ? (s / w) * 100 : 0;
}
function tradeIncome(state: GameState, fids: number[]) {
  let t = 0;
  for (const fid of fids) {
    const f = state.factions[fid];
    const L = Object.keys(f.ledgerPrev.income).length ? f.ledgerPrev : f.ledger;
    t += L.income.tradeTax ?? 0;
  }
  return t;
}
function capitalScore(state: GameState, fids: number[]) {
  let t = 0;
  for (const fid of fids) {
    const f = state.factions[fid];
    const p = state.provinces[f.capital];
    if (!p || p.owner !== fid) continue;
    const levels = Object.values(p.buildings).reduce((a, b) => a + b, 0);
    const inst = state.customs.filter((c) => (c.faction === fid || c.partnerFaction === fid) && c.status === 'active' && c.spec.location === p.id).length;
    t += p.prosperity * 100 + levels * 5 + inst * 10;
  }
  return t / fids.length;
}
function federationStage(state: GameState, fids: number[]): number {
  const [a, b] = [state.players.saud.faction, state.players.lina.faction];
  void fids;
  if (hasTreaty(state, a, b, 'union')) return 4;
  if (hasTreaty(state, a, b, 'federation')) return 3;
  if (hasTreaty(state, a, b, 'alliance') || hasTreaty(state, a, b, 'defensive')) return 2;
  if (hasTreaty(state, a, b, 'trade')) return 1;
  return 0;
}
function friends(state: GameState, fids: number[]) {
  let n = 0;
  for (const o of state.factions) {
    if (!o.alive || fids.includes(o.id)) continue;
    if (fids.some((fid) => o.relations[fid]?.opinion > 50)) n++;
  }
  return n;
}
function armyTraining(state: GameState, fids: number[]) {
  let men = 0;
  let tr = 0;
  for (const a of state.armies) {
    if (!fids.includes(a.faction)) continue;
    const n = armySize(a);
    men += n;
    tr += a.training * n;
  }
  return men ? (tr / men) * 100 : 0;
}
function peaceMonths(state: GameState, fids: number[]) {
  let m = Infinity;
  for (const fid of fids) {
    const since = state.factions[fid].lastAction['peace_since'] ?? state.day;
    m = Math.min(m, Math.floor((state.day - since) / 30));
  }
  return Number.isFinite(m) ? m : 0;
}

export const METRICS: Record<string, Metric> = {
  literacy: { dir: 'up', unit: '٪', value: literacy, label: (t) => `أن تبلغ القراءة ${num(t)}٪ في الأقاليم` },
  eduCustoms: { dir: 'up', unit: '', value: (s, f) => activeCustoms(s, f, ['education', 'culture']), label: (t) => `${num(t)} ${t === 1 ? 'مؤسسة تعليمية قائمة' : 'مؤسسات تعليمية قائمة'}` },
  tradeIncome: { dir: 'up', unit: 'د', value: tradeIncome, label: (t) => `دخل مكوس شهري يبلغ ${num(t)} دينار` },
  poverty: { dir: 'down', unit: '٪', value: (s, fids) => (fids.reduce((a, id) => a + s.factions[id].poverty, 0) / fids.length) * 100, label: (t) => `أن ينزل الفقر إلى ${num(t)}٪` },
  ships: { dir: 'up', unit: '', value: (s, fids) => fids.reduce((a, id) => a + (s.factions[id].fleet?.ships ?? 0), 0), label: (t) => `أسطول من ${num(t)} سفينة` },
  capital: { dir: 'up', unit: '', value: capitalScore, label: (t) => `أن تبلغ العاصمة ${num(t)} درجة في العمران والازدهار` },
  federation: {
    dir: 'up', unit: '', value: federationStage,
    label: (t) => (t >= 4 ? 'الاتحاد الملكي بين العرشين' : t >= 3 ? 'حلف التاجين' : t >= 2 ? 'حلف بين العرشين' : 'اتفاق تجاري بين العرشين'),
  },
  prestige: { dir: 'up', unit: '', value: (s, fids) => fids.reduce((a, id) => a + s.factions[id].prestige, 0) / fids.length, label: (t) => `هيبة تبلغ ${num(t)}` },
  friends: { dir: 'up', unit: '', value: friends, label: (t) => `${num(t)} ${t === 1 ? 'مملكة صديقة' : 'ممالك صديقة'} (رأيها فينا فوق ٥٠)` },
  armySize: { dir: 'up', unit: '', value: (s, fids) => s.armies.filter((a) => fids.includes(a.faction)).reduce((x, a) => x + armySize(a), 0), label: (t) => `جيش من ${num(t)} جندي` },
  training: { dir: 'up', unit: '٪', value: armyTraining, label: (t) => `تدريب الجيوش ${num(t)}٪` },
  peace: { dir: 'up', unit: 'شهر', value: peaceMonths, label: (t) => (t >= 12 && t % 12 === 0 ? `${num(t / 12)} ${t === 12 ? 'سنة' : 'سنوات'} متصلة دون حرب` : `${num(t)} شهرًا متصلة دون حرب`) },
  wealth: { dir: 'up', unit: 'د', value: (s, fids) => fids.reduce((a, id) => a + s.factions[id].treasury - debtOf(s.factions[id]), 0), label: (t) => `${num(t)} دينار في الخزينة بعد الديون` },
  provinces: { dir: 'up', unit: '', value: (s, fids) => s.provinces.filter((p) => fids.includes(p.owner)).length, label: (t) => `${num(t)} إقليمًا` },
  clergy: { dir: 'up', unit: '', value: (s, fids) => fids.reduce((a, id) => a + s.factions[id].groups.clergy.loyalty, 0) / fids.length, label: (t) => `رضا المؤسسة الدينية ${num(t)}` },
  faithCustoms: { dir: 'up', unit: '', value: (s, f) => activeCustoms(s, f, ['religion']), label: (t) => `${num(t)} ${t === 1 ? 'مؤسسة دينية قائمة' : 'مؤسسات دينية قائمة'}` },
  ruling: { dir: 'up', unit: '', value: (s, fids) => (fids.every((id) => s.factions[id].status === 'ruling' || s.factions[id].status === 'regency') ? 1 : 0), label: () => 'عودة العرش إلى الحكم' },
  legitimacy: { dir: 'up', unit: '', value: (s, fids) => fids.reduce((a, id) => a + s.factions[id].legitimacy, 0) / fids.length, label: (t) => `شرعية تبلغ ${num(t)}` },
};

/** Three progressive milestones, set from where the realm stands now. */
function planMilestones(state: GameState, kind: AmbitionKind, fids: number[]): { metric: string; target: number }[] {
  const v = (m: string) => METRICS[m].value(state, fids);
  const up = (m: string, steps: number[], cap = Infinity) => steps.map((x) => ({ metric: m, target: Math.round(Math.min(cap, x)) }));
  switch (kind) {
    case 'learning': {
      const lit = v('literacy');
      const edu = v('eduCustoms');
      return [{ metric: 'eduCustoms', target: edu + 1 }, { metric: 'literacy', target: Math.round(Math.min(95, lit + 5)) }, { metric: 'literacy', target: Math.round(Math.min(98, lit + 10)) }];
    }
    case 'trade': {
      const t = v('tradeIncome');
      return up('tradeIncome', [Math.max(t * 1.25, t + 40), Math.max(t * 1.6, t + 100), Math.max(t * 2, t + 200)]);
    }
    case 'poverty': {
      const p = v('poverty');
      return [p - 4, p - 8, p - 14].map((x) => ({ metric: 'poverty', target: Math.round(Math.max(3, x)) }));
    }
    case 'navy': {
      const s = v('ships');
      return up('ships', [s + 10, s + 25, s + 50]);
    }
    case 'capital': {
      const c = v('capital');
      return up('capital', [c + 15, c + 35, c + 60]);
    }
    case 'federation': {
      const st = v('federation');
      const steps = [Math.min(4, Math.max(st + 1, 2)), Math.min(4, Math.max(st + 1, 3)), 4];
      return [...new Set(steps)].map((target) => ({ metric: 'federation', target }));
    }
    case 'diplomacy': {
      return [{ metric: 'friends', target: v('friends') + 1 }, { metric: 'prestige', target: Math.round(Math.min(95, v('prestige') + 12)) }, { metric: 'friends', target: v('friends') + 3 }];
    }
    case 'army': {
      const n = v('armySize');
      return [{ metric: 'armySize', target: Math.round(n * 1.2 + 500) }, { metric: 'training', target: Math.round(Math.min(95, Math.max(v('training') + 15, 60))) }, { metric: 'armySize', target: Math.round(n * 1.5 + 1000) }];
    }
    case 'peace':
      return up('peace', [12, 36, 120]);
    case 'wealth': {
      const w = v('wealth');
      const unit = Math.max(1500, Math.abs(w) * 0.5);
      return up('wealth', [w + unit, w + unit * 2, w + unit * 4]);
    }
    case 'expansion':
    case 'empire': {
      const n = v('provinces');
      return kind === 'empire' ? up('provinces', [n + 3, n + 6, n + 10]) : up('provinces', [n + 1, n + 3, n + 5]);
    }
    case 'faith':
      return [{ metric: 'faithCustoms', target: v('faithCustoms') + 1 }, { metric: 'clergy', target: Math.round(Math.min(90, v('clergy') + 10)) }, { metric: 'clergy', target: Math.round(Math.min(97, Math.max(v('clergy') + 18, 85))) }];
    case 'restore':
      return [{ metric: 'ruling', target: 1 }, { metric: 'legitimacy', target: Math.max(50, Math.round(v('legitimacy') + 5)) }, { metric: 'legitimacy', target: Math.max(75, Math.round(v('legitimacy') + 15)) }];
  }
}

const done = (m: Metric, value: number, target: number) => (m.dir === 'up' ? value >= target : value <= target);

function fidsOf(state: GameState, a: Ambition): number[] {
  if (a.shared || a.kind === 'empire') return SEATS.map((s) => state.players[s].faction).filter((id) => state.factions[id]?.alive);
  return [state.players[a.seat].faction];
}

const clean = (t: string) => String(t ?? '').replace(/[<>{}\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 200);
const live = (a: Ambition) => a.achieved === undefined && a.dropped === undefined;
const activeOf = (state: GameState, seat: Seat) => state.ambitions.filter((a) => a.seat === seat && live(a));
const seatOf = (state: GameState, fid: number): Seat | undefined => SEATS.find((s) => state.players[s].faction === fid);
const other = (s: Seat): Seat => (s === 'saud' ? 'lina' : 'saud');

export function applyAmbitionAction(state: GameState, _rng: Rng, fid: number, a: AmbitionAction, dry: boolean): ExtResult {
  state.ambitions ??= [];
  const seat = seatOf(state, fid);
  if (!seat) return noR('الطموحات للعرشين فقط');
  if (a.t === 'ambitionDrop') {
    const amb = state.ambitions.find((x) => x.id === a.id && (x.seat === seat || (x.shared && x.seat === other(seat))) && live(x));
    if (!amb) return noR('لا طموح قائم بهذا الرقم');
    if (amb.seat !== seat) return noR('هذا الطموح المشترك أعلنه التاج الآخر؛ له وحده أن يتخلى عنه');
    if (dry) return okR(`التخلي عن طموح «${amb.text}»`);
    amb.dropped = state.day;
    return okR(`تخلّى العرش عن طموح «${amb.text}».`);
  }
  const kind = a.kind;
  if (!(AMBITION_KINDS as readonly string[]).includes(kind)) return noR('نوع طموح غير معروف');
  const text = clean(a.text) || AMBITION_AR[kind].ar;
  if (activeOf(state, seat).length >= 3) return noR('للعرش ثلاثة طموحات قائمة؛ أنجز أحدها أو تخلَّ عنه أولًا');
  const partner = state.players[other(seat)];
  const shared = !!a.shared || kind === 'empire';
  if (shared && (partner.defeated || !state.factions[partner.faction]?.alive)) return noR('الطموح المشترك يحتاج تاجًا آخر قائمًا');
  if (kind === 'restore' && state.factions[fid].status === 'ruling' && state.factions[fid].legitimacy >= 75) return noR('العرش قائم وشرعيته راسخة: لا شيء يُستعاد الآن');
  if (state.ambitions.some((x) => x.seat === seat && x.kind === kind && live(x))) return noR(`للعرش طموح قائم في «${AMBITION_AR[kind].ar}»`);
  if (kind === 'federation' && federationStage(state, []) >= 4) return noR('العرشان في اتحاد ملكي بالفعل');
  const probe: Ambition = { id: 0, seat, shared, text, kind, milestones: [], created: state.day };
  const fids = fidsOf(state, probe);
  const plan = planMilestones(state, kind, fids);
  if (dry) return okR(`طموح «${text}» (${AMBITION_AR[kind].ar}): ${plan.map((m) => METRICS[m.metric].label(m.target)).join('، ثم ')}`);
  const amb: Ambition = {
    ...probe,
    id: state.nextId++,
    milestones: plan.map((m) => ({ label: METRICS[m.metric].label(m.target), metric: m.metric, target: m.target, start: Math.round(METRICS[m.metric].value(state, fids) * 10) / 10 })),
  };
  state.ambitions.push(amb);
  return okR(`أعلن العرش طموحه: «${text}». ${amb.milestones.length} مراحل تقيسها أحوال المملكة.`);
}

/** Monthly: measure every live ambition against the real state; reached milestones are recorded once. */
export function ambitionStep(state: GameState): void {
  state.ambitions ??= [];
  // continuous peace, needed by ambitions and by the legacy
  for (const f of state.factions) {
    if (!f.alive) continue;
    const atWar = state.wars.some((w) => !w.ended && (w.attackers.includes(f.id) || w.defenders.includes(f.id)));
    if (atWar || f.lastAction['peace_since'] === undefined) f.lastAction['peace_since'] = state.day;
  }
  for (const a of state.ambitions) {
    if (!live(a)) continue;
    const fids = fidsOf(state, a);
    const owner = state.players[a.seat];
    if (owner.defeated || !state.factions[owner.faction]?.alive) {
      a.dropped = state.day;
      continue;
    }
    if (a.shared && fids.length < 2) {
      a.dropped = state.day;
      continue;
    }
    const vis = [...new Set(fids.concat(state.players[a.seat].faction))];
    for (const m of a.milestones) {
      if (m.done !== undefined) continue;
      const metric = METRICS[m.metric];
      if (!metric) continue;
      const value = metric.value(state, fids);
      if (!done(metric, value, m.target)) break; // milestones are progressive: one at a time
      m.done = state.day;
      const last = a.milestones.every((x) => x.done !== undefined);
      if (!last) addEvent(state, 'ambition.milestone', vis, vis, { ambition: a.id, seat: a.seat, text: a.text, label: m.label, shared: a.shared, value: Math.round(value) });
      else {
        a.achieved = state.day;
        addEvent(state, 'ambition.achieved', vis, vis, { ambition: a.id, seat: a.seat, text: a.text, label: m.label, shared: a.shared, kind: a.kind }, { important: true, cinematic: 'ambition' });
      }
    }
  }
}

export interface AmbitionView {
  id: number;
  seat: Seat;
  mine: boolean;
  shared: boolean;
  text: string;
  kind: AmbitionKind;
  kindAr: string;
  desc: string;
  created: string;
  achieved: string | null;
  dropped: boolean;
  milestones: { label: string; target: number; start: number; value: number; progress: number; done: string | null }[];
  progress: number; // 0..100 over the whole ambition
}

export function ambitionsView(state: GameState, seat: Seat): AmbitionView[] {
  return (state.ambitions ?? [])
    .filter((a) => a.seat === seat || a.shared)
    .filter((a) => a.dropped === undefined || state.day - a.dropped < 360)
    .map((a) => {
      const fids = fidsOf(state, a);
      const ms = a.milestones.map((m) => {
        const metric = METRICS[m.metric];
        const value = fids.length ? metric.value(state, fids) : m.start;
        const span = m.target - m.start;
        const raw = m.done !== undefined ? 1 : span === 0 ? (done(metric, value, m.target) ? 1 : 0) : (value - m.start) / span;
        return { label: m.label, target: m.target, start: m.start, value: Math.round(value * 10) / 10, progress: Math.round(clamp(raw, 0, 1) * 100), done: m.done !== undefined ? dateStr(state, m.done) : null };
      });
      const progress = ms.length ? Math.round(ms.reduce((s, m) => s + m.progress, 0) / ms.length) : 0;
      return {
        id: a.id, seat: a.seat, mine: a.seat === seat, shared: a.shared, text: a.text, kind: a.kind, kindAr: AMBITION_AR[a.kind].ar, desc: AMBITION_AR[a.kind].desc,
        created: dateStr(state, a.created), achieved: a.achieved !== undefined ? dateStr(state, a.achieved) : null, dropped: a.dropped !== undefined, milestones: ms, progress,
      };
    })
    .sort((x, y) => Number(!!x.achieved) - Number(!!y.achieved) || Number(x.dropped) - Number(y.dropped) || y.progress - x.progress);
}

const crownName = (state: GameState, seat: Seat) => (seat === 'saud' ? 'الملك سعود' : 'الملكة لينا');

export function narrateAmbition(state: GameState, e: GameEvent, _viewer: number): ExtNarration | null {
  const d = e.data;
  if (e.type === 'ambition.milestone') {
    const who = d.shared ? 'التاجين' : crownName(state, d.seat);
    return { text: `خطوة نحو طموح ${who} «${d.text}»: تحقق ${d.label}.`, tone: 'good' };
  }
  if (e.type === 'ambition.achieved') {
    const fem = d.seat === 'lina';
    const lead = d.shared ? 'تحقق الطموح المشترك للتاجين' : fem ? 'حقّقت الملكة لينا طموحها' : 'حقّق الملك سعود طموحه';
    return {
      text: `${lead}: «${d.text}»، بعد أن تحقق ${d.label}.`,
      tone: 'good',
      headline: d.shared ? `طموح التاجين يتحقق: ${d.text}` : `${crownName(state, d.seat)} ${fem ? 'تحقق' : 'يحقق'} طموحًا: ${d.text}`,
    };
  }
  return null;
}
