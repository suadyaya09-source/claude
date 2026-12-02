// The living story. Nothing here invents events: it only connects and ranks
// what the simulation produced.
//
//  - Arcs: every new event touching the two crowns is attached to the story
//    threads it belongs to (an institution's life, a war, a person's career, a
//    plot, a broken promise, the bond between the crowns). An event's cause is
//    the previous event of its arc, so every chain is made of real events.
//  - Biographies: notable people accumulate milestones from real events.
//  - Chapters: a monthly chapter for each crown, built from the events that
//    crown may see, ranked by importance, with consequences of earlier deeds.

import type { Arc, GameEvent, GameState, Seat } from './types';
import { narrate, type Narrated } from './narrative';
import { addBio } from './custom';
import { dateStr, monthOf, yearOf } from './util';
import { MONTH_NAMES } from './constants';

const CHAR_FIELDS = ['char', 'leader', 'target', 'rival', 'usurper', 'cmdA', 'cmdD'] as const;
const TERMINAL = new Set(['war.ended', 'peace', 'custom.collapsed', 'custom.abandoned', 'custom.destroyed', 'custom.closed', 'custom.sold', 'custom.declined', 'char.death', 'execution', 'coup.failed', 'coup.success']);
const MAX_ARCS = 300;

function humanFactions(state: GameState) {
  return new Set([state.players.saud.faction, state.players.lina.faction]);
}

function notable(state: GameState, id: number, humans: Set<number>): boolean {
  const c = state.characters[id];
  if (!c) return false;
  if (!humans.has(c.faction)) return false;
  return !!c.origin || (c.bio?.length ?? 0) >= 2 || !!c.office || c.role === 'heir' || c.role === 'ruler' || c.role === 'commander';
}

interface ArcKey {
  key: string;
  kind: Arc['kind'];
  title: string;
}

function arcKeys(state: GameState, ev: GameEvent, humans: Set<number>): ArcKey[] {
  const d = ev.data ?? {};
  const out: ArcKey[] = [];
  if (typeof d.custom === 'number') out.push({ key: `custom:${d.custom}`, kind: 'institution', title: `«${d.name ?? state.customs.find((c) => c.id === d.custom)?.spec.name ?? ''}»` });
  if (typeof d.war === 'number' && (ev.type.startsWith('war.') || ev.type === 'peace' || ev.type === 'coalition')) {
    const w = state.wars.find((x) => x.id === d.war);
    out.push({ key: `war:${d.war}`, kind: 'war', title: d.name ?? w?.name ?? 'حرب' });
  }
  if (typeof d.plot === 'number') out.push({ key: `plot:${d.plot}`, kind: 'plot', title: 'مؤامرة في البلاط' });
  if (ev.type === 'promise.broken' && typeof d.char === 'number') out.push({ key: `promise:${d.char}`, kind: 'promise', title: `وعد ${state.characters[d.char]?.name ?? ''}` });
  for (const f of CHAR_FIELDS) {
    const id = d[f];
    if (typeof id === 'number' && id >= 0 && notable(state, id, humans)) out.push({ key: `char:${id}`, kind: 'character', title: state.characters[id].name });
  }
  if (ev.type.startsWith('bilateral.') || ev.type.startsWith('summit') || ev.type === 'custom.joined' || ev.type.startsWith('union') || ev.type.startsWith('federation')) out.push({ key: 'bond:crowns', kind: 'bond', title: 'بين التاجين' });
  return out;
}

/** Attach this turn's new events to their arcs, link causes, and write biographies. */
export function storyStep(state: GameState, fromIndex: number) {
  state.arcs ??= [];
  const humans = humanFactions(state);
  const byKey = new Map(state.arcs.map((a) => [a.key, a]));
  for (let i = fromIndex; i < state.events.length; i++) {
    const ev = state.events[i];
    if (ev.type === 'order.result') continue;
    if (!ev.factions.some((f) => humans.has(f))) continue;
    for (const k of arcKeys(state, ev, humans)) {
      let arc = byKey.get(k.key);
      if (!arc) {
        arc = { id: state.nextId++, key: k.key, kind: k.kind, title: k.title, factions: [...new Set(ev.factions)], events: [], opened: ev.day, updated: ev.day, open: true };
        state.arcs.push(arc);
        byKey.set(k.key, arc);
      }
      const prev = arc.events[arc.events.length - 1];
      if (ev.cause === undefined && prev !== undefined && prev !== ev.id) ev.cause = prev;
      ev.arc ??= arc.id;
      if (arc.events[arc.events.length - 1] !== ev.id) arc.events.push(ev.id);
      if (arc.events.length > 30) arc.events.splice(0, arc.events.length - 30);
      for (const f of ev.factions) if (!arc.factions.includes(f)) arc.factions.push(f);
      arc.updated = ev.day;
      arc.title = k.title || arc.title;
      if (TERMINAL.has(ev.type) && (k.kind !== 'character' || ev.type === 'char.death' || ev.type === 'execution')) arc.open = false;
    }
    writeBio(state, ev, humans);
  }
  if (state.arcs.length > MAX_ARCS) {
    const closed = state.arcs.filter((a) => !a.open).sort((a, b) => a.updated - b.updated);
    const drop = new Set(closed.slice(0, state.arcs.length - MAX_ARCS).map((a) => a.id));
    state.arcs = state.arcs.filter((a) => !drop.has(a.id));
  }
}

function writeBio(state: GameState, ev: GameEvent, humans: Set<number>) {
  const d = ev.data ?? {};
  const place = (p: number) => state.provinces[p]?.settlement.name ?? '';
  const mine = (id: number) => typeof id === 'number' && id >= 0 && humans.has(state.characters[id]?.faction);
  switch (ev.type) {
    case 'battle':
      for (const [k, side] of [['cmdA', d.att], ['cmdD', d.def]] as const) {
        const id = d[k];
        if (!mine(id)) continue;
        addBio(state, id, d.winner === side ? `انتصر في معركة ${place(d.prov)}.` : `هُزم في معركة ${place(d.prov)}.`, ev.id);
        const c = state.characters[id];
        if (c && d.winner === side) c.reputation = Math.min(100, c.reputation + (d.decisive ? 4 : 2));
      }
      return;
    case 'char.death':
      if (mine(d.char)) addBio(state, d.char, `توفي${d.cause ? ` (${d.cause === 'battle' ? 'في القتال' : d.cause === 'old age' ? 'بعد عمر طويل' : d.cause})` : ''}.`, ev.id);
      return;
    case 'execution':
      if (mine(d.char)) addBio(state, d.char, 'أُعدم بأمر العرش.', ev.id);
      return;
    case 'plot.discovered':
      if (mine(d.leader)) addBio(state, d.leader, 'كُشف أنه يقود مؤامرة.', ev.id);
      return;
    case 'coup.success':
      if (mine(d.leader)) addBio(state, d.leader, 'استولى على العرش بانقلاب.', ev.id);
      return;
    case 'coup.failed':
      if (mine(d.leader)) addBio(state, d.leader, 'فشل انقلابه.', ev.id);
      return;
    case 'investigation':
      if (mine(d.char)) addBio(state, d.char, 'خضع لتحقيق سري بأمر العرش.', ev.id);
      return;
    case 'promise.broken':
      if (mine(d.char)) addBio(state, d.char, 'نقض العرش وعده له، ولم ينسَ.', ev.id);
      return;
    case 'succession':
      if (mine(d.ruler)) addBio(state, d.ruler, 'اعتلى العرش.', ev.id);
      return;
  }
}

// ------------------------------------------------------------------ chapters

export interface ChapterItem {
  id: number;
  text: string;
  tone: Narrated['tone'];
  date: string;
  /** why this happened: the earlier event it follows from, when it is older than this month */
  because?: { date: string; text: string };
  arc?: string;
}
export interface Chapter {
  turn: number;
  number: number;
  fromDay: number;
  toDay: number;
  date: string;
  title: string;
  intensity: 'calm' | 'notable' | 'tense' | 'crisis' | 'war';
  sections: { key: string; heading: string; items: ChapterItem[] }[];
  figures: { treasury: number; net: number; army: number; stability: number; foodMonths: number };
  arcs: { id: number; title: string; kind: Arc['kind'] }[];
  reconstructed?: boolean;
}

const SECTION_ORDER: [string, string][] = [
  ['urgent', 'العاجل'],
  ['consequences', 'عواقب ما مضى'],
  ['realm', 'في المملكة'],
  ['creations', 'المشاريع والمؤسسات'],
  ['people', 'رجال البلاط'],
  ['crowns', 'بين التاجين'],
  ['decisions', 'ما أمر به العرش'],
  ['world', 'أخبار العالم'],
];
const PEOPLE = /^(char\.|plot\.|coup\.|succession|assassination|execution|investigation|promise\.|regency|royal\.birth|ruler\.|custom\.graduate|pretender|defection|mystery\.|mentor)/;
const CROWNS = /^activity\./;

/** Build one crown's chapter for the events between fromDay (inclusive) and toDay (exclusive). Pure. */
export function buildChapter(state: GameState, seat: Seat, fromDay: number, toDay: number, number: number, turn: number): Chapter {
  const fid = state.players[seat].faction;
  const partner = state.players[seat === 'saud' ? 'lina' : 'saud'].faction;
  const f = state.factions[fid];
  const visible = (e: GameEvent) => e.vis === 'public' || e.vis.includes(fid);
  const evs = state.events.filter((e) => e.day >= fromDay && e.day < toDay && visible(e));
  const byId = new Map(state.events.map((e) => [e.id, e]));
  const sections = new Map<string, ChapterItem[]>(SECTION_ORDER.map(([k]) => [k, []]));
  const arcTitle = (id?: number) => (id === undefined ? undefined : state.arcs?.find((a) => a.id === id)?.title);
  let grave = 0;
  let bad = 0;
  let battles = 0;
  for (const e of evs) {
    const mine = e.factions.includes(fid);
    if (e.type === 'order.result') {
      if (e.factions.includes(fid) && e.data.ok) sections.get('decisions')!.push({ id: e.id, text: String(e.data.msg), tone: 'neutral', date: dateStr(state, e.day) });
      continue;
    }
    const n = narrate(state, e, fid);
    const item: ChapterItem = { id: e.id, text: n.text, tone: n.tone, date: n.date, arc: arcTitle(e.arc) };
    const cause = e.cause !== undefined ? byId.get(e.cause) : undefined;
    if (cause && cause.day < fromDay && visible(cause)) item.because = { date: dateStr(state, cause.day), text: narrate(state, cause, fid).text };
    if (mine && n.tone === 'grave') grave++;
    if (mine && n.tone === 'bad') bad++;
    if (e.type === 'battle' && mine) battles++;
    let key: string;
    if (mine && (n.tone === 'grave' || (e.important && n.tone === 'bad'))) key = 'urgent';
    else if (mine && item.because) key = 'consequences';
    else if (e.type.startsWith('custom.') && mine) key = 'creations';
    else if (mine && PEOPLE.test(e.type)) key = 'people';
    else if (mine && CROWNS.test(e.type)) key = 'crowns';
    else if (mine && /^standing\./.test(e.type)) key = 'decisions';
    else if (e.factions.includes(partner) && mine) key = 'crowns';
    else if (mine) key = 'realm';
    else if (n.headline) key = 'world';
    else continue;
    sections.get(key)!.push(item);
  }
  // keep chapters readable: the routine is trimmed, the grave is kept
  const caps: Record<string, number> = { urgent: 8, consequences: 6, realm: 8, creations: 8, people: 6, crowns: 5, decisions: 8, world: 5 };
  const out = SECTION_ORDER.map(([key, heading]) => ({ key, heading, items: sections.get(key)!.slice(-caps[key]) })).filter((s) => s.items.length);
  const atWar = state.wars.some((w) => !w.ended && (w.attackers.includes(fid) || w.defenders.includes(fid)));
  const pending = state.decisions.some((d) => d.faction === fid && !d.resolved && d.urgent);
  const intensity: Chapter['intensity'] = battles || (atWar && bad + grave > 0) ? 'war' : grave || pending ? 'crisis' : bad >= 2 ? 'tense' : evs.filter((e) => e.factions.includes(fid) && e.type !== 'order.result').length >= 3 ? 'notable' : 'calm';
  const L = Object.keys(f.ledgerPrev.income).length ? f.ledgerPrev : f.ledger;
  const net = Object.values(L.income).reduce((a, b) => a + b, 0) - Object.values(L.expense).reduce((a, b) => a + b, 0);
  const pop = state.provinces.filter((p) => p.owner === fid).reduce((s, p) => s + p.pop.farmers + p.pop.artisans + p.pop.merchants + p.pop.nobles + p.pop.clergy + p.pop.scholars + p.pop.officials, 0);
  const food = state.provinces.filter((p) => p.owner === fid).reduce((s, p) => s + p.food, 0) + f.granary;
  const touched = new Set(evs.map((e) => e.arc).filter((x): x is number => x !== undefined));
  return {
    turn, number, fromDay, toDay,
    date: dateStr(state, fromDay),
    title: chapterTitle(state, fid, evs, intensity, fromDay),
    intensity,
    sections: out,
    figures: {
      treasury: Math.round(f.treasury), net: Math.round(net),
      army: state.armies.filter((a) => a.faction === fid).reduce((s, a) => s + Object.values(a.units).reduce((x, y) => x + y, 0), 0),
      stability: Math.round(f.stability), foodMonths: Math.round((food / Math.max(1, pop)) * 10) / 10,
    },
    arcs: (state.arcs ?? []).filter((a) => touched.has(a.id)).slice(0, 8).map((a) => ({ id: a.id, title: a.title, kind: a.kind })),
  };
}

function chapterTitle(state: GameState, fid: number, evs: GameEvent[], intensity: Chapter['intensity'], fromDay: number): string {
  const mine = evs.filter((e) => e.factions.includes(fid));
  const find = (t: string | RegExp) => mine.find((e) => (typeof t === 'string' ? e.type === t : t.test(e.type)));
  const nm = (e?: GameEvent) => (e?.data?.name ? `«${e.data.name}»` : '');
  const cap = state.provinces[state.factions[fid].capital]?.settlement.name ?? '';
  const month = MONTH_NAMES[monthOf(fromDay)];
  let e: GameEvent | undefined;
  if ((e = find('capital.fallen'))) return 'سقوط العاصمة';
  if ((e = find(/^coup\.success|crown\.exiled|ruler\.captured/))) return 'العرش في مهب الريح';
  if ((e = find('char.death')) && e.data.role === 'ruler') return 'موت العاهل';
  if ((e = find('war.declared'))) return 'طبول الحرب';
  if ((e = find('battle'))) return e.data.winner === fid ? 'نصر في الميدان' : 'ثمن الهزيمة';
  if ((e = find('peace')) || (e = find('war.ended'))) return 'صلح بعد حرب';
  if ((e = find('custom.breakthrough'))) return `اكتشاف في ${nm(e)}`;
  if ((e = find('custom.completed'))) return `${nm(e)} يفتح أبوابه`;
  if ((e = find('custom.graduate')) && e.important) return `موهبة من ${nm(e)}`;
  if ((e = find(/^custom\.(collapsed|abandoned|destroyed)/))) return `نهاية ${nm(e)}`;
  if ((e = find('custom.founded'))) return `بداية ${nm(e)}`;
  if ((e = find(/famine|epidemic|plague|disease/))) return 'الجوع والوباء';
  if ((e = find('plot.discovered'))) return 'همسات المؤامرة';
  if ((e = find(/^(treaty|alliance|union|federation)/))) return 'عهود جديدة';
  if (intensity === 'crisis') return 'أيام عصيبة';
  if (intensity === 'tense') return 'غيوم في الأفق';
  return `${month} ${yearOf(state, fromDay)}: أيام هادئة في ${cap}`;
}
