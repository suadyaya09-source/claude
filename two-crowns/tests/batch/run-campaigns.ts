// Runs N full campaigns across seeds, difficulties, lengths and ruler strategies
// on all CPU cores, then writes raw results and an aggregate report.
//   node dist-server/batch.js --n 10000 --out tests/out/batch
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Job, CampaignResult, SeatResult } from './campaign';
import type { Difficulty } from '../../src/sim/types';

const args = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((a, x, i, arr) => (x.startsWith('--') ? [...a, [x.slice(2), arr[i + 1]]] : a), []));
const N = Number(args.n ?? 200);
const OUT = args.out ?? 'tests/out/batch';
const WORKERS = Number(args.workers ?? availableParallelism());
const PREFIX = args.prefix ?? 'tc';
mkdirSync(OUT, { recursive: true });

const STRATS = ['adaptive', 'aggressive', 'peaceful', 'extremeTax', 'borrowing', 'neglectMilitary', 'isolation', 'cooperation', 'conflict', 'irrational'];
const DIFFS: Difficulty[] = ['story', 'sovereign', 'merciless', 'iron'];
const YEARS: [number, number][] = [[2, 15], [3, 20], [5, 25], [8, 18], [12, 11], [20, 7], [30, 4]];
function pickYears(i: number) {
  const r = ((i * 2654435761) >>> 0) % 100;
  let acc = 0;
  for (const [y, w] of YEARS) {
    acc += w;
    if (r < acc) return y;
  }
  return 5;
}
const jobs: Job[] = [];
for (let i = 0; i < N; i++) {
  const s = STRATS[i % STRATS.length];
  // cooperation is mutual; otherwise Lina rotates through strategies on a different cycle
  const l = s === 'cooperation' ? 'cooperation' : STRATS[Math.floor(i / STRATS.length) % STRATS.length];
  jobs.push({ i, seed: `${PREFIX}-${i}`, difficulty: DIFFS[Math.floor(i / 7) % DIFFS.length], years: pickYears(i), saud: s, lina: l === 'conflict' ? 'adaptive' : l });
}

const here = dirname(fileURLToPath(import.meta.url));
const results: CampaignResult[] = [];
const failures: { job: Job; error: string }[] = [];
const raw = join(OUT, 'campaigns.jsonl');
writeFileSync(raw, '');
let next = 0;
const t0 = Date.now();
await new Promise<void>((resolveAll) => {
  let active = 0;
  const spawn = () => {
    const w = new Worker(join(here, 'batch-worker.js'));
    active++;
    const feed = () => w.postMessage(next < jobs.length ? jobs[next++] : null);
    w.on('message', (m: any) => {
      if (m.ok) {
        results.push(m.result);
        appendFileSync(raw, JSON.stringify(m.result) + '\n');
      } else failures.push({ job: m.job, error: m.error });
      const done = results.length + failures.length;
      if (done % Math.max(1, Math.floor(N / 40)) === 0) console.log(`${done}/${N} campaigns (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
      feed();
    });
    w.on('exit', () => {
      active--;
      if (active === 0) resolveAll();
    });
    w.on('error', (e) => {
      failures.push({ job: jobs[next - 1], error: String(e) });
    });
    feed();
  };
  for (let k = 0; k < WORKERS; k++) spawn();
});

// ------------------------------------------------------------ aggregate
const seats: SeatResult[] = results.flatMap((r) => [r.saud, r.lina]);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const byStrat: Record<string, any> = {};
for (const s of STRATS) {
  const xs = seats.filter((x) => x.strategy === s);
  byStrat[s] = {
    n: xs.length,
    survival: pct(xs.filter((x) => x.survived).length, xs.length),
    thriving: pct(xs.filter((x) => x.thriving).length, xs.length),
    collapsed: pct(xs.filter((x) => !x.survived).length, xs.length),
    defaultRate: pct(xs.filter((x) => x.defaults > 0).length, xs.length),
    provinceRatio: Math.round(mean(xs.map((x) => x.provEnd / Math.max(1, x.provStart))) * 100) / 100,
    popRatio: Math.round(mean(xs.map((x) => x.popEnd / Math.max(1, x.popStart))) * 100) / 100,
    stability: Math.round(mean(xs.filter((x) => x.survived).map((x) => x.stability))),
    coups: pct(xs.filter((x) => x.coups > 0).length, xs.length),
    exiled: pct(xs.filter((x) => x.exiled).length, xs.length),
    restored: xs.filter((x) => x.restored).length,
  };
}
const byDiff: Record<string, any> = {};
for (const d of DIFFS) {
  const rs = results.filter((r) => r.job.difficulty === d);
  const xs = rs.flatMap((r) => [r.saud, r.lina]).filter((x) => x.strategy === 'adaptive');
  byDiff[d] = { campaigns: rs.length, adaptiveSeats: xs.length, adaptiveSurvival: pct(xs.filter((x) => x.survived).length, xs.length), adaptiveThriving: pct(xs.filter((x) => x.thriving).length, xs.length), allSurvival: pct(rs.flatMap((r) => [r.saud, r.lina]).filter((x) => x.survived).length, rs.length * 2) };
}
const byYears: Record<string, any> = {};
for (const [y] of YEARS) {
  const xs = results.filter((r) => r.job.years === y).flatMap((r) => [r.saud, r.lina]);
  byYears[y] = { seats: xs.length, survival: pct(xs.filter((x) => x.survived).length, xs.length) };
}
const invariantFailures = results.filter((r) => r.invariantErrors.length);
const summary = {
  campaigns: results.length,
  failures: failures.length,
  workers: WORKERS,
  wallSeconds: Math.round((Date.now() - t0) / 1000),
  totalTurns: results.reduce((a, r) => a + r.turns, 0),
  simulatedYears: Math.round(results.reduce((a, r) => a + r.turns, 0) / 12),
  meanMsPerTurn: Math.round((results.reduce((a, r) => a + r.ms, 0) / Math.max(1, results.reduce((a, r) => a + r.turns, 0))) * 100) / 100,
  invariantViolations: { campaigns: invariantFailures.length, samples: invariantFailures.slice(0, 10).map((r) => ({ seed: r.job.seed, errors: r.invariantErrors })) },
  byStrategy: byStrat,
  byDifficulty: byDiff,
  byCampaignLength: byYears,
  bothCrownsFell: pct(results.filter((r) => r.bothFallen || (!r.saud.survived && !r.lina.survived)).length, results.length),
  npc: {
    meanDestroyedPerCampaign: Math.round(mean(results.map((r) => r.npcDestroyed)) * 100) / 100,
    campaignsWithNpcDestroyed: pct(results.filter((r) => r.npcDestroyed > 0).length, results.length),
    meanGrew: Math.round(mean(results.map((r) => r.npcGrew)) * 100) / 100,
    meanShrank: Math.round(mean(results.map((r) => r.npcShrank)) * 100) / 100,
    meanRegimesSpawned: Math.round(mean(results.map((r) => r.regimesSpawned)) * 100) / 100,
  },
  battles: { total: results.reduce((a, r) => a + r.battles, 0), smallerSideWon: results.reduce((a, r) => a + r.smallerWon, 0) },
  events: Object.fromEntries(Object.keys(results[0]?.stats ?? {}).map((k) => [k, results.reduce((a, r) => a + (r.stats as any)[k], 0)])),
  failuresSample: failures.slice(0, 5),
};
const checks = {
  'no invariant violations (money, population, ranges)': invariantFailures.length === 0,
  'no campaign crashed': failures.length === 0,
  'adaptive rulers survive more often than irrational ones': byStrat.adaptive.survival > byStrat.irrational.survival,
  'adaptive rulers survive more often than reckless borrowers': byStrat.adaptive.survival >= byStrat.borrowing.survival,
  'adaptive rulers survive more often than extreme taxers': byStrat.adaptive.survival > byStrat.extremeTax.survival,
  'reckless play can cause genuine collapse (irrational collapse > 0)': byStrat.irrational.collapsed > 0,
  'intelligent play does not guarantee survival (adaptive survival < 100%)': byStrat.adaptive.survival < 100,
  'no single strategy guarantees thriving': STRATS.every((s) => byStrat[s].thriving < 100),
  'NPC realms can be destroyed': summary.npc.campaignsWithNpcDestroyed > 0,
  'NPC realms can expand': summary.npc.meanGrew > 0,
  'smaller armies sometimes win battles': summary.battles.smallerSideWon > 0,
  'both crowns can fall in the same campaign': summary.bothCrownsFell > 0,
};
writeFileSync(join(OUT, 'summary.json'), JSON.stringify({ summary, checks }, null, 2));
const lines: string[] = [];
lines.push(`# Batch simulation report`, '', `${summary.campaigns} campaigns, ${summary.simulatedYears} simulated years, ${summary.totalTurns} turns, ${summary.wallSeconds}s on ${WORKERS} workers (${summary.meanMsPerTurn} ms/turn).`, '');
lines.push('## Checks', ...Object.entries(checks).map(([k, v]) => `- ${v ? 'PASS' : 'FAIL'} — ${k}`), '');
lines.push('## By ruler strategy (per crown)', '', '| strategy | n | survived % | thriving % | collapsed % | defaulted % | provinces end/start | pop end/start | coup % | exiled % |', '|---|---|---|---|---|---|---|---|---|---|');
for (const s of STRATS) {
  const b = byStrat[s];
  lines.push(`| ${s} | ${b.n} | ${b.survival} | ${b.thriving} | ${b.collapsed} | ${b.defaultRate} | ${b.provinceRatio} | ${b.popRatio} | ${b.coups} | ${b.exiled} |`);
}
lines.push('', '## By difficulty', '', '| difficulty | campaigns | adaptive survival % | adaptive thriving % | all crowns survival % |', '|---|---|---|---|---|');
for (const d of DIFFS) lines.push(`| ${d} | ${byDiff[d].campaigns} | ${byDiff[d].adaptiveSurvival} | ${byDiff[d].adaptiveThriving} | ${byDiff[d].allSurvival} |`);
lines.push('', '## By campaign length', '', '| years | crowns | survival % |', '|---|---|---|');
for (const [y] of YEARS) lines.push(`| ${y} | ${byYears[y].seats} | ${byYears[y].survival} |`);
lines.push('', '## World', '', '```json', JSON.stringify({ npc: summary.npc, battles: summary.battles, events: summary.events, bothCrownsFellPct: summary.bothCrownsFell, invariantViolations: summary.invariantViolations.campaigns }, null, 2), '```');
writeFileSync(join(OUT, 'report.md'), lines.join('\n'));
console.log(lines.join('\n'));
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
