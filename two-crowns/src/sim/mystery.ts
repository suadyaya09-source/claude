// Historical mysteries (3.0). A mystery opens only from something really true
// in the simulation — an embezzling official, an undiscovered conspiracy, a
// foreign agent at court — and its truth is fixed the moment it opens: the
// culprit, the suspects and their real motives, and every clue that can be
// found (true clues, and misleading ones that point at innocents). The crown
// investigates by method (audit, witnesses, spies, interrogation); each method
// can only reveal the clues that belong to it. An accusation is final: the
// right one recovers what was stolen and exposes the scheme; the wrong one
// imprisons an innocent, angers their kin, and leaves the culprit free. The
// answer is never changed to make a better story.

import type { Action, Character, GameEvent, GameState, Mystery, MysteryMethod } from './types';
import { SEATS } from './types';
import { Rng } from './rng';
import { credit, pay } from './ledger';
import { PORTFOLIO_AR } from './constants';
import { addEvent, addMemory, charById, clamp, dateStr, gold, nextId } from './util';
import { addBio } from './custom';
import { noR, okR, type ExtNarration, type ExtResult } from './ext';

type MysteryAction = Extract<Action, { t: 'mysteryInvestigate' | 'mysteryAccuse' | 'mysteryClose' }>;
/** a clue, with the suspect an interrogation clue belongs to */
type Clue = Mystery['evidence'][number] & { about?: number };
/** internal bookkeeping kept alongside the public shape */
type Case = Mystery & { evidence: Clue[]; recovered?: number; lastProgress?: number; fled?: number; cause?: string };

export const METHOD_AR: Record<MysteryMethod, string> = { audit: 'تدقيق الدفاتر', witness: 'سماع الشهود', spy: 'عيون صاحب الخبر', interrogate: 'استجواب مشتبه' };
const METHOD_COST: Record<MysteryMethod, number> = { audit: 60, witness: 40, spy: 90, interrogate: 30 };
export const KIND_AR: Record<Mystery['kind'], string> = { missingFunds: 'أموال مفقودة', conspiracy: 'مؤامرة', leak: 'تسرّب أسرار', disappearance: 'اختفاء' };
const COOLDOWN = 240; // days after a case closes before another opens for the same crown
const COLD_AFTER = 360; // days without progress

const g = (c: Character | undefined, m: string, f: string) => (c?.gender === 'f' ? f : m);
const casesOf = (state: GameState) => state.mysteries as Case[];

export function methodCost(state: GameState, fid: number, method: MysteryMethod): number {
  return Math.round(METHOD_COST[method] * (state.factions[fid]?.priceLevel ?? 1));
}

// ------------------------------------------------------------------ who could have done it

function pool(state: GameState, fid: number): Character[] {
  const f = state.factions[fid];
  return state.characters.filter(
    (c) => c.alive && c.faction === fid && c.imprisonedBy < 0 && !c.exiled && c.id !== f.ruler && c.role !== 'ruler' && c.role !== 'consort' && c.role !== 'heir'
      && (!!c.office || ['minister', 'commander', 'noble', 'merchant', 'courtier'].includes(c.role)),
  );
}

function directs(state: GameState, fid: number, c: Character) {
  return state.customs.find((x) => x.spec.director === c.id && (x.faction === fid || x.partnerFaction === fid) && ['building', 'active', 'suspended'].includes(x.status));
}

/** A motive read from the real person, written the same way for the guilty and the innocent. */
function motiveOf(state: GameState, fid: number, c: Character, kind: Mystery['kind']): string {
  const custom = directs(state, fid, c);
  if (kind === 'missingFunds') {
    if (c.pers.greed > 0.6) return 'يُعرف بحب المال والترف';
    if (c.secret === 'debtor') return `تتحدث الألسن عن ديون ${g(c, 'تثقله', 'تثقلها')}`;
    if (c.office === 'finance') return 'بيده مفاتيح بيت المال';
    if (custom) return `${g(c, 'يدير', 'تدير')} «${custom.spec.name}» وأموالها`;
    if (c.role === 'merchant') return 'له صفقات مع الديوان';
    return 'له وصول إلى دفاتر الديوان';
  }
  if (kind === 'conspiracy') {
    if (c.opinionOfRuler < -10) return `${g(c, 'يحمل', 'تحمل')} ضغينة على العرش`;
    if (c.pers.ambition > 0.7) return `${g(c, 'طموحه', 'طموحها')} يتجاوز ${g(c, 'منصبه', 'منصبها')}`;
    if (c.loyalty < 40) return `${g(c, 'ولاؤه', 'ولاؤها')} موضع شك`;
    if (c.role === 'commander') return `${g(c, 'يقود', 'تقود')} رجالًا مسلحين`;
    return `${g(c, 'له', 'لها')} أتباع في البلاط`;
  }
  if (c.office === 'foreign') return 'يطّلع على مراسلات الخارجية';
  if (c.stats.dip >= 12) return `كثير المراسلة مع السفراء والتجار الأجانب`;
  if (c.pers.greed > 0.6) return 'يُعرف بحب المال والهدايا';
  if (c.office) return 'يحضر مجالس المشورة';
  return 'يتردد على دور الضيافة الأجنبية';
}

function plausibility(c: Character, kind: Mystery['kind']): number {
  if (kind === 'missingFunds') return 0.4 + c.pers.greed + (c.secret === 'debtor' ? 0.6 : 0) + (c.office ? 0.4 : 0);
  if (kind === 'conspiracy') return 0.4 + c.pers.ambition + (c.opinionOfRuler < -10 ? 0.6 : 0) + (c.loyalty < 40 ? 0.4 : 0);
  return 0.4 + c.stats.dip / 20 + c.pers.greed * 0.5 + (c.office ? 0.4 : 0);
}

// ------------------------------------------------------------------ opening a case

function candidates(state: GameState, fid: number): { kind: Mystery['kind']; culprit: Character; plot?: number; backer?: number; amount?: number }[] {
  const out: { kind: Mystery['kind']; culprit: Character; plot?: number; backer?: number; amount?: number }[] = [];
  const free = pool(state, fid);
  const busy = new Set(casesOf(state).filter((m) => m.status === 'open').map((m) => m.truth.culprit));
  for (const c of free) {
    if (busy.has(c.id)) continue;
    if (c.secret === 'embezzler' && (c.office || directs(state, fid, c)) && c.wealth >= 120 && !c.exposedTo.includes(fid)) {
      out.push({ kind: 'missingFunds', culprit: c, amount: Math.round(clamp(c.wealth * 0.55, 80, 6000)) });
    }
    if (c.secret === 'foreignAgent' && c.secretTarget >= 0 && state.factions[c.secretTarget]?.alive && !c.exposedTo.includes(fid)) {
      out.push({ kind: 'leak', culprit: c, backer: c.secretTarget });
    }
  }
  for (const p of state.plots) {
    if (p.faction !== fid || p.discovered.includes(fid)) continue;
    const leader = charById(state, p.leader);
    if (!leader || !free.includes(leader) || busy.has(leader.id)) continue;
    out.push({ kind: 'conspiracy', culprit: leader, plot: p.id, backer: p.backer });
  }
  return out;
}

function openCase(state: GameState, rng: Rng, fid: number, pick: ReturnType<typeof candidates>[number]): Case | null {
  const { kind, culprit } = pick;
  const others = pool(state, fid).filter((c) => c.id !== culprit.id);
  if (others.length < 2) return null; // a mystery needs more than one plausible name
  const k = others.length >= 4 && rng.chance(0.5) ? 3 : 2;
  const innocents: Character[] = [];
  const rest = [...others];
  for (let i = 0; i < k && rest.length; i++) {
    const c = rng.weighted(rest, (x) => plausibility(x, kind))!;
    innocents.push(c);
    rest.splice(rest.indexOf(c), 1);
  }
  const suspects = rng.shuffle([culprit, ...innocents]).map((c) => ({ char: c.id, motive: motiveOf(state, fid, c, kind) }));
  const [A, B] = innocents;
  const ev: Clue[] = [];
  let n = 0;
  const add = (method: MysteryMethod, text: string, points: number, reliable: boolean, about?: number) => ev.push({ id: ++n, method, text, points, reliable, ...(about !== undefined ? { about } : {}) });
  const backer = pick.backer !== undefined && pick.backer >= 0 ? state.factions[pick.backer] : undefined;
  const plot = pick.plot !== undefined ? state.plots.find((p) => p.id === pick.plot) : undefined;
  const C = culprit.name;
  if (kind === 'missingFunds') {
    const where = culprit.office ? `ديوان ${PORTFOLIO_AR[culprit.office] ?? ''}`.trim() : `«${directs(state, fid, culprit)?.spec.name ?? 'المشروع'}»`;
    add('audit', `وجد المدققون فرقًا بين ما جُبي وما ورد إلى بيت المال قدره نحو ${gold(pick.amount!)}، وأغلبه في حسابات ${where} التي يتولاها ${C}.`, culprit.id, true);
    add('audit', `في دفاتر ${A.name} أرقام لا تتطابق مع ما ${g(A, 'صرّح', 'صرّحت')} به للديوان.`, A.id, false);
    if (rng.chance(0.5)) add('witness', `كاتب في الديوان يشهد أن ${C} كان يأمر بنقل صناديق مختومة بعد العشاء.`, culprit.id, true);
    else add('witness', `خادم يزعم أن ${B.name} ${g(B, 'اشترى', 'اشترت')} ضيعة بثمن لا يطيقه ${g(B, 'راتبه', 'راتبها')}.`, B.id, false);
    add('spy', `رأت عيون صاحب الخبر ذهبًا يُحمل من دار ${C} إلى صرّاف في السوق ليلًا.`, culprit.id, true);
  } else if (kind === 'conspiracy') {
    add('spy', `اعترض صاحب الخبر رسائل مشفّرة تحمل ختمًا يُنسب إلى ${C}.`, culprit.id, true);
    add('witness', `حارس يشهد أن ${C} ${g(culprit, 'يستقبل', 'تستقبل')} رجالًا من البلاط ليلًا${plot && plot.members.length ? ` (رأى منهم ${plot.members.length + 1})` : ''}.`, culprit.id, true);
    add('witness', `جارية تزعم أن ${B.name} ${g(B, 'يتآمر', 'تتآمر')} على العرش، ولا تقدم دليلًا.`, B.id, false);
    if (backer) add('audit', `أموال من ${backer.name} تصل عبر تاجر وسيط إلى أعوان ${C}.`, culprit.id, true);
    else add('audit', `مصروفات كبيرة في دار ${A.name} لا يُعرف وجهها.`, A.id, false);
  } else {
    add('spy', `رأت عيون الخبر رسولًا${backer ? ` من ${backer.name}` : ''} يخرج من دار ${C} قبيل الفجر.`, culprit.id, true);
    add('witness', `كاتب في الديوان يقول إن ${C} كان يسأل عن مراسلات لا شأن ${g(culprit, 'له', 'لها')} بها.`, culprit.id, true);
    add('audit', `هدايا ثمينة وصلت إلى ${A.name} من تجار أجانب.`, A.id, false);
    add('witness', `يقال إن ${B.name} ${g(B, 'التقى', 'التقت')} سفيرًا أجنبيًا في السوق.`, B.id, false);
  }
  // interrogation: one fixed answer per suspect, decided by who they really are
  for (const s of suspects) {
    const c = charById(state, s.char)!;
    if (c.id === culprit.id) {
      const cool = c.stats.itg >= 12 && c.pers.honesty < 0.5;
      if (cool) add('interrogate', `${g(c, 'أجاب', 'أجابت')} ${c.name} بهدوء وثبات، ولم يظهر في ${g(c, 'أقواله', 'أقوالها')} ما يريب.`, -1, false, c.id);
      else add('interrogate', `${g(c, 'اضطرب', 'اضطربت')} ${c.name} وتناقضت ${g(c, 'أقواله', 'أقوالها')}${kind === 'missingFunds' ? ' في مصدر ثروته' : ''}.`, c.id, true, c.id);
    } else if (c.pers.courage < 0.3) {
      add('interrogate', `${g(c, 'ارتبك', 'ارتبكت')} ${c.name} ${g(c, 'وتلعثم', 'وتلعثمت')}، وإن لم ${g(c, 'يقل', 'تقل')} ما يدينه.`, c.id, false, c.id);
    } else {
      add('interrogate', `${g(c, 'أجاب', 'أجابت')} ${c.name} بثبات، و${g(c, 'أقواله', 'أقوالها')} تتسق مع ما بين أيدينا.`, -1, true, c.id);
    }
  }
  const titles: Record<Mystery['kind'], string> = {
    missingFunds: 'أموال مفقودة من الخزائن',
    conspiracy: 'همسات عن مؤامرة في البلاط',
    leak: 'أسرار البلاط تصل إلى الخارج',
    disappearance: 'اختفاء غامض',
  };
  const m: Case = {
    id: nextId(state), faction: fid, kind, title: titles[kind], opened: state.day, status: 'open',
    truth: { culprit: culprit.id, ...(pick.amount !== undefined ? { amount: pick.amount } : {}), ...(pick.plot !== undefined ? { plot: pick.plot } : {}), ...(pick.backer !== undefined ? { backer: pick.backer } : {}) },
    suspects, evidence: ev, investigations: 0, pending: [], lastProgress: state.day,
  };
  const e = addEvent(state, 'mystery.opened', [fid], [fid], { mystery: m.id, kind, title: m.title, suspects: suspects.length }, { important: true });
  m.event = e.id;
  state.mysteries.push(m);
  return m;
}

// ------------------------------------------------------------------ the crown's actions

export function applyMysteryAction(state: GameState, _rng: Rng, fid: number, a: MysteryAction, dry: boolean): ExtResult {
  const f = state.factions[fid];
  const m = casesOf(state).find((x) => x.id === a.id && x.faction === fid);
  if (!m) return noR('لا قضية لنا بهذا الرقم');
  if (m.status !== 'open') return noR('أُغلقت هذه القضية');
  if (a.t === 'mysteryClose') {
    if (dry) return okR(`طيّ ملف «${m.title}»`);
    m.status = 'closed';
    m.closedDay = state.day;
    m.pending = [];
    addEvent(state, 'mystery.closed', [fid], [fid], { mystery: m.id, title: m.title }, { cause: m.event } as any);
    return okR(`طُوي ملف «${m.title}».`);
  }
  if (a.t === 'mysteryInvestigate') {
    if (a.method === 'interrogate') {
      if (a.suspect === undefined || !m.suspects.some((s) => s.char === a.suspect)) return noR('الاستجواب يحتاج مشتبهًا من القائمة');
      const s = charById(state, a.suspect);
      if (!s || !s.alive || s.faction !== fid) return noR('هذا الشخص لم يعد في متناول العدالة');
    }
    const pend = m.pending ?? [];
    if (pend.length >= 2) return noR('يكفي تحقيقان في الشهر الواحد');
    if (pend.some((p) => p.method === a.method && p.suspect === a.suspect)) return noR('هذا التحقيق مأمور به هذا الشهر');
    const cost = methodCost(state, fid, a.method);
    if (f.treasury < cost) return noR(`كلفة ${METHOD_AR[a.method]} ${gold(cost)} والخزينة ${gold(f.treasury)}`);
    const who = a.suspect !== undefined ? ` ${charById(state, a.suspect)?.name ?? ''}` : '';
    if (dry) return okR(`${METHOD_AR[a.method]}${who} في «${m.title}» (${gold(cost)})`);
    pay(f, 'investigation', cost);
    m.pending = [...pend, { method: a.method, ...(a.suspect !== undefined ? { suspect: a.suspect } : {}) }];
    return okR(`بدأ ${METHOD_AR[a.method]}${who} في «${m.title}»؛ تأتي النتيجة آخر الشهر.`);
  }
  // accusation: final
  const s = m.suspects.find((x) => x.char === a.suspect);
  const c = charById(state, a.suspect);
  if (!s || !c) return noR('الاتهام لا يكون إلا لمشتبه من القائمة');
  if (!c.alive || c.faction !== fid || c.imprisonedBy >= 0) return noR('هذا الشخص لم يعد في متناول العدالة');
  if (dry) return okR(`اتهام ${c.name} في «${m.title}» وسجنه — إن صحّ الاتهام انكشف الأمر، وإن أخطأ ظُلم بريء وبقي الفاعل طليقًا`);
  accuse(state, m, c);
  // the same words either way: whether the accusation was right is for the crown to find out
  return okR(`اتُّهم ${c.name} و${g(c, 'سُجن', 'سُجنت')}.`);
}

function imprison(state: GameState, fid: number, c: Character) {
  const f = state.factions[fid];
  c.imprisonedBy = fid;
  if (c.office) {
    f.council[c.office] = -1;
    c.office = undefined;
  }
  if (c.armyId !== undefined) {
    const army = state.armies.find((x) => x.id === c.armyId);
    if (army) army.commander = -1;
    c.armyId = undefined;
  }
}

function accuse(state: GameState, m: Case, c: Character) {
  const fid = m.faction;
  const f = state.factions[fid];
  m.accused = c.id;
  m.closedDay = state.day;
  m.pending = [];
  if (c.id === m.truth.culprit) {
    // the truth comes out: confession, evidence, and what was taken
    if (!c.exposedTo.includes(fid)) c.exposedTo.push(fid);
    let recovered = 0;
    if (m.kind === 'missingFunds') {
      recovered = Math.round(Math.max(0, Math.min(m.truth.amount ?? 0, c.wealth)));
      if (recovered > 0) {
        c.wealth -= recovered;
        credit(f, 'recovered', recovered);
      }
      m.recovered = recovered;
    }
    let members: number[] = [];
    if (m.kind === 'conspiracy') {
      const plot = state.plots.find((p) => p.id === m.truth.plot);
      if (plot) {
        if (!plot.discovered.includes(fid)) plot.discovered.push(fid);
        members = plot.members.slice();
        for (const id of members) {
          const k = charById(state, id);
          if (k?.alive) addMemory(k, state.day, 'fear', -10, 0.2);
        }
      }
    }
    if (m.kind === 'leak' && m.truth.backer !== undefined && m.truth.backer >= 0) {
      const rel = f.relations[m.truth.backer];
      if (rel) rel.opinion = clamp(rel.opinion - 15, -100, 100);
      const b = state.factions[m.truth.backer];
      if (b && b.intel[fid] !== undefined) b.intel[fid] = b.intel[fid] * 0.5;
    }
    imprison(state, fid, c);
    state.plots = state.plots.filter((p) => p.leader !== c.id);
    for (const p of state.plots) p.members = p.members.filter((x) => x !== c.id);
    f.legitimacy = clamp(f.legitimacy + 4, 0, 100);
    f.prestige = clamp(f.prestige + 2, 0, 100);
    const judge = charById(state, f.council.justice);
    if (judge?.alive) judge.reputation = clamp(judge.reputation + 3, 0, 100);
    addBio(state, c.id, `${g(c, 'سُجن', 'سُجنت')} بعد أن ${g(c, 'انكشف', 'انكشفت')} في قضية «${m.title}».`);
    m.status = 'solved';
    addEvent(state, 'mystery.solved', [fid], [fid], { mystery: m.id, kind: m.kind, title: m.title, culprit: c.id, recovered, members, backer: m.truth.backer ?? -1 }, { important: true, cinematic: 'mystery', cause: m.event } as any);
  } else {
    // an innocent pays for it; the culprit is still free and the truth has not changed
    imprison(state, fid, c);
    f.legitimacy = clamp(f.legitimacy - 9, 0, 100);
    c.opinionOfRuler = clamp(c.opinionOfRuler - 40, -100, 100);
    addMemory(c, state.day, 'wronglyAccused', -40, 0.05);
    for (const k of state.characters) {
      if (!k.alive || k.faction !== fid || k.id === c.id) continue;
      if (k.family === c.family) {
        addMemory(k, state.day, 'kinImprisoned', -25, 0.1);
        k.loyalty = clamp(k.loyalty - 8, 0, 100);
      } else if (k.office) addMemory(k, state.day, 'fear', -5, 0.3);
    }
    addBio(state, c.id, `${g(c, 'سُجن', 'سُجنت')} بتهمة في قضية «${m.title}»، ${g(c, 'وأنكرها', 'وأنكرتها')}.`);
    m.status = 'wrong';
    addEvent(state, 'mystery.wrong', [fid], [fid], { mystery: m.id, kind: m.kind, title: m.title, accused: c.id }, { important: true, cinematic: 'mystery', cause: m.event } as any);
  }
}

// ------------------------------------------------------------------ the month

export function mysteryStep(state: GameState, _rng: Rng): void {
  for (const m of casesOf(state)) {
    if (m.status !== 'open') continue;
    const fid = m.faction;
    const f = state.factions[fid];
    const culprit = charById(state, m.truth.culprit);
    // the culprit is beyond reach: imprisoned by the crown on other grounds, dead, or gone
    if (!f?.alive || !culprit || !culprit.alive || culprit.faction !== fid || culprit.imprisonedBy >= 0) {
      m.status = culprit && culprit.alive && culprit.imprisonedBy === fid ? 'solved' : 'cold';
      m.closedDay = state.day;
      m.pending = [];
      if (m.status === 'solved') m.accused = culprit!.id;
      addEvent(state, m.status === 'solved' ? 'mystery.solved' : 'mystery.cold', [fid], [fid], { mystery: m.id, kind: m.kind, title: m.title, culprit: m.status === 'solved' ? culprit!.id : -1, recovered: 0, members: [], backer: -1, other: true }, { cause: m.event } as any);
      continue;
    }
    // investigations ordered this month
    for (const p of m.pending ?? []) {
      m.investigations++;
      const result = investigate(state, Rng.fromSeed(`${state.seed}|inquiry|${m.id}|${state.day}|${m.investigations}`), m, p.method, p.suspect);
      if (m.status !== 'open') break;
      if (result) m.lastProgress = state.day;
    }
    m.pending = [];
    if (m.status !== 'open') continue;
    if (state.day - (m.lastProgress ?? m.opened) > COLD_AFTER) {
      m.status = 'cold';
      m.closedDay = state.day;
      addEvent(state, 'mystery.cold', [fid], [fid], { mystery: m.id, kind: m.kind, title: m.title }, { cause: m.event } as any);
    }
  }
  // new cases, only from real facts, for the two crowns
  for (const seat of SEATS) {
    const slot = state.players[seat];
    if (slot.ai || slot.defeated) continue;
    const fid = slot.faction;
    const f = state.factions[fid];
    if (!f?.alive || f.status === 'exile') continue;
    const mine = casesOf(state).filter((m) => m.faction === fid);
    if (mine.some((m) => m.status === 'open')) continue;
    const lastClose = Math.max(-1e9, ...mine.map((m) => m.closedDay ?? m.opened));
    if (state.day - lastClose < COOLDOWN) continue;
    const cands = candidates(state, fid);
    if (!cands.length) continue;
    // mysteries draw from their own stream, so their existence never shifts the rest of the world's luck
    const own = Rng.fromSeed(`${state.seed}|mystery|${fid}|${state.day}`);
    if (!own.chance(0.05)) continue;
    openCase(state, own, fid, own.pick(cands));
  }
  if (state.mysteries.length > 60) state.mysteries = casesOf(state).filter((m) => m.status === 'open' || state.day - (m.closedDay ?? m.opened) < 1800);
}

/** Open a case for a crown now, if (and only if) something real could be behind it. Returns null otherwise. */
export function startMystery(state: GameState, rng: Rng, fid: number, kind?: Mystery['kind']): Mystery | null {
  if (casesOf(state).some((m) => m.faction === fid && m.status === 'open')) return null;
  const cands = candidates(state, fid).filter((c) => !kind || c.kind === kind);
  if (!cands.length) return null;
  return openCase(state, rng, fid, rng.pick(cands));
}

function investigate(state: GameState, rng: Rng, m: Case, method: MysteryMethod, suspect?: number): boolean {
  const fid = m.faction;
  const f = state.factions[fid];
  const culprit = charById(state, m.truth.culprit)!;
  const spy = charById(state, f.council.intelligence);
  const judge = charById(state, f.council.justice);
  const spyQ = spy?.alive && spy.imprisonedBy < 0 ? spy.stats.itg : 3;
  const judgeQ = judge?.alive && judge.imprisonedBy < 0 ? (judge.stats.int + judge.stats.ste) / 2 : 3;
  // an agent in charge of the investigation quietly spoils it
  const spoiled = spy && m.kind !== 'missingFunds' && spy.secret === 'foreignAgent' && spy.secretTarget === m.truth.backer ? 0.3 : 1;
  const p = method === 'interrogate' ? 0.95 : clamp((0.35 + spyQ * 0.025 + judgeQ * 0.015 - culprit.stats.itg * 0.012) * spoiled, 0.12, 0.85);
  const clue = (m.evidence as Clue[]).find((e) => !e.found && e.method === method && (method !== 'interrogate' || e.about === suspect));
  let found = false;
  if (clue && rng.chance(p)) {
    clue.found = state.day;
    found = true;
    addEvent(state, 'mystery.clue', [fid], [fid], { mystery: m.id, title: m.title, method, text: clue.text, about: suspect ?? -1 }, { cause: m.event } as any);
  } else {
    addEvent(state, 'mystery.nothing', [fid], [fid], { mystery: m.id, title: m.title, method, about: suspect ?? -1, exhausted: !clue }, { cause: m.event } as any);
  }
  // interrogation has consequences for whoever sits in the chair
  if (method === 'interrogate' && suspect !== undefined) {
    const c = charById(state, suspect);
    if (c?.alive) {
      if (c.id !== culprit.id) {
        addMemory(c, state.day, 'interrogated', -15, 0.2);
        c.opinionOfRuler = clamp(c.opinionOfRuler - 8, -100, 100);
        c.loyalty = clamp(c.loyalty - 5, 0, 100);
        for (const k of state.characters) if (k.alive && k.faction === fid && k.family === c.family && k.id !== c.id) addMemory(k, state.day, 'kinInterrogated', -5, 0.3);
      } else {
        // the guilty grow nervous: the plot hurries, or they run
        if (m.kind === 'conspiracy') {
          const plot = state.plots.find((x) => x.id === m.truth.plot);
          if (plot) plot.progress += 8;
        }
        if (rng.chance(0.12 + (1 - c.pers.courage) * 0.18)) {
          flee(state, m, c);
          return found;
        }
      }
    }
  }
  return found;
}

function flee(state: GameState, m: Case, c: Character) {
  const fid = m.faction;
  const to = m.truth.backer !== undefined && m.truth.backer >= 0 && state.factions[m.truth.backer]?.alive ? m.truth.backer : -1;
  const f = state.factions[fid];
  if (c.office) {
    f.council[c.office] = -1;
    c.office = undefined;
  }
  if (c.armyId !== undefined) {
    const army = state.armies.find((x) => x.id === c.armyId);
    if (army) army.commander = -1;
    c.armyId = undefined;
  }
  c.faction = to;
  c.exiled = to < 0;
  state.plots = state.plots.filter((p) => p.leader !== c.id);
  addBio(state, c.id, `${g(c, 'فرّ', 'فرّت')} من المملكة بعد استجوابه في قضية «${m.title}».`);
  m.status = 'cold';
  m.closedDay = state.day;
  m.fled = c.id;
  m.pending = [];
  addEvent(state, 'mystery.cold', [fid], [fid], { mystery: m.id, kind: m.kind, title: m.title, fled: c.id, to }, { important: true, cause: m.event } as any);
}

// ------------------------------------------------------------------ what the crown sees

const STATUS_AR: Record<string, string> = { open: 'قيد التحقيق', solved: 'حُلّت القضية', accused: 'أُغلقت باتهام', cold: 'قضية باردة', closed: 'طُوي الملف' };

/** This crown's cases. The truth, the culprit and which clues are reliable are never sent while unsolved. */
export function mysteriesView(state: GameState, fid: number) {
  const f = state.factions[fid];
  return casesOf(state)
    .filter((m) => m.faction === fid && (m.status === 'open' || state.day - (m.closedDay ?? m.opened) < 720))
    .slice(-6)
    .reverse()
    .map((m) => {
      const status = m.status === 'wrong' ? 'accused' : m.status;
      const solved = m.status === 'solved';
      const ch = (id: number) => charById(state, id);
      return {
        id: m.id, kind: m.kind, kindAr: KIND_AR[m.kind], title: m.title, status, statusAr: STATUS_AR[status], opened: dateStr(state, m.opened),
        suspects: m.suspects.map((s) => {
          const c = ch(s.char);
          return {
            char: s.char, name: c?.name ?? '؟', portrait: c?.portrait ?? 0, gender: c?.gender ?? 'm', role: c?.role ?? 'courtier',
            office: c?.office ? PORTFOLIO_AR[c.office] : null, motive: s.motive, alive: !!c?.alive, free: !!c && c.alive && c.faction === fid && c.imprisonedBy < 0,
          };
        }),
        evidence: m.evidence.filter((e) => e.found !== undefined).sort((a, b) => (a.found ?? 0) - (b.found ?? 0)).map((e) => ({ id: e.id, text: e.text, method: e.method, methodAr: METHOD_AR[e.method], date: dateStr(state, e.found!) })),
        investigations: m.investigations,
        pending: (m.pending ?? []).map((p) => ({ method: p.method, methodAr: METHOD_AR[p.method], suspectName: p.suspect !== undefined ? ch(p.suspect)?.name ?? '' : '' })),
        methods: (['audit', 'witness', 'spy', 'interrogate'] as MysteryMethod[]).map((id) => ({ id, ar: METHOD_AR[id], cost: Math.round(METHOD_COST[id] * f.priceLevel) })),
        accusedName: m.accused !== undefined ? ch(m.accused)?.name ?? '' : null,
        culpritName: solved ? ch(m.truth.culprit)?.name ?? '' : null,
        recovered: solved ? m.recovered ?? 0 : null,
        fledName: m.fled !== undefined ? ch(m.fled)?.name ?? '' : null,
      };
    });
}

// ------------------------------------------------------------------ narration

export function narrateMystery(state: GameState, e: GameEvent, _viewer: number): ExtNarration | null {
  if (!e.type.startsWith('mystery.')) return null;
  const d = e.data;
  const c = (id: number) => charById(state, id);
  switch (e.type) {
    case 'mystery.opened':
      return {
        text: d.kind === 'missingFunds'
          ? `فتح الديوان قضية «${d.title}»: أموال لا تصل إلى بيت المال، و${d.suspects} أسماء تدور حولها الشبهات.`
          : d.kind === 'conspiracy'
            ? `فتح صاحب الخبر قضية «${d.title}»: همسات عن تدبير في الخفاء، و${d.suspects} أسماء تدور حولها الشبهات.`
            : `فتح الديوان قضية «${d.title}»: ما يُقال في مجالس العرش يُعرف خارج الحدود، و${d.suspects} أسماء تدور حولها الشبهات.`,
        tone: 'bad',
        headline: null,
      };
    case 'mystery.clue':
      return { text: `في قضية «${d.title}» (${METHOD_AR[d.method as MysteryMethod]}): ${d.text}`, tone: 'neutral' };
    case 'mystery.nothing': {
      const who = d.about >= 0 ? c(d.about) : undefined;
      return { text: d.exhausted ? `لم يعد ${METHOD_AR[d.method as MysteryMethod]}${who ? ` مع ${who.name}` : ''} يكشف جديدًا في «${d.title}».` : `لم يُسفر ${METHOD_AR[d.method as MysteryMethod]}${who ? ` مع ${who.name}` : ''} عن شيء في «${d.title}» هذا الشهر.`, tone: 'neutral' };
    }
    case 'mystery.solved': {
      const k = c(d.culprit);
      if (d.other) return { text: `انتهت قضية «${d.title}»: ${k?.name ?? 'المتهم'} في السجن.`, tone: 'good' };
      const extra = d.kind === 'missingFunds' && d.recovered > 0 ? `، واستُردّ ${gold(d.recovered)} إلى بيت المال` : d.kind === 'conspiracy' ? `، وانكشف ${d.members?.length ? `${d.members.length} من شركائه` : 'التدبير'}` : d.kind === 'leak' && d.backer >= 0 ? `، وانكشف خيط ${state.factions[d.backer]?.name ?? 'الدولة الأجنبية'}` : '';
      return { text: `${g(k, 'اعترف', 'اعترفت')} ${k?.name ?? 'المتهم'} في قضية «${d.title}» ${g(k, 'وسُجن', 'وسُجنت')}${extra}.`, tone: 'good', headline: `انكشاف «${d.title}»` };
    }
    case 'mystery.wrong': {
      const k = c(d.accused);
      const after = d.kind === 'missingFunds' ? 'ولم يُعثر على المال المفقود' : d.kind === 'conspiracy' ? 'ولم تظهر بقية خيوط التدبير' : 'ولم يُعرف كيف تخرج الأسرار';
      return { text: `${g(k, 'سُجن', 'سُجنت')} ${k?.name ?? 'المتهم'} بتهمة في قضية «${d.title}»، ${g(k, 'فأنكر', 'فأنكرت')}، ${after}، وغضب ${g(k, 'ذووه', 'ذووها')}.`, tone: 'bad' };
    }
    case 'mystery.cold': {
      if (d.fled !== undefined) {
        const k = c(d.fled);
        return { text: `${g(k, 'فرّ', 'فرّت')} ${k?.name ?? 'أحد المشتبهين'} من المملكة${d.to >= 0 ? ` إلى ${state.factions[d.to]?.name ?? 'الخارج'}` : ''} بعد الاستجواب؛ انقطعت خيوط «${d.title}»، لكن الفرار يقول الكثير.`, tone: 'bad' };
      }
      return { text: `بردت قضية «${d.title}»: انقطعت الخيوط ولم يُعرف الفاعل.`, tone: 'neutral' };
    }
    case 'mystery.closed':
      return { text: `طُوي ملف «${d.title}» بأمر العرش.`, tone: 'neutral' };
  }
  return null;
}
