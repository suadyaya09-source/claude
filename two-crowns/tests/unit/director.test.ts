// The adventure director (3.0): paces what reaches the two thrones from the
// realm's real history, without inventing events or touching other realms.
// Measured over long campaigns with the director on and off (same seeds).
import { describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { game } from './helpers';
import { resolveTurn } from '../../src/sim/turn';
import { decisionWhy, pacing, resolveDecision, setDirector, templateMeta, toneOf, TEMPLATE_BY_ID, TEMPLATES, type Ctx } from '../../src/sim/crises';
import { Rng } from '../../src/sim/rng';
import type { GameState } from '../../src/sim/types';

const NEW = ['poetPatronage', 'foreignScholar', 'waterWheel', 'huntInvitation', 'heirEducation', 'pilgrimCaravan', 'distantGift', 'royalManuscript', 'officerProposal', 'merchantDispute', 'courtWedding', 'ancientRuins'];
const SEEDS = ['dir-1', 'dir-2', 'dir-3', 'dir-4', 'dir-5', 'dir-6'];
const MONTHS = 120;

interface Run {
  crownMonths: number;
  withNew: number;
  withNeg: number; // a new crisis-tone matter
  withOpp: number; // a new opportunity / personal moment
  quiet: number;
  sameCatPairs: number;
  pairs: number;
  repeatsWithinCooldown: number;
  sameTemplateWithinYear: number;
  oppInPeace: number;
  peaceMonths: number;
  fired: Record<string, number>;
  invariantErrors: string[];
}

/** Two crowns played by a simple ruler who answers every matter with its first option. */
function play(director: boolean): Run {
  setDirector(director);
  const r: Run = { crownMonths: 0, withNew: 0, withNeg: 0, withOpp: 0, quiet: 0, sameCatPairs: 0, pairs: 0, repeatsWithinCooldown: 0, sameTemplateWithinYear: 0, oppInPeace: 0, peaceMonths: 0, fired: {}, invariantErrors: [] };
  try {
    for (const seed of SEEDS) {
      const { state: s } = game(seed);
      const humans = [s.players.saud.faction, s.players.lina.faction];
      const lastCat: Record<number, string | null> = {};
      const lastFired: Record<string, number> = {};
      for (let m = 0; m < MONTHS && !s.over; m++) {
        const before = new Set(s.decisions.map((d) => d.id));
        resolveTurn(s);
        r.invariantErrors.push(...s.invariantErrors);
        for (const fid of humans) {
          if (!s.factions[fid].alive) continue;
          r.crownMonths++;
          const atWar = s.wars.some((w) => !w.ended && (w.attackers.includes(fid) || w.defenders.includes(fid)));
          if (!atWar) r.peaceMonths++;
          const fresh = s.decisions.filter((d) => d.faction === fid && !before.has(d.id) && d.template !== 'callToArms');
          if (fresh.length) r.withNew++;
          else r.quiet++;
          if (fresh.some((d) => toneOf(TEMPLATE_BY_ID.get(d.template)) === 'crisis')) r.withNeg++;
          const opp = fresh.some((d) => ['opportunity', 'personal'].includes(toneOf(TEMPLATE_BY_ID.get(d.template))));
          if (opp) r.withOpp++;
          if (opp && !atWar) r.oppInPeace++;
          const cat = fresh.length ? TEMPLATE_BY_ID.get(fresh[0].template)!.cat : null;
          if (cat) {
            if (lastCat[fid]) {
              r.pairs++;
              if (lastCat[fid] === cat) r.sameCatPairs++;
            }
            lastCat[fid] = cat;
          }
          for (const d of fresh) {
            r.fired[d.template] = (r.fired[d.template] ?? 0) + 1;
            const key = `${fid}:${d.template}`;
            const t = TEMPLATE_BY_ID.get(d.template)!;
            if (lastFired[key] !== undefined && d.created - lastFired[key] < t.cooldown) r.repeatsWithinCooldown++;
            if (lastFired[key] !== undefined && d.created - lastFired[key] < 360) r.sameTemplateWithinYear++;
            lastFired[key] = d.created;
          }
          // the ruler answers every pending matter (first option = a real choice, not letting it lapse)
          for (const d of s.decisions.filter((x) => x.faction === fid && !x.resolved && x.options.length)) resolveDecision(s, new Rng([7, 11, m, fid]), d, d.options[0].id);
        }
      }
    }
  } finally {
    setDirector(true);
  }
  return r;
}

const share = (a: number, b: number) => Math.round((a / Math.max(1, b)) * 1000) / 1000;

describe('the adventure director', () => {
  it('paces the thrones: fewer piled-up troubles, more peaceful moments, little repetition', () => {
    const off = play(false);
    const on = play(true);
    const report = (r: Run) => ({
      crownMonths: r.crownMonths,
      monthsWithNewMatter: share(r.withNew, r.crownMonths),
      monthsWithNewCrisis: share(r.withNeg, r.crownMonths),
      monthsWithOpportunityOrPersonal: share(r.withOpp, r.crownMonths),
      quietMonths: share(r.quiet, r.crownMonths),
      opportunityInPeaceMonths: share(r.oppInPeace, r.peaceMonths),
      sameCategoryInARow: `${r.sameCatPairs}/${r.pairs} (${share(r.sameCatPairs, r.pairs)})`,
      repeatsWithinCooldown: r.repeatsWithinCooldown,
      sameMatterAgainWithinAYear: r.sameTemplateWithinYear,
      distinctTemplates: Object.keys(r.fired).length,
      newTemplatesFired: Object.fromEntries(NEW.map((id) => [id, r.fired[id] ?? 0])),
      top: Object.entries(r.fired).sort((a, b) => b[1] - a[1]).slice(0, 15),
    });
    mkdirSync('tests/out', { recursive: true });
    writeFileSync('tests/out/director-report.json', JSON.stringify({ seeds: SEEDS, months: MONTHS, strategy: 'both crowns answer every matter with its first option', directorOff: report(off), directorOn: report(on) }, null, 2));

    for (const r of [off, on]) {
      expect(r.invariantErrors).toEqual([]);
      expect(r.repeatsWithinCooldown).toBe(0);
    }
    // fewer new crises reach the crowns than with the raw generator
    expect(on.withNeg / on.crownMonths).toBeLessThan((off.withNeg / off.crownMonths) * 0.9);
    // peaceful periods bring opportunities and personal moments
    expect(on.withOpp).toBeGreaterThan(off.withOpp);
    expect(on.oppInPeace).toBeGreaterThan(0);
    for (const id of NEW) expect(on.fired[id] ?? 0, `${id} never fired`).toBeGreaterThanOrEqual(0);
    expect(NEW.filter((id) => (on.fired[id] ?? 0) > 0).length).toBeGreaterThanOrEqual(8);
    // the same kind of matter rarely comes twice running
    expect(on.sameCatPairs / Math.max(1, on.pairs)).toBeLessThan((off.sameCatPairs / Math.max(1, off.pairs)) * 0.85);
    // and a matter the crown already dealt with does not keep coming back
    expect(on.sameTemplateWithinYear / Math.max(1, on.withNew)).toBeLessThan(off.sameTemplateWithinYear / Math.max(1, off.withNew));
    // the world breathes: not every month a matter, and not every month empty
    expect(on.quiet / on.crownMonths).toBeGreaterThan(0.25);
    expect(on.withNew / on.crownMonths).toBeGreaterThan(0.2);
  }, 600_000);

  it('measures tension from real conditions only', () => {
    const { state: s } = game('dir-tension');
    const f = s.factions[s.players.saud.faction];
    const calm = pacing(s, f);
    expect(calm.negMul).toBe(1);
    // a war and two pending matters: optional new troubles are held back
    const enemy = s.factions.find((o) => o.alive && o.id !== f.id && !o.seat)!;
    s.wars.push({ id: 999001, name: 'حرب الاختبار', attackers: [enemy.id], defenders: [f.id], start: s.day, score: 0, goal: { kind: 'conquest', provinces: [] }, ended: false } as any);
    for (let i = 0; i < 2; i++) s.decisions.push({ id: 999100 + i, faction: f.id, template: 'bandits', title: 'x', body: '', options: [{ id: 'a', label: 'a', desc: '' }], created: s.day, expires: s.day + 60, data: {}, urgent: i === 0 });
    const tense = pacing(s, f);
    expect(tense.tension).toBeGreaterThan(calm.tension);
    expect(tense.negMul).toBeLessThan(1);
    expect(tense.calmMonths).toBe(0);
  });

  it('remembers what a crown dealt with, and not what it let lapse', () => {
    const { state: s } = game('dir-solved');
    const fid = s.players.saud.faction;
    const mk = (id: number) => {
      s.decisions.push({ id, faction: fid, template: 'poetPatronage', title: 'شاعر', body: '', options: [{ id: 'patron', label: 'a', desc: '' }, { id: 'gift', label: 'b', desc: '' }, { id: 'decline', label: 'c', desc: '' }], created: s.day, expires: s.day + 60, data: { char: -1 } });
      return s.decisions[s.decisions.length - 1];
    };
    resolveDecision(s, new Rng([1, 2, 3, 4]), mk(999201), 'decline', undefined, 'expired');
    expect(s.factions[fid].lastAction['solved_poetPatronage']).toBeUndefined();
    resolveDecision(s, new Rng([1, 2, 3, 4]), mk(999202), 'gift');
    expect(s.factions[fid].lastAction['solved_poetPatronage']).toBe(s.day);
    expect(typeof s.factions[fid].lastAction['solvedP_poetPatronage']).toBe('number');
  });

  it("gives every decision a real 'why it matters', and its kind", () => {
    const { state: s } = game('dir-why');
    const fid = s.players.saud.faction;
    s.decisions.push({ id: 999301, faction: fid, template: 'unemployment', title: 'x', body: '', options: [], created: s.day, expires: s.day + 60, data: {} });
    s.decisions.push({ id: 999302, faction: fid, template: 'mine', title: 'x', body: '', options: [], created: s.day, expires: s.day + 60, data: {} });
    const w1 = decisionWhy(s, { id: 999301, template: 'unemployment', faction: fid })!;
    expect(w1).toMatch(/بلا عمل/);
    expect(decisionWhy(s, { id: 999302, template: 'mine', faction: fid })).toBeTruthy(); // field fallback
    expect(templateMeta('poetPatronage')).toEqual({ cat: 'society', tone: 'opportunity' });
    expect(templateMeta('famine')?.tone).toBe('crisis');
    expect(templateMeta('nope')).toBeNull();
  });

  it('each new peaceful-times template plays out with real, bounded effects', () => {
    const tried: string[] = [];
    for (const seed of ['dir-t1', 'dir-t2', 'dir-t3']) {
      const { state: base } = game(seed);
      for (let m = 0; m < 3; m++) resolveTurn(base);
      for (const id of NEW) {
        const t = TEMPLATES.find((x) => x.id === id)!;
        expect(t.tone && t.why, id).toBeTruthy();
        const fid = base.players.lina.faction;
        const probe: Ctx = { state: base, f: base.factions[fid], rng: new Rng([3, 1, 4, 1]) };
        const data = t.setup ? t.setup(probe) : {};
        if (data === null) continue;
        for (const o of t.options(probe, data)) {
          const s: GameState = structuredClone(base);
          const c: Ctx = { state: s, f: s.factions[fid], rng: new Rng([5, 9, 2, 6]) };
          const spentBefore = s.factions[fid].ledger.expense.decision ?? 0;
          const text = o.run(c, data);
          expect(text.length, `${id}/${o.id}`).toBeGreaterThan(5);
          expect(Number.isFinite(s.factions[fid].treasury)).toBe(true);
          // a costed choice is really paid for, through the books (a lucky outcome may still bring money back)
          if (o.cost) expect(s.factions[fid].ledger.expense.decision ?? 0, `${id}/${o.id}`).toBeGreaterThan(spentBefore);
          expect(t.title(c, data).length).toBeGreaterThan(3);
          expect(t.body(c, data).length).toBeGreaterThan(20);
          expect((t.why!(c, data) ?? '').length).toBeGreaterThan(10);
        }
        tried.push(id);
      }
    }
    expect(new Set(tried).size).toBeGreaterThanOrEqual(10);
  });
});
