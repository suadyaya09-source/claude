// Armies led by their commanders' own judgement (3.0). A crown may entrust an
// army to its commander; each month the commander chooses moves and stances
// through the same orders and rules as anyone else, using the same military
// reasoning as the realms' rulers — but with his or her own temperament and
// skill. Brave and reckless commanders attack stronger foes and retreat late;
// cautious ones retreat early; the inexperienced choose poorly; the disloyal
// may simply not move. Battles are still decided by the battle simulation.
// Commanders report what they did, in their own voice, and the crown's
// briefing hears about supply, morale, pay, sieges and threats it can see.

import type { Army, Character, Faction, GameEvent, GameState } from './types';
import { SEATS } from './types';
import type { Rng } from './rng';
import { hashNormal } from './rng';
import { DIFFICULTY } from './constants';
import { addEvent, ageOf, armySize, bfsDistances, charById, clamp, enemiesOf, num, warsOf } from './util';
import { applyAction } from './actions';
import { commandArmy, defaultTemper, warContext, type CommandDecision, type CommandTemper } from './ai';
import { accessMask } from './military';
import { noR, okR, type ExtNarration, type ExtResult } from './ext';

type Voice = 'boastful' | 'cautious' | 'terse';

export interface Temperament {
  skill: number;
  reckless: boolean;
  cautious: boolean;
  green: boolean; // inexperienced
  disloyal: boolean;
  voice: Voice;
}

function liveCommander(state: GameState, a: Army): Character | undefined {
  const c = charById(state, a.commander);
  return c && c.alive && c.imprisonedBy < 0 && c.faction === a.faction ? c : undefined;
}

/** Read a commander's temperament from the simulated person (stats, personality, loyalty, age). */
export function temperamentOf(state: GameState, c: Character): Temperament {
  const skill = clamp(0.35 + (c.stats.mar / 20) * 0.85, 0.35, 1.2);
  const reckless = c.pers.courage > 0.65 && c.pers.prudence < 0.4;
  const cautious = !reckless && (c.pers.prudence > 0.65 || c.pers.courage < 0.3);
  const green = ageOf(c, state.day) < 25 || c.stats.mar < 6;
  const disloyal = c.loyalty < 30;
  const voice: Voice = reckless || (c.pers.courage > 0.65 && c.pers.ambition > 0.6) ? 'boastful' : cautious ? 'cautious' : 'terse';
  return { skill, reckless, cautious, green, disloyal, voice };
}

export function temperToCommand(t: Temperament): CommandTemper {
  const base = defaultTemper(t.skill);
  return {
    retreatAt: base.retreatAt + (t.reckless ? 0.8 : 0) - (t.cautious ? 0.4 : 0),
    attackRatio: t.reckless ? 2.0 : t.cautious ? 0.9 : base.attackRatio,
    reliefRatio: t.reckless ? 1.8 : t.cautious ? 1.0 : base.reliefRatio,
    assaultChance: clamp(base.assaultChance * (t.reckless ? 2.2 : t.cautious ? 0.5 : 1), 0, 0.9),
    noise: t.green ? 14 : 0,
    keepPath: 0.7,
  };
}

export function applyDelegate(state: GameState, fid: number, a: { armyId: number; on: boolean }, dry: boolean): ExtResult {
  const army = state.armies.find((x) => x.id === a.armyId && x.faction === fid);
  if (!army) return noR('الجيش ليس تحت أمرنا');
  if (!a.on) {
    if (!army.delegated) return noR(`${army.name} تحت أمر العرش مباشرة`);
    if (dry) return okR(`استعادة قيادة ${army.name} إلى العرش`);
    army.delegated = false;
    return okR(`عاد ${army.name} إلى أمر العرش المباشر.`);
  }
  const c = liveCommander(state, army);
  if (!c) return noR('لا قائد لهذا الجيش');
  if (army.delegated) return noR(`${army.name} في عهدة ${c.name} بالفعل`);
  if (dry) return okR(`تفويض ${c.name} بقيادة ${army.name} بحسب رأيه`);
  army.delegated = true;
  const f = state.factions[fid];
  delete f.lastAction[`dlg_${army.id}`];
  return okR(`فُوّض ${c.name} بقيادة ${army.name}؛ ${c.gender === 'f' ? 'سترفع' : 'سيرفع'} تقاريرها إلى العرش.`);
}

/** Each month, after the crowns' own orders: the commanders of delegated armies decide. */
export function delegatedArmiesStep(state: GameState, rng: Rng): void {
  for (const seat of SEATS) {
    const slot = state.players[seat];
    if (slot.ai || slot.defeated) continue;
    const f = state.factions[slot.faction];
    if (!f?.alive || f.status === 'exile' || f.status === 'fallen') continue;
    const armies = state.armies.filter((a) => a.faction === f.id && a.delegated);
    if (!armies.length) continue;
    const atWar = warsOf(state, f.id).length > 0;
    const ctx = atWar ? warContext(state, f) : null;
    for (const a of armies) {
      const c = liveCommander(state, a);
      if (!c) {
        a.delegated = false;
        addEvent(state, 'commander.report', [f.id], [f.id], { army: a.id, armyName: a.name, cmd: -1, kind: 'orphaned' });
        continue;
      }
      if (armySize(a) < 100) continue;
      const t = temperamentOf(state, c);
      // a march the crown itself ordered (a destination the commander did not choose) is respected until it ends
      const last = a.path.length ? a.path[a.path.length - 1] : undefined;
      if (last !== undefined && f.lastAction[`dlg_${a.id}`] === undefined) f.lastAction[`dlg_${a.id}`] = last; // already marching when entrusted
      if (last !== undefined && last !== f.lastAction[`dlg_${a.id}`]) {
        if (f.lastAction[`dlgc_${a.id}`] !== last) {
          f.lastAction[`dlgc_${a.id}`] = last;
          report(state, f, a, c, t, { kind: 'obey', target: last });
        }
        continue;
      }
      // a disloyal commander may sit still and make excuses
      if (t.disloyal && rng.chance(0.5)) {
        report(state, f, a, c, t, { kind: 'excuse' });
        continue;
      }
      const act = (x: Parameters<typeof applyAction>[3]) => applyAction(state, rng, f.id, x).ok;
      let d: CommandDecision | { kind: string; target?: number; enemy?: number; strength?: number };
      if (ctx) {
        d = commandArmy(state, rng, f, a, act, ctx, temperToCommand(t));
      } else d = peacetime(state, rng, f, a, act);
      if (d.target !== undefined && ['retreat', 'relieve', 'attack', 'suppress', 'return'].includes(d.kind)) f.lastAction[`dlg_${a.id}`] = d.target;
      if (['retreat', 'relieve', 'attack', 'assault', 'suppress', 'return'].includes(d.kind)) report(state, f, a, c, t, d);
    }
  }
}

function peacetime(state: GameState, rng: Rng, f: Faction, a: Army, act: (x: any) => boolean): { kind: string; target?: number; enemy?: number; strength?: number } {
  if (a.path.length) return { kind: 'keep' };
  const here = state.provinces[a.location];
  const myStr = armySize(a) * (0.5 + a.training) * a.morale;
  // put down a revolt in our own land
  const access = accessMask(state, f.id);
  const dist = bfsDistances(state, a.location, (id) => access[id], 8);
  const revolt = state.provinces
    .filter((p) => p.owner === f.id && p.rebels && dist[p.id] >= 0 && dist[p.id] <= 7 && p.id !== a.location)
    .sort((x, y) => dist[x.id] - dist[y.id])[0];
  if (revolt && myStr > revolt.rebels!.strength * 0.6 * 1.2) {
    act({ t: 'move', armyId: a.id, target: revolt.id });
    return { kind: 'suppress', target: revolt.id, enemy: revolt.rebels!.strength, strength: myStr };
  }
  if (here.rebels) return { kind: 'none' }; // already putting it down
  // out of our land in peacetime: come home
  if (here.owner !== f.id && here.controller !== f.id) {
    act({ t: 'move', armyId: a.id, target: f.capital });
    return { kind: 'return', target: f.capital };
  }
  if (a.stance !== 'defend' && rng.chance(0.5)) act({ t: 'stance', armyId: a.id, stance: 'defend' });
  return { kind: 'none' };
}

function report(state: GameState, f: Faction, a: Army, c: Character, t: Temperament, d: { kind: string; target?: number; enemy?: number; strength?: number }) {
  addEvent(state, 'commander.report', [f.id], [f.id], {
    army: a.id, armyName: a.name, cmd: c.id, kind: d.kind, target: d.target ?? -1,
    enemy: d.enemy !== undefined ? Math.round(d.enemy) : null, strength: d.strength !== undefined ? Math.round(d.strength) : null,
    voice: t.voice, reckless: t.reckless, cautious: t.cautious, green: t.green,
  });
}

// ------------------------------------------------------------ briefing reports

export interface WarReport { text: string; tone: 'good' | 'bad' | 'grave' | 'neutral'; armyId?: number }

/** What the crown's briefing should hear about its armies and nearby threats — only what this crown can know. */
export function warReports(state: GameState, fid: number): WarReport[] {
  const f = state.factions[fid];
  if (!f?.alive) return [];
  const out: (WarReport & { w: number })[] = [];
  const town = (pid: number) => state.provinces[pid]?.settlement.name || state.provinces[pid]?.name || '؟';
  // sieges of our own provinces
  for (const p of state.provinces) {
    if (p.owner !== fid || !p.siege || p.siege.by === fid) continue;
    out.push({ text: `حصار على ${town(p.id)} من ${state.factions[p.siege.by]?.short ?? 'العدو'}: بلغ ${num(p.siege.progress)}٪`, tone: 'grave', w: 100 + p.siege.progress });
  }
  // enemy armies we can see near our land (estimated, as the crown's own view shows them)
  const enemies = new Set(enemiesOf(state, fid));
  if (enemies.size) {
    const nearSet = new Set<number>();
    for (const p of state.provinces) if (p.owner === fid || p.controller === fid) {
      nearSet.add(p.id);
      for (const n of p.neighbors) nearSet.add(n);
    }
    const fog = DIFFICULTY[state.settings.difficulty].fog;
    const month = Math.floor(state.day / 30);
    const seen = new Map<number, number>();
    for (const x of state.armies) {
      if (!enemies.has(x.faction) || !nearSet.has(x.location)) continue;
      const n = armySize(x);
      if (n < 200) continue;
      const intel = Math.max(0.5, f.intel[x.faction] ?? 0.1);
      const err = hashNormal(state.seed, 'av', x.id, fid, month) * (1 - intel) * 0.5 * fog;
      const est = Math.max(100, Math.round((n * (1 + err)) / 100) * 100);
      seen.set(x.location, (seen.get(x.location) ?? 0) + est);
    }
    for (const [pid, est] of [...seen.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)) {
      const p = state.provinces[pid];
      const inside = p.owner === fid;
      out.push({ text: `${inside ? 'جيش معادٍ داخل أرضنا في' : 'جيش معادٍ على تخومنا قرب'} ${town(pid)}: نحو ${num(est)} رجل (تقدير)`, tone: inside ? 'grave' : 'bad', w: inside ? 90 : 60 });
    }
  }
  // our own armies: supply, morale, pay, and commanders asking for help
  for (const a of state.armies) {
    if (a.faction !== fid || armySize(a) < 100) continue;
    if (a.supply < 0.5) out.push({ text: `${a.name}: المؤن تكاد تنفد (${num(Math.max(0, a.supply * 30))} يومًا)`, tone: 'bad', armyId: a.id, w: 70 });
    if (a.morale < 0.35) out.push({ text: `${a.name}: معنويات الجند متدنية`, tone: 'bad', armyId: a.id, w: 55 });
    if (a.arrears >= 1) out.push({ text: `${a.name}: رواتب ${num(a.arrears)} ${a.arrears < 2 ? 'شهر' : 'أشهر'} متأخرة`, tone: 'bad', armyId: a.id, w: 50 + a.arrears * 5 });
    if (a.delegated && enemies.size) {
      let enemyNear = 0;
      const here = state.provinces[a.location];
      for (const x of state.armies) if (enemies.has(x.faction) && (x.location === a.location || here.neighbors.includes(x.location))) enemyNear += armySize(x);
      const myStr = armySize(a) * (0.6 + a.morale * 0.6);
      const c = liveCommander(state, a);
      if (c && enemyNear > myStr * 1.2) out.push({ text: `${c.name} ${c.gender === 'f' ? 'تطلب' : 'يطلب'} مددًا لـ${a.name} قرب ${town(a.location)}: العدو أكثر عددًا`, tone: 'bad', armyId: a.id, w: 75 });
    }
  }
  // what the commanders did this month
  for (const e of state.events) {
    if (e.type !== 'commander.report' || e.day < state.day - 30 || !e.factions.includes(fid)) continue;
    const n = narrateCommander(state, e, fid);
    if (n) out.push({ text: n.text, tone: n.tone, armyId: e.data.army, w: 40 });
  }
  return out.sort((a, b) => b.w - a.w).slice(0, 8).map(({ w: _w, ...r }) => r);
}

// ------------------------------------------------------------ narration

export function narrateCommander(state: GameState, e: GameEvent, _viewer: number): ExtNarration | null {
  if (e.type !== 'commander.report') return null;
  const d = e.data;
  const c = charById(state, d.cmd);
  const name = c?.name ?? 'القائد';
  const f = c?.gender === 'f';
  const v = (m: string, w: string) => (f ? w : m);
  const town = (pid: number) => (pid >= 0 ? state.provinces[pid]?.settlement.name || state.provinces[pid]?.name : '') || '';
  const army = d.armyName ?? 'الجيش';
  const voice: Voice = d.voice ?? 'terse';
  const odds = d.enemy && d.strength ? d.enemy / Math.max(1, d.strength) : 0;
  switch (d.kind) {
    case 'orphaned':
      return { text: `عاد ${army} إلى أمر العرش المباشر: لم يعد له قائد يقوده.`, tone: 'bad' };
    case 'obey':
      return { text: `${name}: «نمضي على أمر العرش إلى ${town(d.target)}.»`, tone: 'neutral' };
    case 'excuse':
      return {
        text: voice === 'boastful'
          ? `${name} ${v('يبقي', 'تبقي')} ${army} في مكانه ${v('ويقول', 'وتقول')}: «الوقت لم يحن بعد، والرجال يحتاجون راحة.»`
          : `${name} ${v('لم يحرّك', 'لم تحرّك')} ${army} هذا الشهر، ${v('متعللًا', 'متعللةً')} بالطرق والمؤن.`,
        tone: 'bad',
      };
    case 'retreat':
      return {
        text: voice === 'boastful'
          ? `${name}: «انسحبنا إلى ${town(d.target)} لنعود أشد بأسًا؛ العدو ${odds > 1 ? `يفوقنا نحو ${num(odds)} مرات` : 'كثير'} الآن.»`
          : voice === 'cautious'
            ? `${name}: «رأيت العدو أكثر منا فسحبت ${army} إلى ${town(d.target)} حفاظًا على الرجال.»`
            : `${name}: انسحاب ${army} إلى ${town(d.target)}؛ العدو أكثر عددًا.`,
        tone: 'bad',
      };
    case 'relieve':
      return { text: voice === 'boastful' ? `${name}: «نزحف لفك الحصار عن ${town(d.target)}، ولن يصمدوا أمامنا.»` : `${name}: ${army} يتجه لفك الحصار عن ${town(d.target)}.`, tone: 'neutral' };
    case 'attack':
      return {
        text: voice === 'boastful'
          ? `${name}: «سآخذ ${town(d.target)}${odds > 1 ? ' وإن كانوا أكثر منا' : ''}؛ ستسمعون خبر النصر قريبًا.»`
          : voice === 'cautious'
            ? `${name}: «نتقدم بحذر نحو ${town(d.target)} ونضرب الحصار، ونراقب حركة العدو.»`
            : `${name}: ${army} إلى ${town(d.target)} للحصار.`,
        tone: odds > 1.1 ? 'bad' : 'neutral',
      };
    case 'assault':
      return { text: voice === 'cautious' ? `${name}: «الأسوار تضعف؛ سنقتحم ${town(d.target)} ونحن أكثر عددًا.»` : `${name}: «سنقتحم أسوار ${town(d.target)} الليلة!»`, tone: 'neutral' };
    case 'suppress':
      return { text: `${name}: ${army} يتجه لإخماد الثورة في ${town(d.target)}.`, tone: 'neutral' };
    case 'return':
      return { text: `${name}: لا حرب قائمة، ${army} عائد إلى ${town(d.target)}.`, tone: 'neutral' };
  }
  return null;
}

