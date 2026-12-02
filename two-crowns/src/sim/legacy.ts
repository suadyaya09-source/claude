// The crowns' place in history: titles earned from real accomplishments, and
// shames that history keeps when the record justifies them. Each title is
// granted once, with the facts that earned it. Baselines are taken the first
// time a campaign is seen, so an upgraded campaign is never credited with a
// past nobody measured.

import type { Faction, GameEvent, GameState, LegacyTitle, Seat } from './types';
import { SEATS } from './types';
import { addEvent, charById, dateStr, debtOf, gold, hasTreaty, num, popTotal } from './util';
import type { ExtNarration } from './ext';

type Epithet = [m: string, f: string];
const EPITHET: Record<string, Epithet> = {
  nahda: ['مؤسس النهضة', 'مؤسسة النهضة'],
  builder: ['الباني', 'البانية'],
  protector: ['حامي المملكة', 'حامية المملكة'],
  peacemaker: ['صانع السلام', 'صانعة السلام'],
  conqueror: ['الفاتح', 'الفاتحة'],
  trader: ['التاجر الحكيم', 'التاجرة الحكيمة'],
  savior: ['المنقذ', 'المنقذة'],
  reformer: ['المصلح', 'المصلحة'],
  just: ['العادل', 'العادلة'],
  mariner: ['سيد البحار', 'سيدة البحار'],
  spendthrift: ['المبذّر', 'المبذّرة'],
  tyrant: ['الطاغية', 'الطاغية'],
  lostCapital: ['مُضيِّع العاصمة', 'مُضيِّعة العاصمة'],
  loser: ['الخاسر في الحروب', 'الخاسرة في الحروب'],
};
const SHAMES = new Set(['spendthrift', 'tyrant', 'lostCapital', 'loser']);

const YEAR = 360;
const k = (f: Faction, key: string) => f.lastAction[key];
const setK = (f: Faction, key: string, v: number) => (f.lastAction[key] = v);

function literacyOf(state: GameState, fid: number) {
  let w = 0;
  let s = 0;
  for (const p of state.provinces) {
    if (p.owner !== fid) continue;
    const n = popTotal(p);
    w += n;
    s += p.literacy * n;
  }
  return w ? s / w : 0;
}
const provincesOf = (state: GameState, fid: number) => state.provinces.filter((p) => p.owner === fid).length;
const lastLedger = (f: Faction) => (Object.keys(f.ledgerPrev.income).length ? f.ledgerPrev : f.ledger);
const incomeOf = (f: Faction) => Object.values(lastLedger(f).income).reduce((a, b) => a + b, 0);
const capitalLevels = (state: GameState, f: Faction) => {
  const p = state.provinces[f.capital];
  return p && p.owner === f.id ? Object.values(p.buildings).reduce((a, b) => a + b, 0) : 0;
};

function rulerName(state: GameState, f: Faction, seat: Seat) {
  const r = charById(state, f.ruler);
  return { name: r?.name ?? (seat === 'saud' ? 'سعود' : 'لينا'), female: r ? r.gender === 'f' : seat === 'lina' };
}

function baseline(state: GameState, f: Faction) {
  if (k(f, 'lg_init') !== undefined) return;
  setK(f, 'lg_init', state.day);
  setK(f, 'lg_lit0', Math.round(literacyOf(state, f.id) * 1000));
  setK(f, 'lg_prov0', provincesOf(state, f.id));
  setK(f, 'lg_trade0', Math.round(lastLedger(f).income.tradeTax ?? 0));
  setK(f, 'lg_cap0', capitalLevels(state, f));
  setK(f, 'lg_corr0', Math.round(f.corruption * 1000));
  setK(f, 'lg_def0', f.creditDefaults);
  setK(f, 'lg_ships0', f.fleet?.ships ?? 0);
  setK(f, 'lg_scan', state.events.length ? state.events[state.events.length - 1].id : -1);
  setK(f, 'lg_exec', 0);
  setK(f, 'lg_lost', 0);
  setK(f, 'lg_capfall', 0);
  setK(f, 'lg_defwin', 0);
  setK(f, 'lg_aidcrisis', 0);
}

/** Count what really happened this month: executions, wars lost and won in defence, capitals lost. */
function scan(state: GameState, f: Faction) {
  const last = k(f, 'lg_scan') ?? -1;
  let top = last;
  for (let i = state.events.length - 1; i >= 0; i--) {
    const e = state.events[i];
    if (e.id <= last) break;
    top = Math.max(top, e.id);
    const d = e.data;
    if (e.type === 'execution' && d.faction === f.id) setK(f, 'lg_exec', (k(f, 'lg_exec') ?? 0) + 1);
    else if (e.type === 'peace') {
      const terms = d.terms ?? {};
      if (d.loser === f.id && !terms.white) setK(f, 'lg_lost', (k(f, 'lg_lost') ?? 0) + 1);
      const war = state.wars.find((w) => w.id === d.war);
      const defended = war ? war.defenders.includes(f.id) : false;
      if (defended && (d.winner === f.id || (terms.white && !(terms.cede ?? []).length))) {
        setK(f, 'lg_defwin', (k(f, 'lg_defwin') ?? 0) + 1);
        setK(f, 'lg_defwin_day', e.day);
      }
    } else if (e.type === 'war.ended' && d.outcome === 'collapse' && (d.defenders ?? []).includes(f.id) && f.alive) {
      setK(f, 'lg_defwin', (k(f, 'lg_defwin') ?? 0) + 1);
      setK(f, 'lg_defwin_day', e.day);
    } else if (e.type === 'capital.fallen' && d.owner === f.id && d.by !== f.id) {
      setK(f, 'lg_capfall', (k(f, 'lg_capfall') ?? 0) + 1);
      setK(f, 'lg_capfall_day', e.day);
    }
  }
  setK(f, 'lg_scan', top);
}

interface Check {
  key: string;
  test: (state: GameState, f: Faction, seat: Seat) => string | null; // the reason, from real facts
}

const CHECKS: Check[] = [
  {
    key: 'nahda',
    test: (s, f) => {
      const n = s.customs.filter((c) => c.faction === f.id && c.status === 'active' && (c.spec.category === 'education' || c.spec.category === 'culture' || c.spec.kind === 'research')).length;
      const lit0 = (k(f, 'lg_lit0') ?? 0) / 1000;
      const lit = literacyOf(s, f.id);
      if (n < 3 || lit < lit0 + 0.05) return null;
      return `${num(n)} مؤسسات للعلم قائمة، وارتفعت القراءة في المملكة من ${num(lit0 * 100)}٪ إلى ${num(lit * 100)}٪`;
    },
  },
  {
    key: 'builder',
    test: (s, f) => {
      const grand = s.customs.find((c) => c.faction === f.id && c.spec.scale === 'grand' && c.status === 'active');
      if (grand) return `اكتمل في هذا العهد صرح عظيم: «${grand.spec.name}»`;
      const lv = capitalLevels(s, f);
      const lv0 = k(f, 'lg_cap0') ?? lv;
      if (lv >= lv0 + 10) return `زادت منشآت العاصمة من ${num(lv0)} إلى ${num(lv)} مستوى عمرانيًا`;
      return null;
    },
  },
  {
    key: 'protector',
    test: (s, f) => ((k(f, 'lg_defwin') ?? 0) >= 1 && f.alive ? `صدّت المملكة حربًا عليها ولم تفقد أرضها (${dateStr(s, k(f, 'lg_defwin_day') ?? s.day)})` : null),
  },
  {
    key: 'peacemaker',
    test: (s, f) => {
      const since = k(f, 'peace_since') ?? s.day;
      const init = k(f, 'lg_init') ?? s.day;
      const from = Math.max(since, init);
      return s.day - from >= 10 * YEAR ? `عشر سنوات متصلة دون حرب منذ ${dateStr(s, from)}` : null;
    },
  },
  {
    key: 'conqueror',
    test: (s, f) => {
      const p0 = k(f, 'lg_prov0') ?? 0;
      const p = provincesOf(s, f.id);
      return p - p0 >= 5 ? `اتسعت المملكة من ${num(p0)} إلى ${num(p)} إقليمًا` : null;
    },
  },
  {
    key: 'trader',
    test: (s, f) => {
      const t0 = k(f, 'lg_trade0') ?? 0;
      const t = lastLedger(f).income.tradeTax ?? 0;
      return t0 >= 20 && t >= t0 * 2 && s.day - (k(f, 'lg_init') ?? s.day) >= 2 * YEAR ? `تضاعف دخل المكوس من ${gold(t0)} إلى ${gold(t)} في الشهر` : null;
    },
  },
  {
    key: 'savior',
    test: (_s, f) => ((k(f, 'lg_aidcrisis') ?? 0) >= 1000 ? `عونٌ للتاج الآخر في محنته بلغت قيمته ${gold(k(f, 'lg_aidcrisis') ?? 0)}` : null),
  },
  {
    key: 'reformer',
    test: (s, f) => {
      const m = (s.mysteries ?? []).find((x) => x.faction === f.id && x.status === 'solved');
      if (m) return `انكشفت بتحقيق العرش حقيقة «${m.title}»`;
      const c0 = (k(f, 'lg_corr0') ?? 0) / 1000;
      if (c0 >= 0.1 && f.corruption <= c0 * 0.6 && s.day - (k(f, 'lg_init') ?? s.day) >= 3 * YEAR) return `انحسر الفساد في الدواوين من ${num(c0 * 100)}٪ إلى ${num(f.corruption * 100)}٪`;
      return null;
    },
  },
  {
    key: 'just',
    test: (s, f) => {
      const since = k(f, 'lg_just_since');
      return since !== undefined && since >= 0 && s.day - since >= 2 * YEAR ? `سنتان من الاستقرار والشرعية فوق ٨٠ منذ ${dateStr(s, since)}` : null;
    },
  },
  {
    key: 'mariner',
    test: (_s, f) => {
      const ships = f.fleet?.ships ?? 0;
      const s0 = k(f, 'lg_ships0') ?? ships;
      return ships >= 40 && ships >= s0 + 25 ? `صار للمملكة أسطول من ${num(ships)} سفينة بعد أن كان ${num(s0)}` : null;
    },
  },
  // ------------------------------------------------ what history also remembers
  {
    key: 'spendthrift',
    test: (s, f) => {
      if (f.creditDefaults > (k(f, 'lg_def0') ?? f.creditDefaults)) return 'عجزت الخزينة عن سداد ديونها';
      const since = k(f, 'lg_debt_since');
      return since !== undefined && since >= 0 && s.day - since >= 2 * YEAR ? `ديون تزيد على دخل اثني عشر شهرًا طوال سنتين (${gold(debtOf(f))})` : null;
    },
  },
  { key: 'tyrant', test: (_s, f) => ((k(f, 'lg_exec') ?? 0) >= 3 ? `أُعدم بأمر العرش ${num(k(f, 'lg_exec') ?? 0)} من الناس` : null) },
  { key: 'lostCapital', test: (s, f) => ((k(f, 'lg_capfall') ?? 0) >= 1 ? `سقطت العاصمة في يد العدو (${dateStr(s, k(f, 'lg_capfall_day') ?? s.day)})` : null) },
  { key: 'loser', test: (_s, f) => ((k(f, 'lg_lost') ?? 0) >= 2 ? `خرجت المملكة مهزومة من ${num(k(f, 'lg_lost') ?? 0)} حروب` : null) },
];

function grant(state: GameState, seat: Seat | 'both', key: string, title: string, tone: LegacyTitle['tone'], reason: string, factions: number[]) {
  const ev = addEvent(state, 'legacy.title', factions, 'public', { seat, key, title, tone, reason }, { important: true, cinematic: 'legacy' });
  state.legacy.push({ key, seat, title, tone, day: state.day, reason, event: ev.id });
}

export function legacyStep(state: GameState): void {
  state.legacy ??= [];
  const has = (key: string) => state.legacy.some((t) => t.key === key);
  for (const seat of SEATS) {
    const f = state.factions[state.players[seat].faction];
    if (!f) continue;
    baseline(state, f);
    scan(state, f);
    if (!f.alive) continue;
    // sustained conditions
    const ok80 = f.stability >= 80 && f.legitimacy >= 80;
    if (ok80 && (k(f, 'lg_just_since') ?? -1) < 0) setK(f, 'lg_just_since', state.day);
    if (!ok80) setK(f, 'lg_just_since', -1);
    const heavy = debtOf(f) > Math.max(1, incomeOf(f)) * 12;
    if (heavy && (k(f, 'lg_debt_since') ?? -1) < 0) setK(f, 'lg_debt_since', state.day);
    if (!heavy) setK(f, 'lg_debt_since', -1);
    // help given to the other crown while it was in trouble
    const other: Seat = seat === 'saud' ? 'lina' : 'saud';
    const pf = state.factions[state.players[other].faction];
    const given = state.bilateral.aidGiven?.[seat] ?? 0;
    const prev = k(f, 'lg_aidprev') ?? given;
    const inTrouble = !!pf && (state.wars.some((w) => !w.ended && (w.attackers.includes(pf.id) || w.defenders.includes(pf.id))) || state.provinces.some((p) => p.owner === pf.id && p.famine > 0));
    if (given > prev && inTrouble) setK(f, 'lg_aidcrisis', (k(f, 'lg_aidcrisis') ?? 0) + (given - prev));
    setK(f, 'lg_aidprev', given);

    const { name, female } = rulerName(state, f, seat);
    for (const c of CHECKS) {
      const key = `${c.key}:${seat}`;
      if (has(key)) continue;
      const reason = c.test(state, f, seat);
      if (!reason) continue;
      const tone = SHAMES.has(c.key) ? 'shame' : 'glory';
      grant(state, seat, key, `${name} ${EPITHET[c.key][female ? 1 : 0]}`, tone, reason, [f.id]);
    }
  }
  // what the two crowns did together
  const fs = state.factions[state.players.saud.faction];
  const fl = state.factions[state.players.lina.faction];
  if (!fs || !fl || !fs.alive || !fl.alive) return;
  const names = `${rulerName(state, fs, 'saud').name} و${rulerName(state, fl, 'lina').name}`;
  const both = [fs.id, fl.id];
  if (!has('unifiers')) {
    if (hasTreaty(state, fs.id, fl.id, 'union')) grant(state, 'both', 'unifiers', `${names}، موحدا العروش`, 'glory', 'قام الاتحاد الملكي بين العرشين', both);
    else if (hasTreaty(state, fs.id, fl.id, 'federation')) grant(state, 'both', 'unifiers', `${names}، موحدا العروش`, 'glory', 'عُقد حلف التاجين بين المملكتين', both);
  }
  if (!has('allies') && state.bilateral.sharedVictories >= 3) grant(state, 'both', 'allies', `${names}، حليفا المحن`, 'glory', `${num(state.bilateral.sharedVictories)} انتصارات خاضها التاجان معًا`, both);
  const bond = state.bilateral.bond;
  const since = k(fs, 'lg_bond_since');
  if (bond >= 85 && (since === undefined || since < 0)) setK(fs, 'lg_bond_since', state.day);
  if (bond < 85) setK(fs, 'lg_bond_since', -1);
  const b0 = k(fs, 'lg_bond_since');
  if (!has('companions') && b0 !== undefined && b0 >= 0 && state.day - b0 >= 3 * YEAR) grant(state, 'both', 'companions', `${names}، رفيقا الدرب`, 'glory', `ثلاث سنوات من الثقة والمودة الراسخة بين العرشين منذ ${dateStr(state, b0)}`, both);
}

export interface LegacyView {
  titles: { key: string; seat: Seat | 'both'; title: string; tone: 'glory' | 'shame'; date: string; day: number; reason: string }[];
}

export function legacyView(state: GameState): LegacyView {
  return {
    titles: (state.legacy ?? []).slice().sort((a, b) => a.day - b.day).map((t) => ({ key: t.key, seat: t.seat, title: t.title, tone: t.tone, date: dateStr(state, t.day), day: t.day, reason: t.reason })),
  };
}

export function narrateLegacy(_state: GameState, e: GameEvent, _viewer: number): ExtNarration | null {
  if (e.type !== 'legacy.title') return null;
  const d = e.data;
  if (d.tone === 'shame') return { text: `سيذكر التاريخ «${d.title}»: ${d.reason}.`, tone: 'bad', headline: `«${d.title}»` };
  return { text: `دخل «${d.title}» صفحات التاريخ: ${d.reason}.`, tone: 'good', headline: `«${d.title}»` };
}
