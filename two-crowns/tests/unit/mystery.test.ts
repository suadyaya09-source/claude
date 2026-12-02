// Historical mysteries: they open only from something real, their truth never
// changes, clues come only from the method they belong to, the crown's view
// never carries the answer, and an accusation has real, final consequences.
import { describe, expect, it } from 'vitest';
import { game } from './helpers';
import { resolveTurn } from '../../src/sim/turn';
import { applyAction } from '../../src/sim/actions';
import { mysteriesView, mysteryStep, narrateMystery, startMystery } from '../../src/sim/mystery';
import { Rng } from '../../src/sim/rng';
import type { Character, GameState, Mystery } from '../../src/sim/types';

const R = (n = 1) => new Rng([n, 2, 3, 4]);
let oid = 0;
const order = (s: GameState, action: any) => s.players.saud.orders.push({ oid: `my_${++oid}`, action, submittedDay: s.day });

function clean(s: GameState, fid: number) {
  for (const c of s.characters) if (c.faction === fid && (c.secret === 'embezzler' || c.secret === 'foreignAgent')) c.secret = 'none';
  s.plots = s.plots.filter((p) => p.faction !== fid);
}
function court(s: GameState, fid: number): Character[] {
  const f = s.factions[fid];
  return s.characters.filter((c) => c.alive && c.faction === fid && c.imprisonedBy < 0 && !c.exiled && c.id !== f.ruler && !['ruler', 'consort', 'heir'].includes(c.role) && (!!c.office || ['minister', 'commander', 'noble', 'merchant', 'courtier'].includes(c.role)));
}
function withEmbezzler(seed: string) {
  const { state: s } = game(seed);
  const fid = s.players.saud.faction;
  clean(s, fid);
  const culprit = court(s, fid).find((c) => c.office && c.office !== 'intelligence' && c.office !== 'justice')!;
  culprit.secret = 'embezzler';
  culprit.wealth = 1500;
  const m = startMystery(s, R(), fid)!;
  return { s, fid, culprit, m };
}
function sharpSpy(s: GameState, fid: number) {
  const spy = s.characters.find((c) => c.id === s.factions[fid].council.intelligence);
  if (spy) {
    spy.stats.itg = 20;
    spy.secret = 'none';
  }
}

describe('mysteries arise only from real facts', () => {
  it('never open without a real culprit', () => {
    const { state: s } = game('mys-none');
    const fid = s.players.saud.faction;
    clean(s, fid);
    expect(startMystery(s, R(), fid)).toBeNull();
    for (let i = 0; i < 300; i++) mysteryStep(s, R(i + 1));
    expect(s.mysteries.filter((m) => m.faction === fid)).toEqual([]);
  });

  it('open from an embezzling official, an undiscovered plot, or a foreign agent — with the real person as culprit', () => {
    const a = withEmbezzler('mys-kinds');
    expect(a.m.kind).toBe('missingFunds');
    expect(a.m.truth.culprit).toBe(a.culprit.id);
    expect(a.m.truth.amount).toBeGreaterThan(0);
    expect(a.m.truth.amount).toBeLessThanOrEqual(a.culprit.wealth);
    expect(a.m.suspects.map((x) => x.char)).toContain(a.culprit.id);
    expect(a.m.suspects.length).toBeGreaterThanOrEqual(3);
    expect(a.m.evidence.length).toBeGreaterThanOrEqual(5);
    expect(a.m.evidence.some((e) => !e.reliable)).toBe(true);
    // conspiracy from a real plot
    const { state: s } = game('mys-plot');
    const fid = s.players.saud.faction;
    clean(s, fid);
    const leader = court(s, fid)[0];
    s.plots.push({ id: 99_001, kind: 'coup', faction: fid, leader: leader.id, members: [], target: -1, backer: -1, progress: 20, start: s.day, discovered: [], warnings: 0 });
    const m2 = startMystery(s, R(), fid)!;
    expect(m2.kind).toBe('conspiracy');
    expect(m2.truth.culprit).toBe(leader.id);
    // a leak from a real foreign agent
    const { state: s3 } = game('mys-leak');
    const f3 = s3.players.saud.faction;
    clean(s3, f3);
    const agent = court(s3, f3)[1];
    agent.secret = 'foreignAgent';
    agent.secretTarget = s3.factions.find((f) => f.alive && f.id !== f3 && f.id !== s3.players.lina.faction)!.id;
    const m3 = startMystery(s3, R(), f3)!;
    expect(m3.kind).toBe('leak');
    expect(m3.truth.culprit).toBe(agent.id);
    expect(m3.truth.backer).toBe(agent.secretTarget);
  });
});

describe('the truth is fixed and the view never carries it', () => {
  it('keeps the same truth and clue list through months of investigation', () => {
    const { s, fid, m } = withEmbezzler('mys-persist');
    sharpSpy(s, fid);
    const truth = JSON.stringify(m.truth);
    const clues = JSON.stringify(m.evidence.map((e) => ({ id: e.id, text: e.text, points: e.points, reliable: e.reliable, method: e.method })));
    s.factions[fid].treasury += 5000;
    for (let i = 0; i < 8; i++) {
      order(s, { t: 'mysteryInvestigate', id: m.id, method: (['audit', 'witness', 'spy', 'audit'] as const)[i % 4] });
      resolveTurn(s);
      const now = s.mysteries.find((x) => x.id === m.id)!;
      if (now.status !== 'open') break;
      expect(JSON.stringify(now.truth)).toBe(truth);
      expect(JSON.stringify(now.evidence.map((e) => ({ id: e.id, text: e.text, points: e.points, reliable: e.reliable, method: e.method })))).toBe(clues);
    }
    expect(s.invariantErrors).toEqual([]);
  });

  it('reveals only clues that belong to the method used', () => {
    const { s, fid, m } = withEmbezzler('mys-method');
    sharpSpy(s, fid);
    s.factions[fid].treasury += 5000;
    for (const method of ['audit', 'audit', 'witness', 'spy'] as const) {
      const before = new Set(m.evidence.filter((e) => e.found !== undefined).map((e) => e.id));
      expect(applyAction(s, R(), fid, { t: 'mysteryInvestigate', id: m.id, method }).ok).toBe(true);
      mysteryStep(s, R(7));
      const fresh = m.evidence.filter((e) => e.found !== undefined && !before.has(e.id));
      for (const e of fresh) expect(e.method).toBe(method);
    }
    expect(m.evidence.filter((e) => e.found !== undefined).length).toBeGreaterThan(0);
    // interrogation reveals only that suspect's own answer
    const suspect = m.suspects[0].char;
    applyAction(s, R(), fid, { t: 'mysteryInvestigate', id: m.id, method: 'interrogate', suspect });
    const before = new Set(m.evidence.filter((e) => e.found !== undefined).map((e) => e.id));
    mysteryStep(s, R(9));
    const fresh = m.evidence.filter((e) => e.found !== undefined && !before.has(e.id)) as any[];
    for (const e of fresh) {
      expect(e.method).toBe('interrogate');
      expect(e.about).toBe(suspect);
    }
  });

  it("never sends the culprit, the truth or which clues are reliable while the case is open", () => {
    const { s, fid, m, culprit } = withEmbezzler('mys-view');
    sharpSpy(s, fid);
    s.factions[fid].treasury += 5000;
    for (const method of ['audit', 'witness', 'spy', 'audit'] as const) {
      applyAction(s, R(), fid, { t: 'mysteryInvestigate', id: m.id, method });
      mysteryStep(s, R(3));
    }
    const v = mysteriesView(s, fid);
    const json = JSON.stringify(v);
    expect(json).not.toMatch(/"truth"|"reliable"|"points"|"about"|"amount"/);
    const c = v.find((x) => x.id === m.id)!;
    expect(c.status).toBe('open');
    expect(c.culpritName).toBeNull();
    expect(c.recovered).toBeNull();
    expect(c.evidence.length).toBeGreaterThan(0);
    // the other crown sees nothing of it
    expect(mysteriesView(s, s.players.lina.faction).some((x) => x.id === m.id)).toBe(false);
    expect(culprit.alive).toBe(true);
  });
});

describe('accusations are final and have real consequences', () => {
  it('the right accusation solves the case, recovers the money and keeps the books clean', () => {
    const { s, fid, m, culprit } = withEmbezzler('mys-right');
    const wealth = culprit.wealth;
    const f = s.factions[fid];
    const leg = f.legitimacy;
    order(s, { t: 'mysteryAccuse', id: m.id, suspect: culprit.id });
    resolveTurn(s);
    const now = s.mysteries.find((x) => x.id === m.id)!;
    expect(now.status).toBe('solved');
    expect(culprit.imprisonedBy).toBe(fid);
    expect(culprit.exposedTo).toContain(fid);
    const recovered = f.ledgerPrev.income.recovered ?? f.ledger.income.recovered ?? 0;
    expect(recovered).toBeGreaterThan(0);
    expect(Math.round(recovered)).toBe(Math.round(wealth - culprit.wealth)); // conserved: what came back left the culprit
    expect(s.invariantErrors).toEqual([]);
    expect(f.legitimacy).toBeGreaterThanOrEqual(Math.min(100, leg) - 15); // other forces act this month; the accusation itself adds
    const v = mysteriesView(s, fid).find((x) => x.id === m.id)!;
    expect(v.culpritName).toBe(culprit.name);
    expect(v.recovered).toBeGreaterThan(0);
    const ev = s.events.find((e) => e.type === 'mystery.solved')!;
    expect(ev.cinematic).toBe('mystery');
    expect(narrateMystery(s, ev, fid)!.text).toContain(culprit.name);
  });

  it('the wrong accusation imprisons an innocent, angers their kin, and leaves the truth and the culprit untouched', () => {
    const { s, fid, m, culprit } = withEmbezzler('mys-wrong');
    const innocent = s.characters.find((c) => c.id === m.suspects.find((x) => x.char !== culprit.id)!.char)!;
    const kin = s.characters.filter((c) => c.alive && c.faction === fid && c.family === innocent.family && c.id !== innocent.id);
    const truth = JSON.stringify(m.truth);
    const f = s.factions[fid];
    f.legitimacy = 60;
    const r = applyAction(s, R(), fid, { t: 'mysteryAccuse', id: m.id, suspect: innocent.id });
    expect(r.ok).toBe(true);
    expect(m.status).toBe('wrong');
    expect(innocent.imprisonedBy).toBe(fid);
    expect(f.legitimacy).toBeLessThan(60);
    for (const k of kin) expect(k.memories.some((x) => x.kind === 'kinImprisoned')).toBe(true);
    expect(JSON.stringify(m.truth)).toBe(truth);
    expect(culprit.imprisonedBy).toBe(-1);
    expect(culprit.secret).toBe('embezzler');
    // the crown is not told it was wrong: the view only says the case closed with an accusation
    const v = mysteriesView(s, fid).find((x) => x.id === m.id)!;
    expect(v.status).toBe('accused');
    expect(JSON.stringify(v)).not.toContain('wrong');
    expect(v.culpritName).toBeNull();
    // the result message is the same as for a right accusation
    expect(r.msg).toBe(`اتُّهم ${innocent.name} و${innocent.gender === 'f' ? 'سُجنت' : 'سُجن'}.`);
    // closed cases accept no more orders
    expect(applyAction(s, R(), fid, { t: 'mysteryAccuse', id: m.id, suspect: culprit.id }).ok).toBe(false);
  });

  it('interrogating an innocent costs their goodwill', () => {
    const { s, fid, m, culprit } = withEmbezzler('mys-interrogate');
    const innocent = s.characters.find((c) => c.id === m.suspects.find((x) => x.char !== culprit.id)!.char)!;
    const op = innocent.opinionOfRuler;
    applyAction(s, R(), fid, { t: 'mysteryInvestigate', id: m.id, method: 'interrogate', suspect: innocent.id });
    mysteryStep(s, R(4));
    expect(innocent.opinionOfRuler).toBeLessThan(op);
    expect(innocent.memories.some((x) => x.kind === 'interrogated')).toBe(true);
  });

  it('refuses accusations outside the suspects and investigations it cannot pay for', () => {
    const { s, fid, m } = withEmbezzler('mys-refuse');
    const outsider = s.characters.find((c) => c.alive && c.faction === fid && !m.suspects.some((x) => x.char === c.id) && c.id !== s.factions[fid].ruler)!;
    expect(applyAction(s, R(), fid, { t: 'mysteryAccuse', id: m.id, suspect: outsider.id }).ok).toBe(false);
    s.factions[fid].treasury = 1;
    expect(applyAction(s, R(), fid, { t: 'mysteryInvestigate', id: m.id, method: 'spy' }).ok).toBe(false);
    // the other crown cannot touch this case
    expect(applyAction(s, R(), s.players.lina.faction, { t: 'mysteryClose', id: m.id }).ok).toBe(false);
  });
});

describe('cases end', () => {
  it('go cold after a year without progress, and can be closed by the crown', () => {
    const { s, fid, m } = withEmbezzler('mys-cold');
    (m as any).lastProgress = s.day - 400;
    mysteryStep(s, R());
    expect(m.status).toBe('cold');
    expect(s.events.some((e) => e.type === 'mystery.cold')).toBe(true);
    const b = withEmbezzler('mys-close');
    expect(applyAction(b.s, R(), b.fid, { t: 'mysteryClose', id: b.m.id }).ok).toBe(true);
    expect(b.m.status).toBe('closed');
  });

  it('are deterministic from the same seed and orders', () => {
    const run = () => {
      const { s, fid, m } = withEmbezzler('mys-det');
      s.factions[fid].treasury += 4000;
      for (let i = 0; i < 6; i++) {
        order(s, { t: 'mysteryInvestigate', id: m.id, method: (['audit', 'witness', 'spy'] as const)[i % 3] });
        resolveTurn(s);
      }
      return JSON.stringify(s.mysteries) + s.events.filter((e) => e.type.startsWith('mystery.')).map((e) => e.type + e.day).join();
    };
    oid = 0;
    const a = run();
    oid = 0;
    const b = run();
    expect(a).toBe(b);
  });

  it('can arise by themselves in a running campaign, at a low rate, never two at once', () => {
    const { state: s } = game('mys-campaign');
    const fid = s.players.saud.faction;
    const c = court(s, fid).find((x) => x.office)!;
    c.secret = 'embezzler';
    c.wealth = 2000;
    let opened = 0;
    for (let i = 0; i < 60; i++) {
      resolveTurn(s);
      const open = s.mysteries.filter((m: Mystery) => m.faction === fid && m.status === 'open');
      expect(open.length).toBeLessThanOrEqual(1);
      opened = s.mysteries.filter((m) => m.faction === fid).length;
    }
    expect(opened).toBeGreaterThanOrEqual(1);
    expect(opened).toBeLessThanOrEqual(5);
    expect(s.invariantErrors).toEqual([]);
  });
});
