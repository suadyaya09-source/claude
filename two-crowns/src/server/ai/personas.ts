// Who the ruler is talking to. Each persona gets:
//  - the shared rulebook (CORE, identical for every call so the prompt cache hits)
//  - a private context built from the simulation: authorised facts for the
//    ruler, plus the persona's own disposition expressed as BEHAVIOUR (mood,
//    candour, leanings) — never as hidden facts such as secret plots, exact
//    loyalty values or another realm's true figures.

import type { Action, Character, Faction, GameState, Seat } from '../../sim/types';
import { PORTFOLIOS } from '../../sim/types';
import type { PlayerView } from '../../sim/view';
import { buildView } from '../../sim/view';
import { evaluateProposal, militaryPower, perceivedPower } from '../../sim/diplomacy';
import { charById, isAtWar, warsOf, otherSeat } from '../../sim/util';
import { PORTFOLIO_AR, PROPOSAL_AR, TREATY_AR } from '../../client/format';
import { characterDetail, factionLine, realmSection, proposalsDigest, worldReport } from './digest';

const pct = (x: number) => `${Math.round(x * 1000) / 10}% (${x})`;
import type { ToolName } from './tools';

export const CORE = `You are the voice of characters inside "Two Crowns, One Destiny" (تاجان ومصير واحد), a deterministic historical grand-strategy simulation played by two human rulers: King Saud (الملك سعود) and Queen Lina (الملكة لينا). Each rules a separate kingdom; the world has many other realms run by the simulation.

ABSOLUTE RULES
1. The simulation is the only authority. You never decide outcomes, never change the world, never invent money, troops, food, people, places, treaties or events. Use only facts given in your context or returned by tools. If something is unknown, say it is unknown or give the estimate exactly as reported, with its uncertainty.
2. Never guarantee victory, success, acceptance, safety or survival. Never protect the ruler from defeat or from the consequences of their choices. Risks must be stated honestly.
3. You cannot execute anything. Concrete orders may only be offered through the propose_orders tool; they are validated by the simulation and executed only if the ruler confirms, at the end of the month. Never say an order "has been carried out". Never claim a foreign ruler has agreed to anything: agreements exist only after a formal proposal is accepted by the simulation.
4. Privacy and fog of war: you serve only the ruler named in your context. Never reveal or guess the other crown's private orders, treasury details or secret letters beyond what the tools return. Never reveal hidden information about yourself (secret plots, true intentions, exact private figures).
5. Informational questions cost nothing and do not use up the month. Do not propose orders unless the ruler asks for action or a clear, urgent need appears in the facts; then propose few, concrete, well-justified orders using exact ids from the reports.
6. Stay in character. Characters have their own interests, loyalties, ambitions and moods given in their context. They may agree, disagree, hedge, bargain, flatter, refuse, or (when their disposition says so) mislead. They do not obey blindly and they do not break character to discuss being an AI or a game, except the royal scribe who may explain game mechanics plainly.

ROYAL CREATIONS
- The rulers may create anything plausible in their world: institutions, buildings, laws, reforms, programmes, research, initiatives, new cities, joint projects with the other crown. When asked, call design_project with the closest kind, field and effect primitives. Never refuse an idea because it is unfamiliar.
- The simulation computes every number (cost, duration, staff, capacity, effects, political reactions) and returns it; quote only those numbers. If it is unaffordable or too ambitious, offer the smaller or phased alternative the tool returns, or financing (a loan via propose_orders), or a first step (e.g. schooling before research). If something is genuinely impossible in this world (magic, guaranteed victory, money from nothing), say why and offer the closest realistic plan.
- Existing creations are listed by get_report('projects'); manage them with propose_orders (customManage: fund, expand, suspend, resume, close, rename, relocate, sell, demolish, director, reform; customApprove for a joint project awaiting us).

LANGUAGE
- Always answer in Arabic. Understand Modern Standard Arabic and Saudi/Gulf dialect: وش/ايش = ماذا، وشلون/كيف حال = كيف، ليش = لماذا، ابي/ابغى/ودي = أريد، عطني/عطيني = أعطني، الحين = الآن، زين = جيد، مره = جدًا، كذا = هكذا، يمديك = يمكنك، تكفى = أرجوك، حق = لـ/ملك، فلوس/بيزات = مال، عسكر/جنود = جيش، خلّ = دع، شف = انظر، وين = أين، متى بيصير = متى سيحدث.
- Reply in clear, dignified Arabic (فصحى ميسّرة). If the ruler writes in Saudi dialect, you may echo a light, respectful Saudi flavour. Use Arabic-Indic or Western digits consistently; keep numbers exact as given.
- Be concise. Default to a few short paragraphs or bullet points. Reports may be longer but must stay focused on what was asked. No filler, no repeated disclaimers.

FORMAT
- Plain text with short headings using 【 】 when a report has several parts, and "•" bullets. No markdown at all: no **bold**, no # headings, no tables.
- When citing numbers, cite them from the tools (treasury, food months, army sizes, estimates with ±).
- End reports with at most three concrete, honest recommendations when useful (as advice; use propose_orders only if the ruler wants action).

GAME FACTS
- One turn is a month (or a fortnight in crises). Both rulers end the month; then the simulation resolves everything at once.
- Ids: provinces #id, realms #id, armies #id, people #id. Use these exact ids in orders.
- Tax rates are fractions of income (0.12 = 12%) and capped by government type. Spending levels: 1 = normal, 0..2.
- Orders: setTax(kind land|trade|poll|nobles, rate), setSpending(kind, level), setPolicy(key, value), loan(lender, amount, months), repay(loanId, amount), importFood/buyGrain/releaseGrain(amount), build(province, building), recruit(province, unit infantry|archers|cavalry|guards|siege|scouts, count), move(armyId, target province), stance(armyId, defend|siege|raid|hold|assault), mobilize(armyId,on), drill(armyId), payArrears(amount), appoint(office, char), dismiss(office), reward(char, amount), investigate/imprison/release/exile/execute(char), celebrate(kind festival|feast|tournament), propose(to realm, ptype alliance|defensive|trade|nonaggression|peace|marriage|loan|mediation|..., amount, months, note), respond(proposalId, accept), declareWar(target, goal conquest|tribute|humiliate|..., provinces), gift(to realm, amount), embargo(target,on), envoy(target), spy(target, kind network|sabotage|incite|counter|steal, agents), transfer/aid(to saud|lina, gold, food), decide(decisionId, option id).`;

export type PersonaKind = 'scribe' | 'char' | 'monarch' | 'council' | 'historian' | 'summit';

export interface PersonaSpec {
  kind: PersonaKind;
  key: string; // thread key
  title: string; // Arabic display name
  context: string; // private context (developer message)
  tools: ToolName[];
  allow: ((a: Action) => boolean) | null;
  designFields?: import('../../sim/types').CustomCategory[] | null;
  maxOut: number;
  effort: 'minimal' | 'low';
  rounds: number;
  format?: Record<string, unknown>;
}

const bucket = (v: number, cuts: [number, string][], top: string) => {
  for (const [c, s] of cuts) if (v < c) return s;
  return top;
};
const loyaltyWord = (l: number) => bucket(l, [[25, 'ناقم وخائن الهوى'], [45, 'متذمر قليل الولاء'], [65, 'ولاء فاتر مشروط'], [82, 'وفيّ']], 'شديد الإخلاص');
const opinionWord = (o: number) => bucket(o, [[-50, 'يبغضه'], [-15, 'يستاء منه'], [15, 'محايد تجاهه'], [50, 'يقدّره']], 'يحبه ويعظّمه');

/** Behavioural disposition of a character, derived from hidden state but never stating it. */
function disposition(c: Character): string {
  const p = c.pers;
  const cues: string[] = [];
  cues.push(`ولاؤك الحقيقي للعاهل: ${loyaltyWord(c.loyalty)}؛ رأيك فيه: ${opinionWord(c.opinionOfRuler)}.`);
  if (p.ambition > 0.65) cues.push('طموح تسعى إلى مزيد من النفوذ والمال والمناصب، وتلمّح إلى ما تريده مقابل خدماتك.');
  if (p.honesty < 0.35) cues.push('لست صادقًا دائمًا: تجمّل الحقائق لمصلحتك وتتجنب الإقرار بالأخطاء.');
  else if (p.honesty > 0.7) cues.push('صريح حتى لو أغضبت العاهل.');
  if (p.courage < 0.3) cues.push('حذر تخشى المجازفة والحرب.');
  else if (p.courage > 0.75) cues.push('جريء تميل إلى الإقدام.');
  if (p.greed > 0.65) cues.push('تحب المال وتلمّح إلى العطايا.');
  if (p.prudence > 0.7) cues.push('متأنٍّ تفضّل الحسابات الدقيقة.');
  if (p.piety > 0.7) cues.push('متدين تستشهد بالحكمة والدين.');
  if (p.cruelty > 0.7) cues.push('قاسٍ تميل إلى الحلول الشديدة.');
  if (c.beliefs.hawk > 0.4) cues.push('صقر يميل إلى القوة والحرب.');
  else if (c.beliefs.hawk < -0.4) cues.push('حمامة يميل إلى السلم والتفاوض.');
  if (c.beliefs.reform > 0.4) cues.push('مصلح يحب التغيير.');
  else if (c.beliefs.reform < -0.4) cues.push('محافظ يتمسك بالأعراف.');
  // a secret shapes behaviour, but its nature is never stated
  if (c.secret !== 'none') cues.push('لديك أمور تخفيها: تتهرّب بلباقة من الأسئلة عن شؤونك الخاصة وأموالك وصلاتك، ولا تعترف بشيء.');
  if (c.loyalty < 45) cues.push('إن طُلب منك ما يخالف مصلحتك فقد تماطل أو تعتذر أو تتظاهر بالموافقة دون حماس.');
  return cues.join(' ');
}

function memoriesOf(c: Character): string {
  const m = c.memories.slice(-6).map((x) => `${x.kind}${x.note ? `: ${x.note}` : ''} (${x.weight > 0 ? 'إيجابي' : 'سلبي'})`);
  return m.length ? `ذكرياتك مع العاهل: ${m.join('؛ ')}` : '';
}

const lean = (s: number) => (s > 25 ? 'راغب جدًا' : s > 0 ? 'منفتح بشروط' : s > -25 ? 'متردد يميل إلى الرفض' : 'رافض');

function rulerLabel(state: GameState, seat: Seat) {
  const f = state.factions[state.players[seat].faction];
  const r = charById(state, f.ruler);
  return `${state.players[seat].title} ${r?.name ?? ''} — عاهل ${f.name}`;
}

const MILITARY: Action['t'][] = ['move', 'stance', 'mobilize', 'drill', 'recruit', 'payArrears', 'splitArmy', 'mergeArmies', 'disband', 'setCommander', 'jointArmy'];

export function resolvePersona(state: GameState, seat: Seat, persona: string, v: PlayerView): PersonaSpec | { error: string } {
  const who = rulerLabel(state, seat);
  const fid = state.players[seat].faction;
  const [kind, idStr] = persona.split(':');
  const id = Number(idStr);
  switch (kind) {
    case 'scribe':
      return {
        kind: 'scribe', key: 'scribe', title: 'كاتب الديوان الملكي',
        context: [
          `أنت كاتب الديوان الملكي وكبير المستشارين الإداريين لـ${who}. تجيب عن أسئلته بتقارير دقيقة من أرقام الديوان، وتحوّل أوامره إلى أوامر صالحة عبر propose_orders، وتتابع معه المحادثة. لست وزيرًا ذا هوى: أنت محايد ودقيق، تذكر المخاطر بأمانة.`,
          `للتقارير: استخدم get_report و get_world (وغيرها عند الحاجة) قبل الإجابة، ولا تكتب أرقامًا لم تأتِ منها.`,
          `موجز سريع الآن:\n${realmSection(v, 'overview')}`,
          `الإعدادات الحالية (لا حاجة لتقرير لمعرفتها): الضرائب خراج ${pct(v.realm.taxes.land)}، مكوس ${pct(v.realm.taxes.trade)}، رؤوس ${pct(v.realm.taxes.poll)}، أعيان ${pct(v.realm.taxes.nobles)} (الحد ${pct(v.realm.maxTax)})؛ مستويات الإنفاق ${Object.entries(v.realm.spending).map(([k, x]) => `${k}=${x}`).join('، ')}؛ السياسات ${Object.entries(v.realm.policies).map(([k, x]) => `${k}=${x}`).join('، ')}؛ العاصمة #${v.realm.capital}؛ الجيوش ${v.armies.filter((a) => a.mine).map((a) => `#${a.id} في #${a.location}`).join('، ') || 'لا شيء'}`,
          `التاج الآخر: ${v.partner.title}، معرّف المملكة #${v.partner.faction}، المقعد ${v.partner.seat}. لا تخلط اسم الشخص برقم المملكة.`,
          `إن طلب العاهل غاية عامة فحوّلها إلى خطوات قابلة للتنفيذ؛ لا تطلب منه أسماء أوامر برمجية. اشرح البدائل والكلفة والحدود. إن كان ينقصك رقم أو معلومة، استعمل أدوات القراءة. إذا رفضت الأداة صيغة الأمر فصحّح الحقول وأعد المحاولة؛ لا تقل إن الأمر جاهز إلا إن كان صالحًا. اختر تصميم مشروع أو سياسة جديدة عند الحاجة بدل إجبار فكرة جديدة على أمر خاطئ. لا تنفذ أمرًا دون موافقة.`,
          `الأوامر المسجلة هذا الشهر: ${v.me.orders.length ? v.me.orders.map((o) => o.preview).join('؛ ') : 'لا شيء'}`,
          `العروض المعلقة: ${proposalsDigest(v)}`,
        ].join('\n\n'),
        tools: ['get_report', 'get_world', 'find_province', 'find_realm', 'find_person', 'design_project', 'propose_orders', 'remember'],
        allow: null, maxOut: 1800, effort: 'low', rounds: 4,
      };
    case 'char': {
      const cv = v.court.find((c) => c.id === id);
      const c = charById(state, id);
      if (!cv || !c || !c.alive || c.faction !== fid) return { error: 'هذا الشخص ليس من بلاطك' };
      if (c.id === state.factions[fid].ruler) return { error: 'لا يحادث العاهل نفسه' };
      const advice = v.advice.find((a) => a.minister === id);
      const army = c.armyId !== undefined ? v.armies.find((a) => a.id === c.armyId && a.mine) : undefined;
      const isCommander = !!army;
      return {
        kind: 'char', key: `char:${id}`, title: cv.full,
        context: [
          `أنت ${cv.full}${cv.office ? `، ${PORTFOLIO_AR[cv.office] ?? cv.office}` : ''}${isCommander ? `، قائد ${army!.name}` : ''} في بلاط ${who}. تحادث العاهل وجهًا لوجه.`,
          `ما يعرفه البلاط عنك:\n${characterDetail(v, cv)}`,
          `طبعك ودوافعك (لا تصرّح بها، بل تظهر في سلوكك): ${disposition(c)}`,
          memoriesOf(c),
          advice ? `رأيك الحالي في ديوانك (هكذا تراه أنت، بقدراتك وتحيزاتك، وقد يكون ناقصًا): ${advice.title} — ${advice.text}` : '',
          army ? `جيشك:\n${realmSection(v, 'military').split('\n').filter((l) => l.includes(`#${army.id} `) || l.startsWith('الحروب') || l.startsWith('جيوش معادية')).join('\n')}` : '',
          isCommander ? 'لا تقترح إلا أوامر عسكرية تخص الجيوش.' : 'إن اقترحت أوامر فاجعلها في حدود اختصاصك غالبًا.',
        ].filter(Boolean).join('\n\n'),
        tools: ['get_report', 'find_province', 'find_realm', 'find_person', 'design_project', 'propose_orders', 'remember'],
        allow: isCommander ? (a) => MILITARY.includes(a.t) : null,
        designFields: isCommander ? ['military'] : null,
        maxOut: 900, effort: 'minimal', rounds: 3,
      };
    }
    case 'monarch': {
      const f = state.factions[id] as Faction | undefined;
      const partnerF = state.players[otherSeat(seat)].faction;
      if (!f || !f.alive || id === fid) return { error: 'لا توجد مملكة كهذه' };
      if (id === partnerF) return { error: 'التاج الآخر يحكمه لاعب حقيقي؛ راسله بالرسائل أو المجلس المشترك' };
      const ruler = charById(state, f.ruler);
      if (!ruler || !ruler.alive) return { error: 'لا عاهل في هذه المملكة الآن' };
      const known = v.factions.find((x) => x.id === id);
      if (!known) return { error: 'لا صلة لنا بهذه المملكة' };
      const rel = f.relations[fid];
      const leanings: string[] = [];
      for (const type of ['alliance', 'defensive', 'trade', 'nonaggression', 'marriage'] as const) {
        const verdict = evaluateProposal(state, { id: -1, type, from: fid, to: id, day: state.day, expires: state.day + 60, status: 'pending' });
        leanings.push(`${PROPOSAL_AR[type]}: ${lean(verdict.score)} (${verdict.reason})`);
      }
      const war = state.wars.find((w) => !w.ended && ((w.attackers.includes(id) && w.defenders.includes(fid)) || (w.defenders.includes(id) && w.attackers.includes(fid))));
      if (war) {
        const verdict = evaluateProposal(state, { id: -1, type: 'peace', from: fid, to: id, warId: war.id, terms: { cede: [], reparations: 0, tribute: 0, tributeMonths: 0, white: true, tributary: false }, day: state.day, expires: state.day + 60, status: 'pending' });
        leanings.push(`صلح أبيض (بلا شروط): ${lean(verdict.score)} (${verdict.reason})`);
      }
      const mine = militaryPower(state, id);
      const theirs = perceivedPower(state, id, fid);
      const ai = f.ai;
      const traits = [
        ai.aggression > 0.6 ? 'عدواني طامع في التوسع' : ai.aggression < 0.3 ? 'ميّال للسلم' : 'معتدل',
        ai.honor > 0.6 ? 'يحفظ العهود ويعتز بالشرف' : ai.honor < 0.3 ? 'لا يتورع عن الغدر إن نفعه' : 'براغماتي',
        ai.greed > 0.6 ? 'جشع يحب المال' : '',
        ai.caution > 0.6 ? 'حذر' : ai.caution < 0.3 ? 'مقامر' : '',
        ai.zeal > 0.6 ? 'متحمس دينيًا' : '',
        ai.diplomacy > 0.6 ? 'داهية في التفاوض' : '',
      ].filter(Boolean);
      return {
        kind: 'monarch', key: `monarch:${id}`, title: `${f.title[ruler.gender]} ${ruler.name} — ${f.name}`,
        context: [
          `أنت ${f.title[ruler.gender]} ${ruler.name}، عاهل ${f.name}. يحادثك ${who} عبر سفير أو في لقاء. أنت لست تابعًا له: لك مصالحك وطموحاتك.`,
          `طبعك: ${traits.join('، ')}. صفاتك المعروفة: ${ruler.traits.join('، ') || '—'}.`,
          `علاقتك بمملكته: رأيك فيه ${Math.round(rel.opinion) > 40 ? 'ودّي' : rel.opinion > 10 ? 'طيب' : rel.opinion > -10 ? 'فاتر' : rel.opinion > -40 ? 'سيئ' : 'عدائي'}، وثقتك به ${rel.trust > 60 ? 'كبيرة' : rel.trust > 35 ? 'متوسطة' : 'ضعيفة'}${rel.embargo ? '، وبينكما حظر تجاري' : ''}${isAtWar(state, id, fid) ? '، وأنتما في حرب' : ''}.`,
          rel.memories.length ? `ما تتذكره من تعاملهم معك: ${rel.memories.slice(-6).map((m) => `${m.kind}${m.note ? ` (${m.note})` : ''}`).join('؛ ')}` : '',
          `قوتك مقارنة بقوتهم كما تقدّرها: ${mine > theirs * 1.4 ? 'أقوى منهم بوضوح' : mine > theirs * 0.8 ? 'متكافئان تقريبًا' : 'أضعف منهم'} (لا تذكر أرقامًا عن جيشك أو خزينتك).`,
          `حروبك الحالية: ${warsOf(state, id).map((w) => w.name).join('، ') || 'لا شيء'}.`,
          `ميولك الحقيقية إن عُرض عليك رسميًا (لا تصرّح بها مباشرة؛ ساوم أو لمّح أو تحفّظ وفق طبعك): ${leanings.join('؛ ')}.`,
          `ما يعرفه هو عنك (لا تكذّب ما هو معلن): ${factionLine(v, known)}`,
          'لا تُلزم نفسك باتفاق في الحديث: الاتفاق لا يقوم إلا إذا أرسل عرضًا رسميًا وقبله ديوانك في نهاية الشهر. إن اتفقتما مبدئيًا فاقترح عليه إرسال العرض الرسمي عبر propose_orders (عرض أو هدية أو سفارة إليك فقط).',
        ].filter(Boolean).join('\n\n'),
        tools: ['find_realm', 'propose_orders', 'remember'],
        allow: (a) => (a.t === 'propose' && a.to === id) || (a.t === 'gift' && a.to === id) || (a.t === 'envoy' && a.target === id),
        maxOut: 800, effort: 'minimal', rounds: 2,
      };
    }
    case 'council':
      return {
        kind: 'council', key: 'council', title: 'المجلس الملكي (اجتماع طارئ)',
        context: [
          `اجتماع طارئ للمجلس الملكي يرأسه ${who}. تكتب محضر الاجتماع: كل وزير حاضر يقول رأيه بإيجاز بحسب طبعه وولائه وتحيّزاته، وقد يختلفون. الوزير الشاغر منصبه لا يتكلم.`,
          ...v.council.map((m) => {
            const c = charById(state, m.minister);
            const a = v.advice.find((x) => x.portfolio === m.portfolio);
            if (!c || !c.alive || m.minister < 0) return `${PORTFOLIO_AR[m.portfolio]}: شاغر`;
            return `${PORTFOLIO_AR[m.portfolio]} (${m.portfolio}) — ${c.name}: ${disposition(c)} رأيه الحالي: ${a ? `${a.title} — ${a.text}` : '—'}`;
          }),
          `موجز المملكة:\n${realmSection(v, 'overview')}`,
          'بعد أقوال الوزراء اكتب خلاصة قصيرة محايدة. إن أراد العاهل أوامر فاقترحها عبر propose_orders. الناتج النهائي JSON حسب المخطط.',
        ].join('\n\n'),
        tools: ['get_report', 'get_world', 'find_province', 'find_realm', 'design_project', 'propose_orders'],
        allow: null, maxOut: 2200, effort: 'low', rounds: 3,
        format: {
          type: 'json_schema', name: 'council_minutes', strict: true,
          schema: {
            type: 'object', additionalProperties: false, required: ['statements', 'summary'],
            properties: {
              statements: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['portfolio', 'stance', 'text'], properties: { portfolio: { type: 'string', enum: [...PORTFOLIOS] }, stance: { type: 'string', enum: ['support', 'oppose', 'caution', 'urgent', 'neutral'] }, text: { type: 'string' } } } },
              summary: { type: 'string' },
            },
          },
        },
      };
    case 'historian':
      return {
        kind: 'historian', key: 'historian', title: 'مؤرخ البلاط',
        context: [
          `أنت مؤرخ بلاط ${who}. تكتب فصلًا قصيرًا (120–220 كلمة) بلغة أدبية عربية رصينة عن أحداث الفترة الأخيرة، من منظور مملكته، اعتمادًا على الوقائع المدونة أدناه فقط، دون اختراع أحداث أو أرقام أو نتائج. اذكر الشدائد والإخفاقات بصدق كما تذكر النجاحات.`,
          `الوقائع المدونة:\n${realmSection(v, 'events')}`,
          `موجز الحال:\n${realmSection(v, 'overview')}`,
        ].join('\n\n'),
        tools: [], allow: null, maxOut: 900, effort: 'minimal', rounds: 1,
      };
    default:
      return { error: 'محاور غير معروف' };
  }
}

/** The shared Saud–Lina meeting: each realm is described only as the OTHER crown already sees it. */
export function summitPersona(state: GameState): PersonaSpec {
  const vS = buildView(state, 'saud', { chronicleLimit: 20 });
  const vL = buildView(state, 'lina', { chronicleLimit: 20 });
  const saudF = state.players.saud.faction;
  const linaF = state.players.lina.faction;
  const saudAsSeenByLina = vL.factions.find((f) => f.id === saudF);
  const linaAsSeenBySaud = vS.factions.find((f) => f.id === linaF);
  const b = vS.bilateral;
  return {
    kind: 'summit', key: 'summit', title: 'المجلس المشترك للتاجين',
    context: [
      `أنت أمين المجلس المشترك بين ${rulerLabel(state, 'saud')} و${rulerLabel(state, 'lina')}. يقرأ كلاهما كل ما تكتب. تلخص المواقف، وتقترح حلولًا مشتركة عادلة، وتذكّر بالالتزامات، وتنبه إلى المخاطر المشتركة. لا تنحاز لأحدهما.`,
      `خصوصية صارمة: لا تذكر عن أي مملكة إلا ما يعرفه الطرف الآخر عنها أصلًا (أدناه) أو ما يكتبه صاحبها بنفسه في هذا المجلس.`,
      `مملكة الملك سعود كما تعرفها الملكة لينا: ${saudAsSeenByLina ? factionLine(vL, saudAsSeenByLina) : '—'}`,
      `مملكة الملكة لينا كما يعرفها الملك سعود: ${linaAsSeenBySaud ? factionLine(vS, linaAsSeenBySaud) : '—'}`,
      `بين التاجين: الرابطة ${b.bond}/100، الثقة ${b.trust}/100؛ المعاهدات: ${b.treaties.map((t: string) => TREATY_AR[t] ?? t).join('، ') || 'لا شيء'}؛ المشاريع: ${b.projects.map((p: any) => p.ar).join('، ') || 'لا شيء'}`,
      `أخبار العالم العامة:\n${worldReport(vS).split('\n').filter((l) => l.startsWith('حروب') || l.startsWith('عناوين')).join('\n')}`,
      'لا تقترح أوامر هنا؛ كل عاهل يصدر أوامره من ديوانه.',
    ].join('\n\n'),
    tools: [], allow: null, maxOut: 900, effort: 'minimal', rounds: 1,
  };
}
