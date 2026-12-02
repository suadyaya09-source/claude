// Simulated playthroughs of the 3.0 brief's ten representative sessions.
// SCRIPTED BOT PLAYERS — not human players. They show what the systems do over
// real simulated months (variety, pacing, consequences, what the briefing asks
// of the player), never how enjoyable it feels to a person.
// Usage: npx tsx tests/playtest/scenarios.ts [out.json]
import { writeFileSync } from 'node:fs';
import { createGame } from '../../src/sim/create';
import { resolveTurn } from '../../src/sim/turn';
import { buildView } from '../../src/sim/view';
import { applyAction } from '../../src/sim/actions';
import { Rng } from '../../src/sim/rng';
import { buildChapter } from '../../src/sim/story';
import { decreeRules } from '../../src/server/decree';
import { startPlotIfNone } from '../../src/sim/military';
import { declareWar } from '../../src/sim/diplomacy';
import type { Action, GameState, Seat } from '../../src/sim/types';

const OUT = process.argv[2] ?? 'tests/out/playtest-sim.json';
let oid = 0;
const game = (seed: string) => createGame({ seed, settings: { difficulty: 'sovereign', solo: false, autoAdvanceMinutes: 0, maxYears: 40, turnLength: 'month' } }).state;
const order = (s: GameState, seat: Seat, action: Action) => s.players[seat].orders.push({ oid: `pt_${++oid}`, action, submittedDay: s.day });
const words = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;

/** A plain bot: answers each pending decision (a different option each time), and answers invitations. */
function botTurn(s: GameState, seat: Seat, k: number) {
  const fid = s.players[seat].faction;
  for (const d of s.decisions.filter((x) => x.faction === fid && !x.resolved)) order(s, seat, { t: 'decide', decisionId: d.id, option: d.options[(d.id + k) % d.options.length].id });
  for (const a of s.activities) {
    if (a.status === 'invited' && a.by !== seat) order(s, seat, { t: 'activityRespond', id: a.id, accept: true });
    if (a.status === 'scene' && !a.choices[seat]) {
      const v = buildView(s, seat).activities.find((x: any) => x.id === a.id) as any;
      const opt = v?.options?.[k % Math.max(1, v?.options?.length ?? 1)];
      if (opt) order(s, seat, { t: 'activityChoice', id: a.id, choice: opt.id });
    }
  }
  for (const c of s.customs) if (c.status === 'awaiting' && c.partnerFaction === fid) order(s, seat, { t: 'customApprove', id: c.id, accept: true });
}

interface Month { day: number; briefWords: number; briefItems: number; newDecisions: string[]; intensity: string; events: number }
function play(s: GameState, months: number, hook?: (s: GameState, m: number) => void): Month[] {
  const out: Month[] = [];
  for (let m = 0; m < months; m++) {
    hook?.(s, m);
    const before = new Set(s.decisions.map((d) => d.id));
    const from = s.day;
    const v = buildView(s, 'saud');
    botTurn(s, 'saud', m);
    botTurn(s, 'lina', m + 1);
    const n0 = s.events.length;
    resolveTurn(s);
    const fresh = s.decisions.filter((d) => !before.has(d.id) && d.faction === s.players.saud.faction);
    const ch = buildChapter(s, 'saud', from, s.day + 1, m + 1, s.turn - 1);
    out.push({ day: from, briefWords: words(v.briefing.summary) + v.briefing.items.reduce((a, i) => a + words(i.text), 0), briefItems: v.briefing.items.length, newDecisions: fresh.map((d) => d.template), intensity: ch.intensity, events: s.events.length - n0 });
  }
  return out;
}
function summarize(name: string, s: GameState, months: Month[], extra: Record<string, unknown> = {}) {
  const templates = months.flatMap((m) => m.newDecisions);
  const counts: Record<string, number> = {};
  for (const t of templates) counts[t] = (counts[t] ?? 0) + 1;
  const intensity: Record<string, number> = {};
  for (const m of months) intensity[m.intensity] = (intensity[m.intensity] ?? 0) + 1;
  let streak = 0;
  let maxCalm = 0;
  for (const m of months) { streak = m.newDecisions.length ? 0 : streak + 1; maxCalm = Math.max(maxCalm, streak); }
  return {
    scenario: name, months: months.length,
    decisionsForSaud: templates.length, distinctTemplates: Object.keys(counts).length,
    mostRepeated: Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 3),
    monthsWithoutNewDecision: months.filter((m) => !m.newDecisions.length).length, longestQuietStretch: maxCalm,
    chapterIntensity: intensity,
    avgBriefingWords: Math.round(months.reduce((a, m) => a + m.briefWords, 0) / months.length),
    avgBriefingItems: Math.round((months.reduce((a, m) => a + m.briefItems, 0) / months.length) * 10) / 10,
    invariantErrors: s.invariantErrors.length,
    ...extra,
  };
}

const results: any[] = [];
const R = new Rng([9, 9, 9, 9]);

// 1. two players start a shared campaign
{
  const s = game('pt-start');
  results.push(summarize('two players starting a shared campaign (12 months)', s, play(s, 12)));
}
// 2. a serious political crisis: a real conspiracy against Saud
{
  const s = game('pt-crisis');
  const fid = s.players.saud.faction;
  const plotter = s.characters.find((c) => c.alive && c.faction === fid && c.role === 'noble') ?? s.characters.find((c) => c.alive && c.faction === fid && c.id !== s.factions[fid].ruler)!;
  startPlotIfNone(s, plotter.id, fid, 'coup');
  const months = play(s, 12);
  results.push(summarize('a serious political crisis: a real conspiracy (12 months)', s, months, {
    plotStillSecret: s.plots.some((p) => p.faction === fid && !p.discovered.includes(fid)),
    mysteriesOpened: s.mysteries.filter((m) => m.faction === fid).map((m) => `${m.kind}:${m.status}`),
  }));
}
// 3. a peaceful development session with routine handled by standing policies
{
  const s = game('pt-peace');
  const fid = s.players.saud.faction;
  s.factions[fid].treasury += 6000;
  applyAction(s, R, fid, { t: 'setStanding', policy: { payArmy: 300, foodBelow: 2, foodBudget: 300, reserve: 500 } });
  for (const text of ['أبي أؤسس جامعة وأخلي التعليم مجاني للفقراء', 'أبي أبني سوق كبير للتجار']) {
    const r = decreeRules(s, 'saud', text);
    const p = r.previews.find((x) => x.action.t === 'customFound' && x.ok);
    if (p) order(s, 'saud', p.action);
  }
  const months = play(s, 24);
  results.push(summarize('a peaceful development session (24 months)', s, months, {
    creations: s.customs.filter((c) => c.faction === fid).map((c) => `${c.spec.name}: ${c.status}`),
    standingActions: s.events.filter((e) => e.type.startsWith('standing.') && e.factions.includes(fid)).length,
    titles: s.legacy.map((t) => t.title),
  }));
}
// 4. a military campaign with a general trusted to lead
{
  const s = game('pt-war');
  const fid = s.players.saud.faction;
  const target = s.factions.find((f) => f.alive && f.id !== fid && f.id !== s.players.lina.faction && s.provinces.some((p) => p.owner === f.id && p.neighbors.some((n) => s.provinces[n].owner === fid)));
  if (target) declareWar(s, R, fid, target.id, 'conquest');
  for (const a of s.armies.filter((x) => x.faction === fid && x.commander >= 0)) applyAction(s, R, fid, { t: 'delegate', armyId: a.id, on: true });
  const months = play(s, 12);
  results.push(summarize('a military campaign led by delegated generals (12 months)', s, months, {
    war: target ? `against ${target.name}` : 'no neighbour to fight',
    commanderReports: s.events.filter((e) => e.type === 'commander.report' && e.factions.includes(fid)).length,
    battles: s.events.filter((e) => e.type === 'battle' && e.factions.includes(fid)).length,
  }));
}
// 5–8. shared adventures: a summit, a celebration, a journey, a gift
for (const [kind, label] of [['summit', 'a diplomatic summit'], ['festival', 'a shared royal celebration'], ['ruins', 'a historical mystery journey to ruins'], ['visit', 'a royal visit']] as const) {
  const s = game(`pt-${kind}`);
  const fid = s.players.saud.faction;
  s.factions[fid].treasury += 3000;
  s.factions[s.players.lina.faction].treasury += 3000;
  const bond0 = s.bilateral.bond;
  order(s, 'saud', { t: 'activityPropose', kind, scale: 'grand', note: 'لنصنع ذكرى' });
  const months = play(s, 4);
  const a = s.activities[0];
  results.push(summarize(`${label} (4 months)`, s, months, { activity: a ? `${a.kind}: ${a.status}` : 'not created', outcome: a?.outcome?.text ?? null, bondChange: Math.round(s.bilateral.bond - bond0) }));
}
// 9. a historical mystery built on a real embezzler
{
  const s = game('pt-mystery');
  const fid = s.players.saud.faction;
  const f = s.factions[fid];
  const culprit = s.characters.find((c) => c.id === f.council.finance)!;
  culprit.secret = 'embezzler';
  culprit.wealth += 2000;
  let opened = -1;
  const months = play(s, 36, (st, m) => {
    const mys = st.mysteries.find((x) => x.faction === fid && x.status === 'open');
    if (mys && opened < 0) opened = m;
    if (mys && m - opened < 4) order(st, 'saud', { t: 'mysteryInvestigate', id: mys.id, method: (['audit', 'witness', 'spy', 'interrogate'] as const)[(m - opened) % 4], suspect: mys.suspects[0]?.char });
    if (mys && m - opened === 4) order(st, 'saud', { t: 'mysteryAccuse', id: mys.id, suspect: mys.suspects[0].char });
  });
  const m = s.mysteries.find((x) => x.faction === fid);
  results.push(summarize('a historical mystery (up to 36 months)', s, months, {
    openedAfterMonths: opened, status: m?.status ?? 'none arose', cluesFound: m?.evidence.filter((e) => e.found !== undefined).length ?? 0,
    accusedWasCulprit: m ? m.accused === m.truth.culprit : null,
  }));
}
// 10. recovery from a major defeat: the treasury emptied and the realm in debt
{
  const s = game('pt-defeat');
  const fid = s.players.saud.faction;
  const f = s.factions[fid];
  f.treasury = 0;
  f.stability = 22;
  f.legitimacy = 30;
  for (const a of s.armies.filter((x) => x.faction === fid)) for (const k of Object.keys(a.units) as (keyof typeof a.units)[]) a.units[k] = Math.round(a.units[k] * 0.3);
  const months = play(s, 24);
  results.push(summarize('recovery from a major defeat (24 months)', s, months, {
    stillRuling: s.factions[fid].alive && s.factions[fid].status === 'ruling', stability: Math.round(s.factions[fid].stability), treasury: Math.round(s.factions[fid].treasury),
  }));
}

writeFileSync(OUT, JSON.stringify({ note: 'Scripted bot players over the real simulation; not human players.', at: new Date().toISOString(), results }, null, 2));
for (const r of results) console.log(`${r.scenario}: decisions ${r.decisionsForSaud} (${r.distinctTemplates} distinct), quiet months ${r.monthsWithoutNewDecision}, intensity ${JSON.stringify(r.chapterIntensity)}, briefing ~${r.avgBriefingWords} words / ${r.avgBriefingItems} items, invariants ${r.invariantErrors}`);
