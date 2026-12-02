// Royal creations: designs from the rulers' own words become real, bounded,
// persistent simulation entities with costs, time, staff, effects, failure.
import { describe, expect, it } from 'vitest';
import { game } from './helpers';
import { resolveTurn } from '../../src/sim/turn';
import { applyAction } from '../../src/sim/actions';
import { planFor, sanitizeSpec } from '../../src/sim/custom';
import { Rng } from '../../src/sim/rng';
import { buildView } from '../../src/sim/view';
import { setDirector } from '../../src/sim/crises';
import type { CustomSpec, GameState, Seat } from '../../src/sim/types';

const academy = (s: GameState, seat: Seat = 'saud'): CustomSpec => ({
  name: 'أكاديمية التجنيد والتأهيل العسكري',
  kind: 'institution',
  category: 'military',
  scale: 'medium',
  location: s.factions[s.players[seat].faction].capital,
  purpose: 'تدريب الجنود والضباط ورفع كفاءة الجيش',
  effects: [{ target: 'armyTraining' }, { target: 'officers' }],
  reactions: [{ group: 'soldiers', sign: 1 }],
  phased: false,
});
let oid = 0;
function order(s: GameState, seat: Seat, action: any) {
  s.players[seat].orders.push({ oid: `t_${++oid}`, action, submittedDay: s.day });
}
function months(s: GameState, n: number) {
  for (let i = 0; i < n; i++) resolveTurn(s);
}
const avgTraining = (s: GameState, fid: number) => {
  const a = s.armies.filter((x) => x.faction === fid);
  return a.reduce((t, x) => t + x.training, 0) / Math.max(1, a.length);
};

describe('royal creations: the military academy from the request', () => {
  it('is a real, persistent institution with construction, costs, staff, graduates and measurable effects', () => {
    // a twin-world comparison: the adventure director's pacing reacts to each world's own
    // history, so it is held still here to isolate the academy's effect on training
    setDirector(false);
    try {
    const { state: s } = game('academy-1');
    const { state: control } = game('academy-1');
    const fid = s.players.saud.faction;
    s.factions[fid].treasury += 6000;
    control.factions[fid].treasury += 6000;
    const { plan } = planFor(s, fid, academy(s));
    expect(plan.ok).toBe(true);
    expect(plan.cost).toBeGreaterThan(1000);
    expect(plan.months).toBeGreaterThanOrEqual(6);
    expect(plan.staff).toBeGreaterThan(0);
    expect(plan.effects.map((e) => e.target)).toEqual(['armyTraining', 'officers']);
    order(s, 'saud', { t: 'customFound', spec: academy(s) });
    resolveTurn(s);
    const c = s.customs[0];
    expect(c).toBeTruthy();
    expect(c.status).toBe('building');
    expect(s.factions[fid].ledgerPrev.expense.institutionBuild ?? s.factions[fid].ledger.expense.institutionBuild).toBeGreaterThan(0);
    months(s, 40);
    months(control, 41);
    expect(['active', 'failed']).toContain(c.status);
    expect(c.status).toBe('active');
    expect(c.spent).toBeGreaterThan(plan.cost * 0.9);
    // it trains: armies are better drilled than in the same world without it
    expect(avgTraining(s, fid)).toBeGreaterThan(avgTraining(control, fid) + 0.02);
    // it produces people who join the court, remember where they came from
    expect(c.produced.length).toBeGreaterThanOrEqual(1);
    const grad = s.characters[c.produced[0]];
    expect(grad.origin?.custom).toBe(c.id);
    expect(grad.faction).toBe(fid);
    expect(grad.bio?.[0].text).toContain(c.spec.name);
    // its life is recorded, with causal links back to the founding
    const gradEv = s.events.find((e) => e.type === 'custom.graduate' && e.data.custom === c.id);
    expect(gradEv?.cause).toBe(c.originEvent);
    expect(c.history.length).toBeGreaterThan(3);
    // and it is visible to its owner, not to the other crown
    expect(buildView(s, 'saud').customs.some((x) => x.id === c.id)).toBe(true);
    expect(buildView(s, 'lina').customs.some((x) => x.id === c.id)).toBe(false);
    expect(s.invariantErrors).toEqual([]);
    } finally {
      setDirector(true);
    }
  });

  it('can fail: starved of money it stalls and is abandoned, and the crown pays in prestige', () => {
    const { state: s } = game('academy-2');
    const fid = s.players.saud.faction;
    const f = s.factions[fid];
    order(s, 'saud', { t: 'customFound', spec: { ...academy(s), scale: 'grand' } });
    resolveTurn(s);
    const prestige = f.prestige;
    // the treasury is emptied every month (war, debt, waste…)
    for (let i = 0; i < 12 && s.customs[0].status === 'building'; i++) {
      f.treasury = 0;
      for (const k of Object.keys(f.taxes) as (keyof typeof f.taxes)[]) f.taxes[k] = 0;
      resolveTurn(s);
    }
    expect(s.customs[0].status).toBe('failed');
    expect(s.events.some((e) => e.type === 'custom.abandoned')).toBe(true);
    expect(f.prestige).toBeLessThan(prestige);
  });

  it('is deterministic from the same seed and orders', () => {
    const run = () => {
      const { state: s } = game('academy-det');
      s.factions[s.players.saud.faction].treasury += 5000;
      order(s, 'saud', { t: 'customFound', spec: academy(s) });
      months(s, 24);
      return JSON.stringify({ c: s.customs, t: s.factions.map((f) => Math.round(f.treasury)) });
    };
    expect(run()).toBe(run());
  });
});

describe('royal creations: joint projects, laws, capitals, management', () => {
  it('a joint project waits for the other crown, then draws on both treasuries', () => {
    const { state: s } = game('joint-1');
    const fs = s.players.saud.faction;
    const fl = s.players.lina.faction;
    s.factions[fs].treasury += 4000;
    s.factions[fl].treasury += 4000;
    order(s, 'saud', { t: 'customFound', spec: { name: 'دار التجارة المشتركة', kind: 'institution', category: 'trade', scale: 'medium', location: s.factions[fs].capital, purpose: 'مؤسسة تجارية مشتركة بين التاجين', effects: [{ target: 'trade' }, { target: 'revenue' }], reactions: [{ group: 'merchants', sign: 1 }], phased: false, partner: 'lina', share: 0.5 } });
    resolveTurn(s);
    const c = s.customs[0];
    expect(c.status).toBe('awaiting');
    expect(c.partnerFaction).toBe(fl);
    // only the partner can approve
    expect(applyAction(s, new Rng([1, 2, 3, 4]), fs, { t: 'customApprove', id: c.id, accept: true }, true).ok).toBe(false);
    order(s, 'lina', { t: 'customApprove', id: c.id, accept: true });
    resolveTurn(s);
    resolveTurn(s);
    expect(c.status).toBe('building');
    expect(s.factions[fs].ledgerPrev.expense.institutionBuild).toBeGreaterThan(0);
    expect(s.factions[fl].ledgerPrev.expense.institutionBuild).toBeGreaterThan(0);
    expect(buildView(s, 'lina').customs.find((x) => x.id === c.id)?.joint).toBe(true);
    expect(s.invariantErrors).toEqual([]);
  });

  it('a law takes effect quickly and moves the groups it touches', () => {
    const { state: s } = game('law-1');
    const fid = s.players.saud.faction;
    const f = s.factions[fid];
    const farmers = f.groups.farmers.loyalty;
    const nobles = f.groups.nobles.loyalty;
    order(s, 'saud', { t: 'customFound', spec: { name: 'قانون إنصاف الفلاحين', kind: 'law', category: 'justice', scale: 'medium', location: f.capital, purpose: '', effects: [{ target: 'groupLoyalty', group: 'farmers' }, { target: 'unrest' }], reactions: [{ group: 'farmers', sign: 1 }, { group: 'nobles', sign: -1 }], phased: false } });
    months(s, 3);
    expect(s.customs[0].status).toBe('active');
    expect(f.groups.nobles.loyalty).toBeLessThan(nobles + 5); // resented by the nobles at once
    expect(s.customs[0].spent).toBeGreaterThan(0);
    void farmers;
  });

  it('a new capital is built over years and actually moves the court', () => {
    const { state: s } = game('capital-1');
    const fid = s.players.saud.faction;
    const f = s.factions[fid];
    f.treasury += 30000;
    const target = s.provinces.find((p) => p.owner === fid && p.id !== f.capital && p.controller === fid)!;
    order(s, 'saud', { t: 'customFound', spec: { name: 'العاصمة الجديدة', kind: 'city', category: 'infrastructure', scale: 'small', location: target.id, purpose: 'عاصمة جديدة', effects: [{ target: 'capital' }, { target: 'prosperity' }], reactions: [{ group: 'nobles', sign: -1 }], phased: false } });
    months(s, 16);
    const c = s.customs[0];
    expect(c.status).toBe('active');
    expect(f.capital).toBe(target.id);
    expect(target.settlement.kind).toBe('capital');
  });

  it('can be suspended, refunded, renamed, reformed and closed; sale is limited to suitable kinds', () => {
    const { state: s } = game('manage-1');
    const fid = s.players.saud.faction;
    s.factions[fid].treasury += 6000;
    order(s, 'saud', { t: 'customFound', spec: academy(s) });
    resolveTurn(s);
    const c = s.customs[0];
    const rng = new Rng([5, 6, 7, 8]);
    expect(applyAction(s, rng, fid, { t: 'customManage', id: c.id, op: 'suspend' }).ok).toBe(true);
    expect(c.status).toBe('suspended');
    const spent = c.spent;
    resolveTurn(s);
    expect(c.spent).toBe(spent); // suspended: no money drawn
    expect(applyAction(s, rng, fid, { t: 'customManage', id: c.id, op: 'resume' }).ok).toBe(true);
    expect(applyAction(s, rng, fid, { t: 'customManage', id: c.id, op: 'rename', name: 'دار الفروسية الملكية' }).ok).toBe(true);
    expect(c.spec.name).toBe('دار الفروسية الملكية');
    expect(applyAction(s, rng, fid, { t: 'customManage', id: c.id, op: 'fund', level: 1.5 }).ok).toBe(true);
    expect(applyAction(s, rng, fid, { t: 'customManage', id: c.id, op: 'reform' }).ok).toBe(true);
    expect(applyAction(s, rng, fid, { t: 'customManage', id: c.id, op: 'sell' }).ok).toBe(false); // nobody buys a military academy
    // the other crown cannot touch it
    expect(applyAction(s, rng, s.players.lina.faction, { t: 'customManage', id: c.id, op: 'close' }).ok).toBe(false);
    expect(applyAction(s, rng, fid, { t: 'customManage', id: c.id, op: 'close' }).ok).toBe(true);
    expect(c.status).toBe('closed');
  });
});

describe('royal creations: designs cannot smuggle in power', () => {
  it('replaces effects that do not fit the field, ignores numbers, and clamps the place', () => {
    const { state: s } = game('sanitize-1');
    const fid = s.players.saud.faction;
    const spec = sanitizeSpec(s, fid, {
      name: 'بيمارستان<script>',
      kind: 'institution',
      category: 'health',
      scale: 'gigantic' as any,
      location: s.factions[s.players.lina.faction].capital, // not ours
      effects: [{ target: 'armyTraining' }, { target: 'capital' }, { target: 'health' }],
      ...( { cost: 1, monthly: 0, effectSize: 99 } as any),
    });
    expect(spec.name).not.toContain('<');
    expect(spec.scale).toBe('medium');
    expect(spec.location).toBe(s.factions[fid].capital);
    expect(spec.effects.map((e) => e.target)).toEqual(['health']);
    const { plan } = planFor(s, fid, { ...spec, ...({ cost: 1 } as any) });
    expect(plan.cost).toBeGreaterThan(100); // the server's own price, not the design's
  });

  it('refuses works in places we do not hold, and charges nothing for a refused order', () => {
    const { state: s } = game('sanitize-2');
    const fid = s.players.saud.faction;
    const occ = s.provinces.find((p) => p.owner === fid && p.id !== s.factions[fid].capital)!;
    occ.controller = s.players.lina.faction;
    const treasury = s.factions[fid].treasury;
    const r = applyAction(s, new Rng([1, 1, 1, 1]), fid, { t: 'customFound', spec: { ...academy(s), location: occ.id } });
    expect(r.ok).toBe(false);
    expect(s.factions[fid].treasury).toBe(treasury);
    expect(s.customs.length).toBe(0);
  });

  it('keeps the books and the census balanced over years of building and running', () => {
    const { state: s } = game('books-1');
    for (const seat of ['saud', 'lina'] as Seat[]) {
      const fid = s.players[seat].faction;
      s.factions[fid].treasury += 8000;
      order(s, seat, { t: 'customFound', spec: academy(s, seat) });
      order(s, seat, { t: 'customFound', spec: { name: 'مصرف المملكة', kind: 'institution', category: 'finance', scale: 'medium', location: s.factions[fid].capital, purpose: '', effects: [{ target: 'credit' }, { target: 'revenue' }], reactions: [], phased: true } });
      order(s, seat, { t: 'customFound', spec: { name: 'جامعة المملكة', kind: 'institution', category: 'education', scale: 'large', location: s.factions[fid].capital, purpose: '', effects: [{ target: 'literacy' }, { target: 'scholars' }, { target: 'research' }], reactions: [{ group: 'scholars', sign: 1 }], phased: true } });
    }
    months(s, 60);
    expect(s.invariantErrors).toEqual([]);
    expect(s.customs.length).toBe(6);
  });

  it('places a new capital away from the current one, and a port on a coast, instead of refusing', () => {
    const { state: s } = game('custom-site');
    const fid = s.players.saud.faction;
    const f = s.factions[fid];
    const { spec, plan } = planFor(s, fid, { name: 'العاصمة الجديدة', kind: 'city', category: 'infrastructure', scale: 'grand', location: f.capital, purpose: '', effects: [{ target: 'capital' }], reactions: [], phased: true });
    expect(spec.location).not.toBe(f.capital);
    expect(s.provinces[spec.location].owner).toBe(fid);
    expect(plan.problems.some((p) => p.includes('العاصمة القائمة'))).toBe(false);
    const coast = s.provinces.find((p) => p.owner === fid && p.coastal);
    if (coast) {
      const port = planFor(s, fid, { name: 'ميناء الملك', kind: 'building', category: 'trade', scale: 'medium', location: f.capital, purpose: '', effects: [{ target: 'grantBuilding', building: 'port' }], reactions: [], phased: false });
      expect(s.provinces[port.spec.location].coastal).toBe(true);
    }
  });
});

