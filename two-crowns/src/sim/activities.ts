// Shared adventures of the two crowns (القصر المشترك): royal visits, journeys,
// hunts, festivals, summits, inaugurations, relief missions, trade caravans,
// gifts and expeditions to ancient ruins.
//
// Every activity is real: it needs both crowns' independent consent (a gift
// excepted), each crown then plays its own part in a shared scene without
// seeing the other's choice, money really leaves the treasuries through the
// ledger, and the outcome — computed from both choices, the state of the two
// realms and the seeded RNG — moves the bond and trust between them, their
// standing, the people who took part, and sometimes provinces and third realms.

import type { Action, ActivityKind, Character, Faction, GameEvent, GameState, Group, Province, Seat, SharedActivity } from './types';
import { ACTIVITY_KINDS, SEATS } from './types';
import type { Rng } from './rng';
import { pay } from './ledger';
import { addEvent, addMemory, charById, clamp, dateStr, gold, isAtWar, nextId, num, otherSeat, popTotal } from './util';
import { foodPrice } from './economy';
import { normalizeAr } from './command';
import { noR, okR, type ExtNarration, type ExtResult } from './ext';

type ActivityAction = Extract<Action, { t: 'activityPropose' | 'activityRespond' | 'activityChoice' }>;

// ------------------------------------------------------------------ catalogue

export const ACTIVITY_INFO: Record<ActivityKind, { ar: string; glyph: string; desc: string; needsPlace: boolean }> = {
  visit: { ar: 'زيارة ملكية', glyph: '🏰', desc: 'يستقبل أحد التاجين الآخر في عاصمته: مأدبة، وحديث، وتفقّد لأحوال المملكة.', needsPlace: false },
  expedition: { ar: 'رحلة استكشاف', glyph: '🧭', desc: 'قافلة ملكية مشتركة تجوب البوادي والطرق البعيدة، قد تعود بمعرفة جديدة أو بلا شيء.', needsPlace: true },
  hunt: { ar: 'رحلة صيد وفروسية', glyph: '🐎', desc: 'خيل وصقور ومطاردة في البرية؛ أيام بلا بلاط ولا رسميات.', needsPlace: true },
  festival: { ar: 'احتفال مشترك', glyph: '🎉', desc: 'عيد عام يحضره التاجان أمام الناس: شعر وسباقات وولائم.', needsPlace: false },
  summit: { ar: 'قمة ملكية', glyph: '🤝', desc: 'لقاء رسمي على طاولة واحدة لحسم ما بين المملكتين.', needsPlace: false },
  inauguration: { ar: 'افتتاح مشترك', glyph: '🏛', desc: 'افتتاح ما بناه التاجان معًا أمام الناس والمسؤولين.', needsPlace: false },
  humanitarian: { ar: 'بعثة إغاثة', glyph: '🌾', desc: 'قوافل حبوب وأطباء إلى إقليم منكوب بالجوع أو الوباء، في المملكتين أو خارجهما.', needsPlace: true },
  trade: { ar: 'قافلة تجارية مشتركة', glyph: '🐪', desc: 'قافلة بين العاصمتين تربط التجار وتؤمّن الطرق.', needsPlace: false },
  gift: { ar: 'هدية ملكية', glyph: '🎁', desc: 'هدية من تاج إلى تاج، تصل عند نهاية الشهر دون حاجة إلى موافقة.', needsPlace: false },
  ruins: { ar: 'رحلة إلى الأطلال', glyph: '🏺', desc: 'زيارة مدينة قديمة مهجورة: نقوش وألغاز، وربما اكتشاف يُذكر.', needsPlace: true },
};

const STATUS_AR: Record<SharedActivity['status'], string> = {
  invited: 'دعوة بانتظار الرد', declined: 'اعتُذر عنها', scheduled: 'في الطريق', scene: 'جارية الآن', done: 'انتهت', cancelled: 'أُلغيت', expired: 'انقضت دون رد',
};

interface Choice { id: string; label: string; desc: string; extra?: number } // extra: share of the base cost this choice adds
type Role = 'host' | 'guest' | 'lead' | 'partner';

/** Each crown's possible part in a scene, by kind and role. */
const CHOICES: Record<ActivityKind, Partial<Record<Role, Choice[]>>> = {
  visit: {
    host: [
      { id: 'lavish', label: 'مأدبة فاخرة', desc: 'استقبال يليق بالتيجان، يكلّف كثيرًا ويُبهر الضيف والناس', extra: 0.6 },
      { id: 'modest', label: 'استقبال متواضع', desc: 'ضيافة كريمة بلا بذخ؛ يرضي أهل الورع ويُبقي المال', extra: -0.3 },
      { id: 'markets', label: 'جولة في الأسواق', desc: 'تأخذ الضيف إلى الأسواق والخانات ليرى التجار ويلتقيهم', extra: 0.1 },
    ],
    guest: [
      { id: 'gift', label: 'هدية ثمينة', desc: 'تحمل إلى مضيفك ما يليق به', extra: 0.4 },
      { id: 'speech', label: 'كلمة أمام البلاط', desc: 'تخاطب أعيان المملكة المضيفة بما يقرّب الشعبين' },
      { id: 'army', label: 'تفقّد الجند', desc: 'تطلب أن ترى جيش المضيف: ثقة عسكرية، وقد يتوجّس الأعيان' },
    ],
  },
  festival: {
    host: [
      { id: 'grand', label: 'عيد عام للناس', desc: 'موائد وزينة في الساحات لكل الناس', extra: 0.5 },
      { id: 'poets', label: 'أمسية شعر وعلم', desc: 'يجتمع الشعراء والعلماء بين يدي التاجين' },
      { id: 'games', label: 'سباق خيل وألعاب', desc: 'فروسية ومبارزات يحبها الجند والأعيان', extra: 0.2 },
    ],
    guest: [
      { id: 'gift', label: 'هدية للمضيف', desc: 'هدية تُعرض أمام الناس', extra: 0.3 },
      { id: 'performers', label: 'فرقة من بلاطك', desc: 'تُحضر منشدين وفرسانًا من مملكتك', extra: 0.3 },
      { id: 'attend', label: 'حضور هادئ', desc: 'تحضر دون صخب ولا كلفة' },
    ],
  },
  hunt: {
    lead: [
      { id: 'bold', label: 'مطاردة جريئة', desc: 'تتقدّم الصيادين في الأرض الوعرة؛ للجرأة ثمن أحيانًا' },
      { id: 'steady', label: 'صيد هادئ', desc: 'صقور ومطاردة متأنية ومتسع للحديث' },
      { id: 'talk', label: 'حديث على ظهور الخيل', desc: 'تجعل الرحلة فرصة لحديث صريح في شؤون الحكم' },
    ],
  },
  expedition: {
    lead: [
      { id: 'maps', label: 'رسم الطرق', desc: 'يدوّن الأدلاء الآبار والطرق؛ ينفع التجار' },
      { id: 'scholars', label: 'اصطحاب العلماء', desc: 'يرافق القافلة علماء يدوّنون ما يرون', extra: 0.2 },
      { id: 'guards', label: 'حراسة قوية', desc: 'حرس أكثر وكلفة أعلى، وخطر أقل', extra: 0.3 },
    ],
  },
  ruins: {
    lead: [
      { id: 'dig', label: 'تنقيب', desc: 'حفر بين الأطلال؛ قد يكشف شيئًا وقد لا يكشف', extra: 0.3 },
      { id: 'study', label: 'دراسة النقوش', desc: 'يقرأ العلماء ما على الحجارة' },
      { id: 'protect', label: 'حماية الموقع', desc: 'تأمر بصون المكان وتكريم من سكنه قديمًا' },
    ],
  },
  summit: {
    lead: [
      { id: 'concede', label: 'تنازل كريم', desc: 'تبدأ بما يطمئن الآخر، ولو على حساب بعض أعيانك' },
      { id: 'firm', label: 'موقف حازم', desc: 'تتمسك بمصالح مملكتك بلا تنازل' },
      { id: 'joint', label: 'اقتراح عمل مشترك', desc: 'تعرض ما يربط المصالح: تجارة وطرق ومشاريع' },
    ],
  },
  humanitarian: {
    lead: [
      { id: 'grain', label: 'قوافل الحبوب', desc: 'أكثر المال يذهب طعامًا للجائعين', extra: 0.2 },
      { id: 'physicians', label: 'الأطباء والأدوية', desc: 'أطباء يقاومون الوباء ويعالجون المرضى', extra: 0.2 },
      { id: 'escort', label: 'حراسة القوافل', desc: 'حرس يضمن وصول الإغاثة ويهدّئ الناس' },
    ],
  },
  trade: {
    lead: [
      { id: 'luxury', label: 'بضائع نفيسة', desc: 'حرير وعطور ونحاس؛ يفرح بها التجار' },
      { id: 'staples', label: 'أقوات وحبوب', desc: 'تجارة في ما يحتاجه الناس كل يوم' },
      { id: 'routes', label: 'تأمين الطرق', desc: 'حرس للطرق والآبار يربط السوقين طويلًا', extra: 0.2 },
    ],
  },
  inauguration: {
    host: [
      { id: 'speech', label: 'خطبة الافتتاح', desc: 'تخاطب الناس عن معنى ما بُني' },
      { id: 'honor', label: 'تكريم البنّائين', desc: 'تكرّم الصنّاع والعمّال الذين أقاموه', extra: 0.2 },
      { id: 'endow', label: 'هبة للمؤسسة', desc: 'تمنحها مالًا يعين على بدايتها', extra: 0.8 },
    ],
    guest: [
      { id: 'speech', label: 'كلمة مشتركة', desc: 'تقف إلى جانب شريكك وتتحدث عن العمل المشترك' },
      { id: 'honor', label: 'تكريم البنّائين', desc: 'تشارك في تكريم من بنوا', extra: 0.2 },
      { id: 'endow', label: 'هبة للمؤسسة', desc: 'تمنحها مالًا يعين على بدايتها', extra: 0.8 },
    ],
  },
  gift: {},
};
CHOICES.hunt.partner = CHOICES.hunt.lead;
CHOICES.expedition.partner = CHOICES.expedition.lead;
CHOICES.ruins.partner = CHOICES.ruins.lead;
CHOICES.summit.partner = CHOICES.summit.lead;
CHOICES.humanitarian.partner = CHOICES.humanitarian.lead;
CHOICES.trade.partner = CHOICES.trade.lead;

const RESERVED: Choice = { id: 'reserved', label: 'حضور متحفظ', desc: 'لم يُحدَّد دور، فكان الحضور رسميًا متحفظًا' };

/** Base cost of a kind, before scale, price level and each crown's means. */
const BASE: Record<ActivityKind, number> = { visit: 140, festival: 170, hunt: 70, expedition: 160, ruins: 110, summit: 60, humanitarian: 220, trade: 110, inauguration: 70, gift: 90 };
/** Who pays what share: 'host' kinds put more of the cost on the host. */
const HOSTED = new Set<ActivityKind>(['visit', 'festival', 'inauguration']);

// ------------------------------------------------------------------ helpers

const fidOf = (state: GameState, seat: Seat) => state.players[seat].faction;
const seatOf = (state: GameState, fid: number): Seat | undefined => SEATS.find((s) => state.players[s].faction === fid);
const titleOf = (state: GameState, seat: Seat) => state.players[seat].title;
const isF = (state: GameState, seat: Seat) => charById(state, state.factions[fidOf(state, seat)].ruler)?.gender === 'f' || seat === 'lina';

function roleOf(a: SharedActivity, seat: Seat): Role {
  if (a.host) return a.host === seat ? 'host' : 'guest';
  return a.by === seat ? 'lead' : 'partner';
}
export function choicesFor(a: Pick<SharedActivity, 'kind' | 'host' | 'by'>, seat: Seat): Choice[] {
  const role = roleOf(a as SharedActivity, seat);
  return CHOICES[a.kind][role] ?? [];
}

function means(f: Faction) {
  return clamp(Math.sqrt(Math.max(200, f.treasury) / 3000), 0.6, 2.5);
}

/** What one crown would pay for its part (before its own choice's extras). */
export function activityCostEstimate(state: GameState, fid: number, kind: ActivityKind, scale: 'modest' | 'grand', role: 'host' | 'guest' | 'lead' | 'partner' | 'giver' = 'lead'): number {
  const f = state.factions[fid];
  if (!f) return 0;
  const base = BASE[kind] * (scale === 'grand' ? 2.8 : 1) * f.priceLevel * means(f);
  const share = kind === 'gift' ? 1 : HOSTED.has(kind) ? (role === 'host' ? 0.65 : 0.35) : 0.5;
  return Math.round(base * share);
}

function groupShift(state: GameState, f: Faction, grp: Group, v: number, months = 6) {
  f.groups[grp].loyalty = clamp(f.groups[grp].loyalty + v, 0, 100);
  const id = 'grp_' + grp;
  const ex = f.modifiers.find((m) => m.id === id && m.until > state.day);
  if (ex) {
    ex.data = { v: clamp((ex.data?.v ?? 0) + v * 0.5, -30, 30) };
    ex.until = Math.max(ex.until, state.day + months * 30);
  } else f.modifiers.push({ id, until: state.day + months * 30, data: { v: v * 0.5 } });
}

function addBio(state: GameState, c: Character | undefined, text: string) {
  if (!c) return;
  c.bio = [...(c.bio ?? []), { day: state.day, text }].slice(-40);
}

function minister(state: GameState, fid: number, office: string) {
  return state.characters.find((c) => c.alive && c.faction === fid && c.office === office && c.imprisonedBy < 0);
}

function crownsAlive(state: GameState) {
  return SEATS.every((s) => !state.players[s].defeated && state.factions[fidOf(state, s)]?.alive);
}

function landOk(state: GameState, p: Province | undefined) {
  return !!p && p.terrain !== 'sea';
}

/** A sensible place when the crown did not name one. */
function defaultPlace(state: GameState, kind: ActivityKind, by: Seat): number | undefined {
  const me = fidOf(state, by);
  const other = fidOf(state, otherSeat(by));
  const capMe = state.factions[me].capital;
  if (kind === 'humanitarian') {
    const need = (p: Province) => (p.famine > 0 ? 2 + p.famine : 0) + p.disease * 30 + p.hungerShare * 4;
    const cands = state.provinces.filter((p) => landOk(state, p) && p.owner >= 0 && need(p) > 0.5);
    cands.sort((x, y) => need(y) - need(x) || x.id - y.id);
    return cands[0]?.id;
  }
  if (kind === 'hunt' || kind === 'expedition' || kind === 'ruins') {
    // the wild between the two realms: a province of either crown bordering the other, else our own outskirts
    const border = state.provinces.filter((p) => p.owner === me && p.neighbors.some((n) => state.provinces[n].owner === other));
    const pool = border.length ? border : state.provinces.filter((p) => p.owner === me);
    const wild = [...pool].sort((x, y) => popTotal(x) - popTotal(y) || x.id - y.id);
    if (kind === 'ruins') return [...pool].sort((x, y) => (y.terrain === 'desert' ? 1 : 0) - (x.terrain === 'desert' ? 1 : 0) || x.id - y.id)[0]?.id;
    return wild[0]?.id ?? capMe;
  }
  if (kind === 'summit') {
    const border = state.provinces.filter((p) => p.owner === me && p.neighbors.some((n) => state.provinces[n].owner === other));
    return border[0]?.id ?? capMe;
  }
  return capMe;
}

function hostFor(state: GameState, kind: ActivityKind, by: Seat, place: number): Seat | null {
  if (!HOSTED.has(kind)) return null;
  const owner = state.provinces[place]?.owner;
  const s = owner !== undefined ? seatOf(state, owner) : undefined;
  return s ?? by;
}

function ev(state: GameState, a: SharedActivity, type: string, data: Record<string, unknown>, opts: { important?: boolean; cinematic?: string; public?: boolean } = {}) {
  const ids = [fidOf(state, 'saud'), fidOf(state, 'lina')];
  const e = addEvent(state, type, ids, opts.public ? 'public' : ids, { activity: a.id, kind: a.kind, by: a.by, host: a.host, place: a.place, scale: a.scale, ...data }, { important: opts.important, cinematic: opts.cinematic });
  if (a.event !== undefined) e.cause = a.event;
  return e;
}

// ------------------------------------------------------------------ actions

export function applyActivityAction(state: GameState, rng: Rng, fid: number, a: ActivityAction, dry: boolean): ExtResult {
  const seat = seatOf(state, fid);
  if (!seat) return noR('المغامرات المشتركة للتاجين فقط');
  if (!crownsAlive(state)) return noR('لم يعد التاجان قائمين معًا');
  const other = otherSeat(seat);
  const otherTitle = titleOf(state, other);
  switch (a.t) {
    case 'activityPropose': {
      if (!(ACTIVITY_KINDS as readonly string[]).includes(a.kind)) return noR('نوع غير معروف من المغامرات المشتركة');
      const kind = a.kind;
      if (kind === 'inauguration') return noR('الافتتاح المشترك يُعقد تلقائيًا حين يكتمل مشروع بناه التاجان معًا');
      const f = state.factions[fid];
      if (f.status === 'exile' && kind !== 'gift' && kind !== 'summit') return noR('البلاط في المنفى لا يستضيف ولا يرتحل');
      const war = isAtWar(state, fid, fidOf(state, other));
      if (war && !['summit', 'gift', 'humanitarian'].includes(kind)) return noR('بين المملكتين حرب: لا زيارات ولا احتفالات، وتبقى القمة والهدية والإغاثة ممكنة');
      const open = state.activities.filter((x) => ['invited', 'scheduled', 'scene'].includes(x.status));
      if (open.length >= 4) return noR('أربع مغامرات قائمة الآن؛ أتمّوا بعضها أولًا');
      if (open.some((x) => x.kind === kind && x.by === seat && x.status === 'invited')) return noR(`دعوة سابقة إلى ${ACTIVITY_INFO[kind].ar} ما زالت تنتظر الرد`);
      let place = a.place;
      if (place !== undefined) {
        const p = state.provinces[place];
        if (!landOk(state, p)) return noR('مكان غير صالح');
        const owner = p.owner;
        const crownLand = owner === fid || owner === fidOf(state, other);
        if (['visit', 'festival', 'hunt', 'summit'].includes(kind) && !crownLand) return noR('هذه المغامرة تقام في أرض أحد التاجين');
      } else place = defaultPlace(state, kind, seat);
      if (place === undefined) return noR(kind === 'humanitarian' ? 'لا إقليم منكوبًا بالجوع أو الوباء الآن' : 'لا مكان مناسب');
      if (kind === 'humanitarian') {
        const p = state.provinces[place];
        if (!(p.famine > 0 || p.disease > 0.01 || p.hungerShare > 0.05)) return noR(`لا جوع ولا وباء في ${p.settlement.name} الآن`);
      }
      const scale = a.scale === 'grand' ? 'grand' : 'modest';
      const host = hostFor(state, kind, seat, place);
      const note = String(a.note ?? '').replace(/[<>{}\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 300);
      const role = kind === 'gift' ? 'giver' : host ? (host === seat ? 'host' : 'guest') : 'lead';
      const est = activityCostEstimate(state, fid, kind, scale, role);
      const where = state.provinces[place].settlement.name;
      const what = kind === 'gift' ? `${ACTIVITY_INFO.gift.ar} إلى ${otherTitle}` : `${ACTIVITY_INFO[kind].ar}${kind === 'trade' ? '' : ` في ${where}`} مع ${otherTitle}`;
      if (dry) return okR(`${what} (${scale === 'grand' ? 'كبيرة' : 'متواضعة'})؛ حصتنا نحو ${gold(est)}${kind === 'gift' ? '' : '، بعد موافقة الطرف الآخر'}`);
      const act: SharedActivity = {
        id: nextId(state), kind, by: seat, host, place, scale, note, status: kind === 'gift' ? 'scheduled' : 'invited', created: state.day, choices: {}, cost: {},
      };
      state.activities.push(act);
      const e = ev(state, act, 'activity.proposed', { note });
      act.event = e.id;
      return okR(kind === 'gift' ? `أُعدّت ${what}؛ تصل عند نهاية الشهر.` : `أُرسلت الدعوة: ${what}.`);
    }
    case 'activityRespond': {
      const act = state.activities.find((x) => x.id === a.id);
      if (!act || act.status !== 'invited') return noR('لا دعوة قائمة بهذا الرقم');
      if (act.by === seat) return noR('لا يجيب التاج على دعوته');
      if (dry) return okR(a.accept ? `قبول ${ACTIVITY_INFO[act.kind].ar}` : `الاعتذار عن ${ACTIVITY_INFO[act.kind].ar}`);
      if (!a.accept) {
        act.status = 'declined';
        act.choices = {};
        ev(state, act, 'activity.declined', { who: seat });
        return okR(`اعتذر ${titleOf(state, seat)} عن ${ACTIVITY_INFO[act.kind].ar}.`);
      }
      act.status = 'scene';
      act.sceneDay = state.day;
      ev(state, act, 'activity.accepted', { who: seat });
      ev(state, act, 'activity.scene', {});
      return okR(`قُبلت الدعوة: ${ACTIVITY_INFO[act.kind].ar}. لكلٍّ من التاجين أن يختار دوره.`);
    }
    case 'activityChoice': {
      const act = state.activities.find((x) => x.id === a.id);
      if (!act) return noR('لا مغامرة بهذا الرقم');
      // a part may be chosen early, with the invitation or the acceptance; it counts only if the adventure happens
      const canPre = act.status === 'invited';
      if (act.status !== 'scene' && !canPre) return noR('لا مشهد مفتوحًا لهذه المغامرة الآن');
      const opts = choicesFor(act, seat);
      const c = opts.find((o) => o.id === a.choice);
      if (!c) return noR('ليس هذا من الأدوار المتاحة في المشهد');
      if (dry) return okR(`دورك في ${ACTIVITY_INFO[act.kind].ar}: ${c.label}`);
      act.choices[seat] = c.id;
      void rng;
      return okR(`اخترت دورك في ${ACTIVITY_INFO[act.kind].ar}: ${c.label}.`);
    }
  }
  return noR('إجراء غير معروف');
}

// ------------------------------------------------------------------ the month

export function activitiesStep(state: GameState, rng: Rng): void {
  if (!state.activities) return;
  const alive = crownsAlive(state);

  // joint creations completed this month are opened by both crowns together
  for (let i = state.events.length - 1; i >= 0 && state.events[i].day >= state.day; i--) {
    const e = state.events[i];
    if (e.day !== state.day || e.type !== 'custom.completed') continue;
    const c = state.customs.find((x) => x.id === e.data.custom);
    if (!c || c.partnerFaction < 0 || !alive) continue;
    if (state.activities.some((x) => x.kind === 'inauguration' && x.note === `custom:${c.id}`)) continue;
    const hostSeat = seatOf(state, c.faction);
    if (!hostSeat) continue;
    const act: SharedActivity = {
      id: nextId(state), kind: 'inauguration', by: hostSeat, host: hostSeat, place: c.spec.location, scale: c.spec.scale === 'small' || c.spec.scale === 'medium' ? 'modest' : 'grand',
      note: `custom:${c.id}`, status: 'scene', created: state.day, sceneDay: state.day, choices: {}, cost: {}, event: e.id,
    };
    state.activities.push(act);
    ev(state, act, 'activity.scene', { custom: c.id, name: c.spec.name });
  }

  for (const act of state.activities) {
    if (!['invited', 'scheduled', 'scene'].includes(act.status)) continue;
    if (!alive) {
      act.status = 'cancelled';
      continue;
    }
    const other = otherSeat(act.by);
    // an AI-controlled crown answers and plays its part itself
    if (act.status === 'invited' && state.players[other].ai) aiRespond(state, rng, act);
    if (act.status === 'invited') {
      if (state.day - act.created >= 60) {
        act.status = 'expired';
        ev(state, act, 'activity.expired', {});
      }
      continue;
    }
    if (act.status === 'scheduled' && act.kind === 'gift') {
      resolveGift(state, rng, act);
      continue;
    }
    if (act.status === 'scene') {
      for (const s of SEATS) if (state.players[s].ai && !act.choices[s]) act.choices[s] = aiChoice(state, rng, act, s);
      const both = SEATS.every((s) => act.choices[s]);
      if (both || (act.sceneDay ?? state.day) < state.day) resolveScene(state, rng, act);
    }
  }
  // keep the record bounded: the album keeps the last 60 finished adventures
  if (state.activities.length > 120) {
    const open = state.activities.filter((x) => ['invited', 'scheduled', 'scene'].includes(x.status));
    const done = state.activities.filter((x) => !['invited', 'scheduled', 'scene'].includes(x.status)).slice(-60);
    state.activities = [...done, ...open].sort((x, y) => x.id - y.id);
  }
}

function aiRespond(state: GameState, rng: Rng, act: SharedActivity) {
  const B = state.bilateral;
  const p = clamp(0.25 + B.bond / 200 + B.trust / 250, 0.1, 0.92);
  if (rng.chance(p)) {
    act.status = 'scene';
    act.sceneDay = state.day;
    ev(state, act, 'activity.accepted', { who: otherSeat(act.by) });
    ev(state, act, 'activity.scene', {});
  } else {
    act.status = 'declined';
    act.choices = {};
    ev(state, act, 'activity.declined', { who: otherSeat(act.by) });
  }
}

function aiChoice(state: GameState, rng: Rng, act: SharedActivity, seat: Seat): string {
  const opts = choicesFor(act, seat);
  if (!opts.length) return RESERVED.id;
  const f = state.factions[fidOf(state, seat)];
  return rng.weighted(opts, (o) => 1 + (o.extra && o.extra > 0 && f.treasury < 800 ? -0.7 : 0) + (o.id === 'concede' ? -0.3 : 0))?.id ?? opts[0].id;
}

interface Pays { due: number; paid: number; ratio: number }

function charge(state: GameState, act: SharedActivity, seat: Seat, choice: string): Pays {
  const fid = fidOf(state, seat);
  const f = state.factions[fid];
  const role = act.kind === 'gift' ? 'giver' : act.host ? (act.host === seat ? 'host' : 'guest') : 'lead';
  const base = activityCostEstimate(state, fid, act.kind, act.scale, role);
  const c = choicesFor(act, seat).find((o) => o.id === choice);
  const due = Math.max(0, Math.round(base * (1 + (c?.extra ?? 0))));
  // a crown never spends more than a fifth of what it has on a shared adventure
  const cap = Math.max(0, f.treasury * 0.2);
  const paid = pay(f, 'activity', Math.min(due, cap));
  act.cost[seat] = Math.round(paid);
  return { due, paid, ratio: due > 0 ? clamp(paid / due, 0, 1) : 1 };
}

interface Fx { bond: number; trust: number; inter: number; prestige: Record<Seat, number>; legit: Record<Seat, number>; groups: { seat: Seat; grp: Group; v: number }[]; lines: string[]; effects: string[]; memorable: boolean; tone: 'good' | 'neutral' | 'bad' }

function zero(): Fx {
  return { bond: 0, trust: 0, inter: 0, prestige: { saud: 0, lina: 0 }, legit: { saud: 0, lina: 0 }, groups: [], lines: [], effects: [], memorable: false, tone: 'good' };
}

function resolveGift(state: GameState, _rng: Rng, act: SharedActivity) {
  const giver = act.by;
  const to = otherSeat(giver);
  const pays = charge(state, act, giver, 'gift');
  const fx = zero();
  const w = pays.ratio;
  fx.bond = (act.scale === 'grand' ? 4 : 2) * w;
  fx.trust = 1 * w;
  fx.prestige[giver] = act.scale === 'grand' ? 0.8 * w : 0.3 * w;
  const what = act.note ? `«${act.note}»` : act.scale === 'grand' ? 'هدية نفيسة' : 'هدية';
  fx.lines.push(pays.ratio < 0.7
    ? `أرسل ${titleOf(state, giver)} إلى ${titleOf(state, to)} ${what}، أصغر مما أُريد لأن الخزينة لم تتسع لها كاملة.`
    : `وصلت إلى ${titleOf(state, to)} ${what} من ${titleOf(state, giver)}.`);
  apply(state, act, fx, pays.ratio >= 0.7 && act.scale === 'grand');
}

function resolveScene(state: GameState, rng: Rng, act: SharedActivity) {
  const seats: Seat[] = ['saud', 'lina'];
  const pick: Record<Seat, string> = { saud: act.choices.saud ?? RESERVED.id, lina: act.choices.lina ?? RESERVED.id };
  act.choices = { ...pick };
  const pays: Record<Seat, Pays> = { saud: charge(state, act, 'saud', pick.saud), lina: charge(state, act, 'lina', pick.lina) };
  const fx = zero();
  const roleSeat = (r: Role) => seats.find((s) => roleOf(act, s) === r)!;
  const t = (s: Seat) => titleOf(state, s);
  const label = (s: Seat) => (choicesFor(act, s).find((o) => o.id === pick[s]) ?? RESERVED).label;
  const fs = (s: Seat) => state.factions[fidOf(state, s)];
  const ratio = Math.min(pays.saud.ratio, pays.lina.ratio);
  const place = state.provinces[act.place];
  const where = place?.settlement.name ?? '';
  const grand = act.scale === 'grand' ? 1.6 : 1;
  const fortune = rng.float(); // the part nobody controls

  for (const s of seats) {
    if (pays[s].ratio < 0.7) fx.lines.push(`لم تتسع خزينة ${t(s)} لكل ما أُريد، فجاء نصيبه أقل من المأمول.`);
    if (pick[s] === RESERVED.id) fx.lines.push(`لم يحدّد ${t(s)} دوره، فكان حضوره رسميًا متحفظًا.`);
  }

  switch (act.kind) {
    case 'visit': {
      const host = roleSeat('host');
      const guest = roleSeat('guest');
      const h = pick[host];
      const g = pick[guest];
      fx.lines.unshift(`${host === 'lina' ? 'استقبلت' : 'استقبل'} ${t(host)} ${t(guest)} في ${where}: ${label(host)}، وكان من ${guest === 'lina' ? 'الضيفة' : 'الضيف'} ${label(guest)}.`);
      fx.bond += 3 * grand;
      fx.trust += 1.5;
      if (h === 'lavish') { fx.prestige[host] += 1.2 * grand; fx.groups.push({ seat: host, grp: 'nobles', v: 2 }); fx.groups.push({ seat: host, grp: 'farmers', v: -1 }); }
      if (h === 'modest') { fx.groups.push({ seat: host, grp: 'clergy', v: 2 }); fx.groups.push({ seat: host, grp: 'farmers', v: 1 }); }
      if (h === 'markets') { fx.inter += 3; fx.groups.push({ seat: host, grp: 'merchants', v: 3 }); fx.groups.push({ seat: guest, grp: 'merchants', v: 2 }); }
      if (g === 'gift') { fx.bond += 2; fx.prestige[guest] += 0.6; }
      if (g === 'speech') { fx.legit[host] += 0.6; fx.prestige[guest] += 0.8; fx.groups.push({ seat: host, grp: 'nobles', v: 1 }); }
      if (g === 'army') { fx.trust += 2.5; fx.groups.push({ seat: host, grp: 'soldiers', v: 2 }); fx.groups.push({ seat: host, grp: 'nobles', v: -2 }); }
      if (h === 'lavish' && g === 'gift') { fx.bond += 3; fx.memorable = true; fx.lines.push('بادل الضيف كرم المضيف بهدية تليق به، فتحدّث الناس عن الزيارة طويلًا.'); }
      if (h === 'markets' && g === 'speech') { fx.inter += 2; fx.lines.push('خطب الضيف في التجار بين الخانات، فعقدوا صفقات بين المملكتين.'); }
      if (h === 'modest' && g === 'army') { fx.trust -= 1; fx.bond -= 1; fx.tone = 'neutral'; fx.lines.push('استغرب بعض الأعيان أن يطلب الضيف رؤية الجيش في زيارة متواضعة، وتهامسوا.'); }
      break;
    }
    case 'festival': {
      const host = roleSeat('host');
      const guest = roleSeat('guest');
      const h = pick[host];
      const g = pick[guest];
      fx.lines.unshift(`${host === 'lina' ? 'أقامت' : 'أقام'} ${t(host)} احتفالًا في ${where} ${guest === 'lina' ? 'حضرته' : 'حضره'} ${t(guest)}: ${label(host)}، ومن ${guest === 'lina' ? 'الضيفة' : 'الضيف'} ${label(guest)}.`);
      fx.bond += 2.5 * grand;
      fx.prestige[host] += 0.8 * grand;
      fx.prestige[guest] += 0.4 * grand;
      if (h === 'grand') { fx.groups.push({ seat: host, grp: 'farmers', v: 3 }); fx.groups.push({ seat: host, grp: 'artisans', v: 2 }); fx.legit[host] += 0.8; }
      if (h === 'poets') { fx.groups.push({ seat: host, grp: 'scholars', v: 3 }); fx.prestige[host] += 0.6; }
      if (h === 'games') { fx.groups.push({ seat: host, grp: 'soldiers', v: 3 }); fx.groups.push({ seat: host, grp: 'nobles', v: 2 }); }
      if (g === 'performers') { fx.prestige[guest] += 0.8; fx.bond += 1.5; }
      if (g === 'gift') fx.bond += 1.5;
      if ((h === 'grand' && g === 'performers') || (h === 'games' && g === 'performers')) { fx.memorable = true; fx.bond += 2; fx.lines.push('امتزج فرسان المملكتين ومنشدوهما في الساحة، فصار العيد حديث الأمصار.'); }
      if (h === 'poets' && g === 'gift') fx.lines.push('قُرئت في الأمسية قصيدة في وصف الهدية، وحفظها الناس.');
      break;
    }
    case 'hunt': {
      fx.lines.unshift(`خرج التاجان إلى الصيد في ${where}، فكان دور ${t('saud')}: ${label('saud')}، ودور ${t('lina')}: ${label('lina')}.`);
      fx.bond += 3 * grand;
      for (const s of seats) {
        if (pick[s] === 'bold') {
          fx.prestige[s] += 0.8;
          fx.groups.push({ seat: s, grp: 'soldiers', v: 2 });
          if (fortune < 0.12) {
            const r = charById(state, fs(s).ruler);
            if (r) r.health = clamp(r.health - 0.05, 0.05, 1);
            fx.tone = 'neutral';
            fx.lines.push(`كبا جواد ${t(s)} في الأرض الوعرة فأصيب إصابة خفيفة، وعاد الموكب أبطأ مما خرج.`);
            fx.effects.push(`إصابة خفيفة لـ${t(s)}`);
          }
        }
        if (pick[s] === 'talk') fx.trust += 2;
        if (pick[s] === 'steady') fx.bond += 1;
      }
      if (pick.saud === 'talk' && pick.lina === 'talk') { fx.trust += 2; fx.memorable = true; fx.lines.push('امتد الحديث على ظهور الخيل حتى الغروب، وعاد التاجان بتفاهم أوضح في شؤون الحكم.'); }
      if (pick.saud === 'bold' && pick.lina === 'bold' && fortune >= 0.12) { fx.memorable = true; fx.lines.push('تسابق التاجان خلف الطريدة حتى أعيت الخيل؛ وصار للصيد حكاية تُروى.'); }
      for (const s of seats) {
        const m = minister(state, fidOf(state, s), 'military');
        if (m) addMemory(m, state.day, 'hunt', 3, 0.3);
      }
      break;
    }
    case 'expedition':
    case 'ruins': {
      const lit = place ? place.literacy : 0.1;
      const scholarsBonus = seats.filter((s) => pick[s] === 'scholars' || pick[s] === 'study' || pick[s] === 'dig').length * 0.12;
      const guarded = seats.some((s) => pick[s] === 'guards' || pick[s] === 'protect');
      const chance = clamp(0.15 + lit * 0.6 + scholarsBonus + (act.scale === 'grand' ? 0.1 : 0), 0.08, 0.75) * ratio;
      const mishap = !guarded && fortune > 0.9;
      fx.lines.unshift(act.kind === 'ruins'
        ? `زار التاجان الأطلال قرب ${where}، فكان دور ${t('saud')}: ${label('saud')}، ودور ${t('lina')}: ${label('lina')}.`
        : `انطلقت قافلة التاجين في رحلة استكشاف من ${where}، فكان دور ${t('saud')}: ${label('saud')}، ودور ${t('lina')}: ${label('lina')}.`);
      fx.bond += 2;
      fx.trust += 1;
      if (seats.some((s) => pick[s] === 'maps')) { fx.inter += 2; for (const s of seats) fx.groups.push({ seat: s, grp: 'merchants', v: 2 }); fx.effects.push('خرائط للطرق والآبار'); }
      if (guarded) for (const s of seats) if (pick[s] === 'protect') fx.groups.push({ seat: s, grp: 'clergy', v: 2 });
      if (mishap) {
        fx.tone = 'bad';
        fx.lines.push('ضلّت القافلة طريقها أيامًا وفقدت بعض رجالها ودوابها قبل أن تعود.');
        fx.bond -= 1;
      } else if (rng.chance(chance)) {
        fx.memorable = true;
        for (const s of seats) { fx.prestige[s] += 1.5 * grand; fx.groups.push({ seat: s, grp: 'scholars', v: 3 }); }
        const finder = state.characters.filter((c) => c.alive && (c.faction === fidOf(state, 'saud') || c.faction === fidOf(state, 'lina')) && c.imprisonedBy < 0 && (c.role === 'scholar' || c.stats.int >= 12)).sort((x, y) => y.stats.int - x.stats.int || x.id - y.id)[0];
        const what = act.kind === 'ruins' ? 'نقشًا قديمًا يذكر ملوكًا نسيهم الناس' : 'بئرًا مهجورة على طريق قديم يختصر المسافة بين المملكتين';
        fx.lines.push(`وعادت القافلة باكتشاف: ${what}${finder ? `، وكان لـ${finder.name} الفضل في فهمه` : ''}.`);
        fx.effects.push('اكتشاف يُذكر');
        if (finder) { addBio(state, finder, `شارك في ${act.kind === 'ruins' ? 'رحلة التاجين إلى الأطلال' : 'رحلة استكشاف التاجين'} وكشف ${what}.`); finder.reputation = clamp(finder.reputation + 4, 0, 100); }
        if (act.kind === 'expedition') fx.inter += 2;
      } else fx.lines.push('لم تكشف الرحلة شيئًا يُذكر، لكن أيامها بقيت في ذاكرة من شاركوا.');
      break;
    }
    case 'summit': {
      fx.lines.unshift(`التقى التاجان في قمة في ${where}، فكان دور ${t('saud')}: ${label('saud')}، ودور ${t('lina')}: ${label('lina')}.`);
      const s0 = pick.saud;
      const s1 = pick.lina;
      if (s0 === 'concede' && s1 === 'concede') { fx.trust += 6; fx.bond += 3; fx.memorable = true; fx.lines.push('بدأ كلٌّ منهما بما يطمئن الآخر، فخرجت القمة بثقة لم تعرفها المملكتان من قبل.'); }
      else if (s0 === 'firm' && s1 === 'firm') { fx.trust -= 3; fx.tone = 'bad'; for (const s of seats) fx.prestige[s] += 0.4; fx.lines.push('تمسّك كلٌّ منهما بموقفه، فانفضّت القمة بلا اتفاق، وعاد كلٌّ إلى بلاطه وفي نفسه شيء.'); }
      else if ((s0 === 'concede' && s1 === 'firm') || (s0 === 'firm' && s1 === 'concede')) {
        const soft = s0 === 'concede' ? 'saud' : 'lina';
        const hard = otherSeat(soft);
        fx.trust += 2; fx.prestige[hard] += 0.8;
        fx.groups.push({ seat: soft, grp: 'nobles', v: -3 });
        fx.tone = 'neutral';
        fx.lines.push(`تنازل ${t(soft)} وثبت ${t(hard)}، فكسب الثاني ما أراد، وتذمّر أعيان الأول.`);
      } else { fx.trust += 3; fx.inter += 1; }
      if (s0 === 'joint' || s1 === 'joint') { fx.inter += s0 === s1 ? 5 : 3; for (const s of seats) fx.groups.push({ seat: s, grp: 'merchants', v: 2 }); }
      if (s0 === 'joint' && s1 === 'joint') { fx.memorable = true; fx.lines.push('اتفق التاجان على مدّ الطرق وربط الأسواق، وخرج التجار من القمة رابحين.'); }
      for (const s of seats) {
        const m = minister(state, fidOf(state, s), 'foreign');
        if (m) addMemory(m, state.day, 'summit', fx.trust > 0 ? 3 : -2, 0.3);
      }
      break;
    }
    case 'humanitarian': {
      const p = place;
      const owner = p?.owner ?? -1;
      const ownerSeat = seatOf(state, owner);
      const spent = pays.saud.paid + pays.lina.paid;
      const grain = seats.filter((s) => pick[s] === 'grain').length;
      const doctors = seats.filter((s) => pick[s] === 'physicians').length;
      const escort = seats.some((s) => pick[s] === 'escort');
      const lossShare = escort ? 0.05 : 0.1 + fortune * 0.25;
      fx.lines.unshift(`حملت بعثة التاجين الإغاثة إلى ${where}، فكان دور ${t('saud')}: ${label('saud')}، ودور ${t('lina')}: ${label('lina')}.`);
      if (p) {
        // the money buys real grain at the market price of the stricken land
        const buyer = owner >= 0 ? state.factions[owner] : fs(act.by);
        const price = foodPrice(state, buyer) * 1.2;
        const foodShare = 0.45 + grain * 0.2;
        const rations = Math.max(0, (spent * foodShare * (1 - lossShare)) / Math.max(0.01, price));
        p.food += rations;
        p.unrest = clamp(p.unrest - (4 + grain * 2 + (escort ? 3 : 0)) * ratio, 0, 100);
        if (doctors && p.disease > 0) p.disease = clamp(p.disease * (1 - 0.18 * doctors * ratio), 0, 1);
        fx.effects.push(`نحو ${num(rations)} حصة طعام وصلت`);
        if (doctors) fx.effects.push('أطباء قاوموا الوباء');
        if (lossShare > 0.2) fx.lines.push('نهب قطّاع الطرق جزءًا من القافلة قبل أن تصل.');
        if (owner >= 0 && !ownerSeat) {
          // a third realm remembers who came when it was hungry
          for (const s of seats) {
            const rel = state.factions[owner].relations[fidOf(state, s)];
            if (rel) { rel.opinion = clamp(rel.opinion + 6 * ratio, -100, 100); addMemory(rel, state.day, 'relief', 6, 0.15); }
            fx.prestige[s] += 1;
          }
          fx.effects.push(`امتنان ${state.factions[owner].name}`);
        } else if (ownerSeat) {
          fx.legit[ownerSeat] += 1;
          fx.groups.push({ seat: ownerSeat, grp: 'farmers', v: 3 });
          if (ownerSeat !== act.by || seats.some((s) => s !== ownerSeat && pays[s].paid > 0)) fx.bond += 3;
        }
      }
      fx.trust += 2;
      fx.bond += 1.5;
      if (grain && doctors) { fx.memorable = true; fx.lines.push('حمل أحد التاجين القمح وحمل الآخر الأطباء، فخفّ الجوع والمرض معًا.'); }
      break;
    }
    case 'trade': {
      fx.lines.unshift(`سارت قافلة التاجين بين العاصمتين، فكان دور ${t('saud')}: ${label('saud')}، ودور ${t('lina')}: ${label('lina')}.`);
      fx.inter += 3 * grand;
      for (const s of seats) {
        if (pick[s] === 'luxury') { fx.groups.push({ seat: s, grp: 'merchants', v: 3 }); fs(s).merchantConfidence = clamp(fs(s).merchantConfidence + 2 * ratio, 0, 100); }
        if (pick[s] === 'staples') { fx.groups.push({ seat: s, grp: 'farmers', v: 2 }); fx.groups.push({ seat: s, grp: 'artisans', v: 1 }); }
        if (pick[s] === 'routes') { fx.inter += 2; fx.trust += 1; }
      }
      if (pick.saud === 'routes' && pick.lina === 'routes') { fx.memorable = true; fx.inter += 2; fx.lines.push('أمّن التاجان الطريق بالحرس والآبار، فصارت القوافل تمر آمنة.'); }
      if (fortune > 0.88 && !seats.some((s) => pick[s] === 'routes')) { fx.tone = 'neutral'; fx.inter -= 2; fx.lines.push('اعترض اللصوص القافلة في منتصف الطريق، فعادت بنصف ما حملت.'); }
      fx.bond += 1;
      break;
    }
    case 'inauguration': {
      const custom = state.customs.find((c) => `custom:${c.id}` === act.note);
      const name = custom?.spec.name ?? 'ما بُني';
      fx.lines.unshift(`افتتح التاجان «${name}» في ${where}، فكان دور ${t('saud')}: ${label('saud')}، ودور ${t('lina')}: ${label('lina')}.`);
      fx.bond += 3;
      fx.trust += 2;
      for (const s of seats) {
        fx.prestige[s] += 1 * grand;
        if (pick[s] === 'speech') fx.legit[s] += 0.8;
        if (pick[s] === 'honor') fx.groups.push({ seat: s, grp: 'artisans', v: 3 });
        if (pick[s] === 'endow' && custom) {
          custom.efficiency = clamp(custom.efficiency + 0.04 * pays[s].ratio, 0, 1);
          fx.effects.push(`هبة من ${t(s)} رفعت كفاءة «${name}»`);
        }
      }
      if (pick.saud === pick.lina && pick.saud !== RESERVED.id) { fx.memorable = true; fx.lines.push('وقف التاجان معًا أمام الناس بكلمة واحدة، فبدا العمل المشترك أكبر من حجارته.'); }
      if (custom) custom.history.push({ day: state.day, text: 'افتتحه التاجان معًا.' });
      break;
    }
    case 'gift':
      break;
  }

  // what could not be paid shrinks what could be achieved
  fx.bond *= 0.4 + 0.6 * ratio;
  fx.inter *= 0.4 + 0.6 * ratio;
  apply(state, act, fx, fx.memorable || act.scale === 'grand');
}

function apply(state: GameState, act: SharedActivity, fx: Fx, memorable: boolean) {
  const B = state.bilateral;
  B.bond = clamp(B.bond + fx.bond, 0, 100);
  B.trust = clamp(B.trust + fx.trust, 0, 100);
  B.interdependence = clamp(B.interdependence + fx.inter, 0, 100);
  for (const s of SEATS) {
    const f = state.factions[fidOf(state, s)];
    f.prestige = clamp(f.prestige + fx.prestige[s], 0, 100);
    f.legitimacy = clamp(f.legitimacy + fx.legit[s], 0, 100);
  }
  for (const g of fx.groups) groupShift(state, state.factions[fidOf(state, g.seat)], g.grp, g.v);
  // the people who stood beside the crowns remember the day
  for (const s of SEATS) {
    const fm = minister(state, fidOf(state, s), 'foreign');
    if (fm && act.kind !== 'summit') addMemory(fm, state.day, 'shared', 2, 0.3);
  }
  const effects = [...fx.effects];
  if (Math.abs(fx.bond) >= 0.5) effects.push(`المودّة بين التاجين ${fx.bond > 0 ? '+' : '−'}${num(Math.abs(fx.bond))}`);
  if (Math.abs(fx.trust) >= 0.5) effects.push(`الثقة ${fx.trust > 0 ? '+' : '−'}${num(Math.abs(fx.trust))}`);
  if (Math.abs(fx.inter) >= 0.5) effects.push(`الترابط الاقتصادي ${fx.inter > 0 ? '+' : '−'}${num(Math.abs(fx.inter))}`);
  for (const s of SEATS) if (fx.prestige[s] >= 0.5) effects.push(`هيبة ${state.players[s].title} +${num(fx.prestige[s])}`);
  const spent = (act.cost.saud ?? 0) + (act.cost.lina ?? 0);
  if (spent > 0) effects.push(`الكلفة ${gold(spent)}`);
  const text = fx.lines.join(' ');
  act.outcome = { text, effects, tone: fx.tone };
  act.status = 'done';
  B.moments.push({ day: state.day, kind: `activity.${act.kind}`, text });
  if (B.moments.length > 200) B.moments.shift();
  B.lastMomentDay = state.day;
  const publicKinds = new Set<ActivityKind>(['visit', 'festival', 'inauguration', 'humanitarian']);
  ev(state, act, 'activity.done', { text, effects, tone: fx.tone, choices: act.choices, cost: act.cost }, { important: memorable, cinematic: memorable ? 'activity' : undefined, public: publicKinds.has(act.kind) });
  // festivals and visits are seen by the world: neighbours note the friendship of the two crowns
  if (publicKinds.has(act.kind) && memorable) {
    for (const f of state.factions) {
      if (!f.alive || SEATS.some((s) => fidOf(state, s) === f.id)) continue;
      for (const s of SEATS) {
        const rel = f.relations[fidOf(state, s)];
        if (rel) rel.opinion = clamp(rel.opinion + 0.5, -100, 100);
      }
    }
  }
}

// ------------------------------------------------------------------ reading the decree

const KIND_WORDS: [ActivityKind, RegExp][] = [
  ['inauguration', /(افتتاح|تدشين|نفتتح|افتتح|ندشن)/],
  ['humanitarian', /(اغاثه|معونه|انساني|منكوب|المنكوبين|الجياع|الجوعي|نغيث|اغيث|المرضي)/],
  ['ruins', /(اثار|الاثار|اطلال|الاطلال|مدينه قديمه|المدينه القديمه|كنز|لغز|نقوش)/],
  ['trade', /(قافله|القافله|تجاره مشترك|بعثه تجاريه|سوق مشترك)/],
  ['hunt', /(صيد|نصيد|قنص|خيل|الخيل|فروسيه|خيول|صقور|الصقور)/],
  ['festival', /(مهرجان|احتفال|نحتفل|عيد|حفل|حفله)/],
  ['summit', /(قمه|لقاء رسمي|اجتماع|نجتمع|مفاوضات)/],
  ['gift', /(هديه|اهدي|نهدي|اهدا|هدايا)/],
  ['expedition', /(رحله|استكشاف|بعثه|مغامره|نستكشف|جوله)/],
  ['visit', /(زياره|تزور|يزور|ازور|نزور|دعوه|استضافه|استضيف|نستضيف|ضيافه|تشرفنا|تجي|يجي)/],
];
const TOGETHER = /(لينا|سعود|الملكه|الملك|التاج الاخر|معا|مع بعض|سوا|سويا|كلانا|نحن الاثنين|انا و)/;

/** A ruler's words about doing something with (or for) the other crown, read as a proposal. */
export function activityFromText(state: GameState, seat: Seat, text: string): { kind: ActivityKind; place?: number; scale: 'modest' | 'grand'; note: string } | null {
  const t = normalizeAr(String(text ?? '')).toLowerCase();
  if (!t) return null;
  if (!TOGETHER.test(t)) return null;
  const hit = KIND_WORDS.find(([, re]) => re.test(t));
  if (!hit) return null;
  const kind = hit[0];
  const grand = /(كبير|عظيم|فخم|فاخر|ضخم|ملكي كبير|بذخ)/.test(t) ? 'grand' : 'modest';
  let place: number | undefined;
  const me = fidOf(state, seat);
  const other = fidOf(state, otherSeat(seat));
  if (kind === 'visit') {
    // «أزور لينا / أزور عاصمتها» = we go there; otherwise she is invited to us
    const iGo = /(ازور|نزور|اروح|نروح|اسافر|نسافر)/.test(t) && !/(تزور|يزور|تجي|يجي|دعوه|استضيف|نستضيف)/.test(t);
    place = state.factions[iGo ? other : me]?.capital;
  }
  // a named town or province of either crown
  for (const p of state.provinces) {
    if (p.owner !== me && p.owner !== other && kind !== 'humanitarian' && kind !== 'ruins' && kind !== 'expedition') continue;
    const names = [p.settlement.name, p.name].map((x) => normalizeAr(x).replace(/^ال/, '')).filter((x) => x.length >= 3);
    if (names.some((n) => t.includes(n))) { place = p.id; break; }
  }
  const note = String(text).replace(/[<>{}\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 300);
  return { kind, place, scale: grand, note };
}

// ------------------------------------------------------------------ view

export function activitiesView(state: GameState, seat: Seat): any[] {
  if (!state.activities) return [];
  const other = otherSeat(seat);
  const queued = (s: Seat, id: number, t: string) => state.players[s].orders.find((o) => o.action.t === t && (o.action as any).id === id);
  const open = state.activities.filter((a) => ['invited', 'scheduled', 'scene'].includes(a.status));
  const done = state.activities.filter((a) => !['invited', 'scheduled', 'scene'].includes(a.status)).slice(-30);
  return [...open, ...done]
    .sort((x, y) => y.id - x.id)
    .map((a) => {
      const info = ACTIVITY_INFO[a.kind];
      const role = a.kind === 'gift' ? (a.by === seat ? 'giver' : 'partner') : a.host ? (a.host === seat ? 'host' : 'guest') : a.by === seat ? 'lead' : 'partner';
      const myQueuedChoice = queued(seat, a.id, 'activityChoice');
      const myChoiceId = a.status === 'done' ? a.choices[seat] : ((myQueuedChoice?.action as any)?.choice ?? a.choices[seat]);
      const opts = choicesFor(a, seat);
      const inScene = a.status === 'scene' || a.status === 'invited';
      return {
        id: a.id, kind: a.kind, kindAr: info.ar, glyph: info.glyph, by: a.by, byTitle: state.players[a.by].title, host: a.host, place: a.place,
        town: state.provinces[a.place]?.settlement.name ?? '', scale: a.scale, status: a.status, statusAr: STATUS_AR[a.status],
        mine: a.by === seat,
        needsMyResponse: a.status === 'invited' && a.by !== seat && !queued(seat, a.id, 'activityRespond'),
        needsMyChoice: a.status === 'scene' && !myChoiceId,
        options: inScene ? opts.map((o) => ({ id: o.id, label: o.label, desc: o.desc })) : [],
        myChoice: myChoiceId ? (opts.find((o) => o.id === myChoiceId)?.label ?? (myChoiceId === RESERVED.id ? RESERVED.label : myChoiceId)) : null,
        myChoiceId: myChoiceId ?? null,
        // whether the other crown has chosen its part — never which part, until the scene is over
        otherChose: a.status === 'done' ? true : !!(a.choices[other] || queued(other, a.id, 'activityChoice')),
        otherChoice: a.status === 'done' ? (choicesFor(a, other).find((o) => o.id === a.choices[other])?.label ?? RESERVED.label) : null,
        role,
        costMe: a.status === 'done' ? (a.cost[seat] ?? 0) : a.kind === 'gift' && a.by !== seat ? 0 : activityCostEstimate(state, fidOf(state, seat), a.kind, a.scale, role as any),
        outcome: a.status === 'done' ? a.outcome ?? null : null,
        date: dateStr(state, a.created),
        sceneDate: a.sceneDay !== undefined ? dateStr(state, a.sceneDay) : null,
        note: a.kind === 'inauguration' ? (state.customs.find((c) => `custom:${c.id}` === a.note)?.spec.name ?? '') : a.note,
      };
    });
}

// ------------------------------------------------------------------ narration

export function narrateActivity(state: GameState, e: GameEvent, _viewer: number): ExtNarration | null {
  if (!e.type.startsWith('activity.')) return null;
  const d = e.data;
  const kind = d.kind as ActivityKind;
  const info = ACTIVITY_INFO[kind];
  if (!info) return null;
  const by: Seat = d.by;
  const t = (s: Seat) => state.players[s]?.title ?? '';
  const other = otherSeat(by);
  const where = state.provinces[d.place]?.settlement.name ?? '';
  const fem = (s: Seat) => isF(state, s);
  switch (e.type) {
    case 'activity.proposed':
      if (kind === 'gift') return { text: `${fem(by) ? 'أعدّت' : 'أعدّ'} ${t(by)} ${info.ar} إلى ${t(other)}.`, tone: 'good' };
      return { text: `${fem(by) ? 'دعت' : 'دعا'} ${t(by)} ${t(other)} إلى ${info.ar}${kind === 'trade' ? '' : ` في ${where}`}${d.note ? `: «${d.note}»` : ''}.`, tone: 'neutral' };
    case 'activity.accepted':
      return { text: `${fem(d.who) ? 'قبلت' : 'قبل'} ${t(d.who)} الدعوة إلى ${info.ar}.`, tone: 'good' };
    case 'activity.declined':
      return { text: `${fem(d.who) ? 'اعتذرت' : 'اعتذر'} ${t(d.who)} عن ${info.ar}.`, tone: 'neutral' };
    case 'activity.expired':
      return { text: `انقضت الدعوة إلى ${info.ar} دون رد.`, tone: 'neutral' };
    case 'activity.scene':
      return kind === 'inauguration'
        ? { text: `اكتمل «${d.name ?? ''}» الذي بناه التاجان معًا، وحان افتتاحه المشترك في ${where}.`, tone: 'good', headline: `التاجان يفتتحان «${d.name ?? ''}»` }
        : { text: `انطلق المشهد المشترك: ${info.ar}${kind === 'trade' ? '' : ` في ${where}`}؛ لكلٍّ من التاجين أن يختار دوره.`, tone: 'good' };
    case 'activity.done':
      return { text: String(d.text ?? `انتهت ${info.ar}.`), tone: d.tone === 'bad' ? 'bad' : d.tone === 'neutral' ? 'neutral' : 'good', headline: e.important ? `${info.ar}: يوم يُذكر بين التاجين` : null };
  }
  return null;
}
