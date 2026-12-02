// The crown's daily briefing (what happened, what needs attention, what one
// could do now, in plain Arabic) and the clear format every decision is shown
// in (what is happening, why it matters, the risks we know, what we do not
// know, and what the council recommends — ministers may disagree).
//
// Everything is read from the simulation as this crown may know it: its own
// realm, its letters and invitations, its wars as its commanders report them.
// The adventure director's choice of what to show first is a scoring of real
// situations, never an invented event.

import type { Decision, Faction, GameEvent, GameState, Portfolio, Seat } from './types';
import { PORTFOLIO_AR } from './constants';
import { hashNoise } from './rng';
import { charById, dateStr, debtOf, gold, isAtWar, num, otherSeat, warsOf } from './util';
import { narrate, PROPOSAL_AR } from './narrative';
import { warReports } from './delegation';
import { ACTIVITY_INFO } from './activities';
import { standingOf } from './standing';
import { decisionWhy, templateMeta } from './crises';
import type { Advice } from './council';

export interface BriefItem {
  key: string;
  tone: 'grave' | 'bad' | 'gold' | 'good' | 'info';
  text: string;
  why?: string;
  go?: string; // a screen of the interface
  decree?: string; // a ready royal order or question, in the ruler's own words
  cta?: string;
  score: number;
}
export interface Briefing {
  greeting: string;
  summary: string;
  since: string[];
  items: BriefItem[];
  suggestions: { label: string; decree?: string; go?: string }[];
  calm: boolean;
  mood: 'peace' | 'tense' | 'crisis' | 'war';
}

const MONTH_DAYS = 30;

function netLastMonth(f: Faction): number {
  const L = Object.keys(f.ledgerPrev.income).length || Object.keys(f.ledgerPrev.expense).length ? f.ledgerPrev : f.ledger;
  return Object.values(L.income).reduce((a, b) => a + b, 0) - Object.values(L.expense).reduce((a, b) => a + b, 0);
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

export function briefing(state: GameState, seat: Seat, advice: Advice[] = []): Briefing {
  const slot = state.players[seat];
  const fid = slot.faction;
  const f = state.factions[fid];
  const other = otherSeat(seat);
  const pslot = state.players[other];
  const pf = pslot.faction;
  const honor = seat === 'lina' ? 'مولاتي' : 'مولاي';
  const greeting = `${honor}، ${dateStr(state)}`;
  const items: BriefItem[] = [];
  if (!f?.alive) return { greeting, summary: 'لم يعد لكم عرش في هذه الحملة. تبقى الحوليات والقصر المشترك مفتوحين.', since: [], items: [], suggestions: [{ label: 'سجل التاريخ', go: 'archive' }], calm: true, mood: 'peace' };
  const exile = f.status === 'exile';
  const own = state.provinces.filter((p) => p.owner === fid);
  const wars = warsOf(state, fid);
  const famine = own.filter((p) => p.famine);
  const sick = own.filter((p) => p.disease);
  const revolts = own.filter((p) => p.rebels);
  const sieges = own.filter((p) => p.siege && p.siege.by !== fid);
  const net = netLastMonth(f);
  const food = foodMonths(state, fid);
  const standing = standingOf(state, seat);
  const enemyName = (w: (typeof wars)[number]) => {
    const enemy = (w.attackers.includes(fid) ? w.defenders : w.attackers)[0];
    return state.factions[enemy]?.name ?? 'عدو';
  };

  // ---- what needs the crown (scored: the most important first)
  const decisions = state.decisions.filter((d) => d.faction === fid && !d.resolved);
  for (const d of decisions) {
    const left = Math.max(0, Math.round((d.expires - state.day) / MONTH_DAYS));
    items.push({ key: `d${d.id}`, tone: d.urgent ? 'grave' : 'gold', text: `مسألة تنتظر قراركم: ${d.title}`, why: left <= 1 ? 'ينقضي أجلها هذا الشهر' : `أمامكم نحو ${num(left)} أشهر`, go: 'crises', cta: 'قرّر', score: d.urgent ? 100 : 72 - Math.min(20, left * 4) + 20 });
  }
  for (const p of revolts) items.push({ key: `rv${p.id}`, tone: 'grave', text: `ثورة في ${p.settlement.name}`, why: 'الثائرون يهددون الجباية والأمن، وقد تتسع', go: 'map', decree: `ما الحل لثورة ${p.settlement.name}؟`, cta: 'افهم', score: 95 });
  for (const p of sieges) items.push({ key: `sg${p.id}`, tone: 'grave', text: `${p.settlement.name} تحت الحصار`, why: p.siege && p.siege.progress > 50 ? 'الحصار يقترب من نهايته' : 'إن طال سقطت المدينة', go: 'military', cta: 'الجيش', score: 94 });
  if (famine.length) items.push({ key: 'famine', tone: 'grave', text: `مجاعة في ${famine.map((p) => p.settlement.name).slice(0, 3).join('، ')}`, why: `الغذاء في المخازن يكفي نحو ${num(Math.round(food * 10) / 10)} شهر`, go: 'treasury', decree: 'كيف نطعم الناس في المجاعة؟', cta: 'تصرّف', score: 92 });
  else if (food < 1.5) items.push({ key: 'food', tone: 'bad', text: `الغذاء لا يكفي إلا ${num(Math.round(food * 10) / 10)} شهر`, why: 'نفاد الحبوب يعني الجوع والاضطراب', go: 'treasury', decree: 'استورد حبوبًا بقدر ما تسمح به الخزينة', cta: 'حبوب', score: 80 });
  if (sick.length) items.push({ key: 'sick', tone: 'bad', text: `وباء في ${sick.map((p) => p.settlement.name).slice(0, 3).join('، ')}`, go: 'society', score: 70 });
  if (f.arrears.army > 1) items.push({ key: 'arrears', tone: 'bad', text: `رواتب الجند متأخرة: ${gold(f.arrears.army)}`, why: 'الجند بلا أجر يتذمرون ثم يفرّون أو يتمردون', go: 'military', decree: `ادفع متأخرات الجند ${num(Math.round(f.arrears.army))} دينار`, cta: 'ادفع', score: standing.payArmy > 0 ? 40 : 78 });
  for (const w of wars) items.push({ key: `w${w.id}`, tone: 'bad', text: `في حرب مع ${enemyName(w)}`, why: w.score !== 0 ? `ميزان الحرب ${(w.attackers.includes(fid) ? w.score : -w.score) > 0 ? 'لصالحنا' : 'لغير صالحنا'}` : undefined, go: 'military', decree: 'نادوا وزير الحرب، أبي تقريرًا عن الحرب', cta: 'الحرب', score: 76 });
  for (const r of warReports(state, fid).slice(0, 3)) items.push({ key: `wr${r.armyId ?? r.text.length}`, tone: r.tone === 'neutral' ? 'info' : r.tone, text: r.text, go: 'military', score: r.tone === 'grave' ? 88 : r.tone === 'bad' ? 66 : 35 });

  // the other crown and the shared palace
  for (const a of state.activities ?? []) {
    const info = ACTIVITY_INFO[a.kind];
    if (a.status === 'invited' && a.by === other) items.push({ key: `ai${a.id}`, tone: 'gold', text: `${pslot.title} ${pslot.seat === 'lina' ? 'تدعوكم' : 'يدعوكم'} إلى ${info?.ar ?? 'مغامرة مشتركة'}`, why: 'لا يتم إلا بموافقة العرشين', go: 'palace', cta: 'ردّ', score: 84 });
    if (a.status === 'scene' && !a.choices[seat]) items.push({ key: `as${a.id}`, tone: 'gold', text: `${info?.ar ?? 'مشهد مشترك'}: دوركم في المشهد ينتظر اختياركم`, why: 'يختار كل عرش دوره مستقلًا، وتجتمع النتيجة آخر الشهر', go: 'palace', cta: 'اختر', score: 86 });
  }
  for (const c of state.customs) if (c.status === 'awaiting' && c.partnerFaction === fid) items.push({ key: `jc${c.id}`, tone: 'gold', text: `${pslot.title} ${pslot.seat === 'lina' ? 'تقترح' : 'يقترح'} مشروعًا مشتركًا: «${c.spec.name}»`, go: 'projects', cta: 'اطّلع', score: 74 });
  const unread = state.bilateral.letters.filter((l) => l.to === seat && !l.read && l.kind !== 'system').length;
  if (unread) items.push({ key: 'letters', tone: 'gold', text: `${num(unread)} ${unread === 1 ? 'رسالة مختومة' : 'رسائل مختومة'} من ${pslot.title}`, go: 'palace', cta: 'اقرأ', score: 62 });
  for (const it of state.inbox) if (it.faction === fid && it.status === 'pending') items.push({ key: `ib${it.id}`, tone: 'gold', text: `وصل من ${state.factions[it.from]?.name ?? 'جار'} عرض ${it.subject || PROPOSAL_AR[it.proposal?.type ?? ''] || 'دبلوماسي'}`, go: 'diplomacy', cta: 'ردّ', score: 64 });

  // the court's warnings (ministers see through their own eyes) and suspicions — at most two, the gravest first
  const voices = advice.filter((a) => a.minister >= 0 && (a.stance === 'urgent' || a.stance === 'caution' || a.stance === 'opportunity'))
    .sort((x, y) => ['urgent', 'caution', 'opportunity'].indexOf(x.stance) - ['urgent', 'caution', 'opportunity'].indexOf(y.stance)).slice(0, 2);
  for (const a of voices) {
    if (a.minister < 0) continue;
    if (a.stance !== 'urgent' && a.stance !== 'caution' && a.stance !== 'opportunity') continue;
    const who = charById(state, a.minister);
    const role = PORTFOLIO_AR[a.portfolio as Portfolio] ?? '';
    items.push({ key: `adv${a.portfolio}`, tone: a.stance === 'opportunity' ? 'good' : a.stance === 'urgent' ? 'bad' : 'info', text: `${role}${who ? ` ${who.name}` : ''}: ${a.title}`, go: 'council', score: a.stance === 'urgent' ? 58 : a.stance === 'opportunity' ? 34 : 30 });
  }
  if (standing.reportSuspicious) {
    for (const p of state.plots) if (p.faction === fid && p.discovered.includes(fid)) items.push({ key: `pl${p.id}`, tone: 'bad', text: `مؤامرة مكشوفة يقودها ${charById(state, p.leader)?.name ?? 'مجهول'}`, go: 'intel', score: 82 });
    for (const m of state.mysteries ?? []) if (m.faction === fid && m.status === 'open') items.push({ key: `my${m.id}`, tone: 'gold', text: `قضية مفتوحة: ${m.title}`, why: m.evidence.some((e) => e.found) ? `${num(m.evidence.filter((e) => e.found).length)} أدلة حتى الآن` : 'لم يُجمع دليل بعد', go: 'mysteries', cta: 'حقّق', score: 57 });
  }
  if (net < 0 && f.treasury < -net * 6) items.push({ key: 'deficit', tone: 'bad', text: `عجز شهري ${gold(-net)} والخزينة لا تحتمله طويلًا`, why: `الخزينة ${gold(f.treasury)}`, go: 'treasury', decree: 'اقترح خطة لتحسين الخزينة بدون رفع الضرائب', cta: 'خطة', score: 60 });
  if (f.stability < 35) items.push({ key: 'stab', tone: 'bad', text: `الاستقرار منخفض (${num(f.stability)})`, why: 'الاضطراب يفتح باب الثورات والمؤامرات', go: 'society', score: 55 });

  // achievements and routine of the last month
  const since = state.day - MONTH_DAYS;
  const recent = state.events.filter((e) => e.day >= since && e.factions.includes(fid) && (e.vis === 'public' || e.vis.includes(fid)));
  for (const e of recent) {
    if (e.type === 'custom.completed') items.push({ key: `cc${e.id}`, tone: 'good', text: `اكتمل «${e.data.name}»`, go: 'projects', score: 48 });
    if (e.type === 'ambition.milestone' || e.type === 'ambition.achieved') items.push({ key: `am${e.id}`, tone: 'good', text: narrate(state, e, fid).text, go: 'palace', score: e.type === 'ambition.achieved' ? 70 : 42 });
    if (e.type === 'legacy.title' && (e.data.seat === seat || e.data.seat === 'both')) items.push({ key: `lg${e.id}`, tone: e.data.tone === 'shame' ? 'bad' : 'good', text: narrate(state, e, fid).text, go: 'legacy', score: 69 });
    if (e.type.startsWith('standing.')) items.push({ key: `st${e.id}`, tone: 'info', text: narrate(state, e, fid).text, score: 18 });
  }
  items.sort((a, b) => b.score - a.score);
  const seen = new Set<string>();
  const top = items.filter((i) => (seen.has(i.key) ? false : (seen.add(i.key), true))).slice(0, 7);

  // ---- the summary in plain Arabic, like a chamberlain's morning words
  const parts: string[] = [];
  if (exile) parts.push('البلاط في المنفى، والعودة تحتاج مالًا وجيشًا ودعمًا');
  else if (wars.length) parts.push(`المملكة في حرب مع ${wars.map(enemyName).slice(0, 2).join(' و')}`);
  else if (famine.length || revolts.length || sieges.length) parts.push('المملكة تمر بأيام عصيبة');
  else if (f.stability >= 60) parts.push('المملكة مستقرة هذا الشهر');
  else if (f.stability >= 40) parts.push('الأوضاع هادئة لكنها هشة');
  else parts.push('الاستقرار مهتز في المملكة');
  const warn = top.find((i) => i.key.startsWith('adv') && i.tone === 'bad') ?? top.find((i) => ['deficit', 'arrears', 'food', 'stab', 'sick'].includes(i.key));
  if (warn) parts.push(`لكن ${warn.key.startsWith('adv') ? warn.text.replace(':', ' يحذّر:') : warn.text}`);
  const arrival = top.find((i) => i.key.startsWith('ib')) ?? top.find((i) => i.key.startsWith('d'));
  if (arrival) parts.push(`كما ${arrival.key.startsWith('ib') ? arrival.text.replace(/^وصل من (.+?) عرض (.+)$/, 'وصل وفد من $1 بعرض $2') : `تنتظركم ${arrival.text.replace('مسألة تنتظر قراركم: ', 'مسألة: ')}`}`);
  const shared = top.find((i) => i.key.startsWith('ai') || i.key.startsWith('as') || i.key.startsWith('jc') || i.key === 'letters');
  if (shared) parts.push(shared.key.startsWith('ai') ? `و${shared.text}` : shared.key.startsWith('as') ? `وينتظر ${pslot.title.replace('الملكة', 'الملكةَ').replace('الملك ', 'الملكَ ')} مشهدكما المشترك` : `و${shared.text}`);
  const summary = `${honor}، ${parts.join('، ')}.`;

  // ---- what happened since the last turn (real events only)
  const sinceLines = recent
    .filter((e) => e.type !== 'order.result' && !e.type.startsWith('standing.') && e.type !== 'decision.new')
    .sort((a, b) => Number(!!b.important) - Number(!!a.important) || b.id - a.id)
    .slice(0, 4)
    .map((e: GameEvent) => narrate(state, e, fid).text);

  // ---- a few useful next steps (never a guaranteed answer)
  const suggestions: Briefing['suggestions'] = [];
  for (const i of top) {
    if (suggestions.length >= 2) break;
    if (i.decree) suggestions.push({ label: i.cta ? `${i.cta}: ${i.text}` : i.text, decree: i.decree });
    else if (i.go && i.cta) suggestions.push({ label: `${i.cta}: ${i.text}`, go: i.go });
  }
  const calm = !top.some((i) => i.tone === 'grave' || i.tone === 'bad');
  if (calm && !exile) {
    if (!pslot.defeated && !pslot.ai) suggestions.push({ label: `اقترح مغامرة مع ${pslot.title}`, go: 'palace' });
    if (f.treasury > 1500 && net >= 0) suggestions.push({ label: 'صمّم مشروعًا يخلّد عهدكم', decree: 'اقترح مشروعًا يناسب حال المملكة الآن' });
  }
  if (!suggestions.length) suggestions.push({ label: 'اسأل كاتب الديوان عن أهم ما يجب فعله', decree: 'ما أهم ما يجب أن أفعله هذا الشهر؟' });
  const mood: Briefing['mood'] = wars.length ? 'war' : top.some((i) => i.tone === 'grave') ? 'crisis' : top.some((i) => i.tone === 'bad') ? 'tense' : 'peace';
  void debtOf;
  void isAtWar;
  return { greeting, summary, since: sinceLines, items: top, suggestions: suggestions.slice(0, 3), calm, mood };
}

// ------------------------------------------------------------ decisions

export interface DecisionBrief {
  why: string;
  risks: string[];
  unknown: string[];
  council: { name: string; portfolio: string; option: string; reason: string; portrait?: number; gender?: 'm' | 'f' }[];
}

const CAT_PORTFOLIOS: Record<string, Portfolio[]> = {
  economy: ['finance', 'agriculture'],
  nature: ['agriculture', 'welfare'],
  politics: ['justice', 'intelligence'],
  court: ['justice', 'intelligence'],
  military: ['military', 'foreign'],
  diplomacy: ['foreign', 'military'],
  society: ['welfare', 'justice'],
};
const HAWKISH = /^(reject|retaliate|demand|fight|refuse|mobilize|war|crush|arrest|punish|execute|attack|defy|resist|force|seize|expel|purge|suppress)/;
const DOVISH = /^(negotiat|mediat|pay|accept|compromise|concede|apolog|appease|pardon|talk|agree|yield|share|grant|welcome|gift)/;
const THRIFTY = /^(ignore|wait|delay|none|nothing|decline|refuse|postpone)/;

export function decisionBrief(state: GameState, d: Decision, fid: number): DecisionBrief {
  const f = state.factions[fid];
  const meta = templateMeta(d.template);
  const cat = meta?.cat ?? 'politics';
  const net = netLastMonth(f);
  const fallbackWhy: Record<string, string> = {
    economy: `الخزينة ${gold(f.treasury)} وصافي الشهر الماضي ${net >= 0 ? '+' : '−'}${num(Math.abs(Math.round(net)))}؛ كل قرار مالي يمتد أثره أشهرًا.`,
    nature: `الغذاء في المخازن يكفي نحو ${num(Math.round(foodMonths(state, fid) * 10) / 10)} شهر؛ الطبيعة لا تنتظر أحدًا.`,
    politics: `الشرعية ${num(f.legitimacy)} والاستقرار ${num(f.stability)}؛ هيبة العرش تُبنى وتُهدم بمثل هذا.`,
    court: `البلاط يراقب كيف يعامل العرش رجاله؛ الولاء يتبع العدل والقوة معًا.`,
    military: `${warsOf(state, fid).length ? 'المملكة في حرب' : 'المملكة في سلم'}، والجيش يقارب ${num(state.armies.filter((a) => a.faction === fid).reduce((s, a) => s + Object.values(a.units).reduce((x, y) => x + y, 0), 0))} رجل.`,
    diplomacy: `مكانتنا بين الممالك (الهيبة ${num(f.prestige)}) تتأثر بكل رد نقدمه.`,
    society: `الناس يحكمون على العرش بما يمس معيشتهم؛ الاستقرار الآن ${num(f.stability)}.`,
  };
  const why = decisionWhy(state, d) ?? fallbackWhy[cat] ?? fallbackWhy.politics;
  const risks: string[] = [];
  for (const o of d.options) {
    if (o.cost && o.cost > f.treasury) risks.push(`«${o.label}»: كلفته ${gold(o.cost)} تتجاوز الخزينة (${gold(f.treasury)})`);
    else if (o.cost && o.cost > f.treasury * 0.3) risks.push(`«${o.label}»: يستهلك ${num(Math.round((o.cost / Math.max(1, f.treasury)) * 100))}٪ من الخزينة`);
  }
  if (d.expires - state.day <= 30) risks.push('إن لم يُتخذ قرار هذا الشهر مضت الأمور على حالها (الخيار الأخير)');
  const unknownBy: Record<string, string> = {
    military: 'قوة الخصم الحقيقية ونواياه تقديرات من صاحب الخبر، وقد تخطئ',
    diplomacy: 'ما يضمره الطرف الآخر لا يُعرف يقينًا',
    economy: 'أثر القرار على الأسعار والتجار يظهر بعد أشهر',
    nature: 'لا يعلم أحد متى ينتهي الجفاف أو الوباء',
    politics: 'ولاءات الأعيان الحقيقية لا تظهر كلها في المجلس',
    court: 'ما في قلوب رجال البلاط لا يظهر كله في وجوههم',
    society: 'ردود الناس قد تفاجئ الديوان',
  };
  const unknown = [unknownBy[cat] ?? unknownBy.politics, 'لا خيار مضمون النتيجة: لكل طريق ثمنه'];

  // the council: each minister recommends from his or her own temperament, not from knowledge of the future
  const council: DecisionBrief['council'] = [];
  for (const port of CAT_PORTFOLIOS[cat] ?? CAT_PORTFOLIOS.politics) {
    const c = charById(state, f.council[port]);
    if (!c || !c.alive || c.imprisonedBy >= 0) continue;
    let best = d.options[0];
    let bestScore = -1e9;
    let reason = '';
    for (const o of d.options) {
      let s = (o.aiWeight ?? 1) + hashNoise(d.id, c.id, o.id) * 0.8;
      let r = 'يراه أوزن الخيارات';
      if (HAWKISH.test(o.id)) {
        s += c.beliefs.hawk * 1.6 + (c.pers.courage - 0.5);
        if (c.beliefs.hawk > 0.3) r = 'يميل إلى الحزم ويرى في اللين ضعفًا';
      }
      if (DOVISH.test(o.id)) {
        s -= c.beliefs.hawk * 1.4;
        s += c.pers.prudence - 0.4;
        if (c.beliefs.hawk < -0.2) r = 'يرى التفاوض واللين أسلم للمملكة';
      }
      if (o.cost) {
        s -= (o.cost / Math.max(200, f.treasury)) * (1 + c.pers.prudence + (port === 'finance' ? 1 : 0));
      } else if (port === 'finance' || c.pers.prudence > 0.65) {
        s += 0.3;
        r = 'يخشى على الخزينة ويفضّل ما لا يكلّف';
      }
      if (THRIFTY.test(o.id)) s += (c.pers.prudence - c.pers.courage) * 0.6;
      if (s > bestScore) {
        bestScore = s;
        best = o;
        reason = r;
      }
    }
    council.push({ name: c.name, portfolio: PORTFOLIO_AR[port], option: best.label, reason, portrait: c.portrait, gender: c.gender });
  }
  return { why, risks: risks.slice(0, 3), unknown, council };
}
