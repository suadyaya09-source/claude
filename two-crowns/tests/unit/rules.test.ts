import { describe, expect, it } from 'vitest';
import { applyAction } from '../../src/sim/actions';
import { Rng } from '../../src/sim/rng';
import { buildView } from '../../src/sim/view';
import { resolveTurn } from '../../src/sim/turn';
import { interpretCommand, interpretDecision } from '../../src/sim/command';
import { exilePlayer, destroyFaction, checkRestorations } from '../../src/sim/factions';
import { migrateState } from '../../src/server/migrate';
import { STATE_VERSION, type Decision } from '../../src/sim/types';
import { decisionDecree, scopeDecisionProposals } from '../../src/server/decision-decree';
import { game } from './helpers';

const R = () => new Rng([1, 2, 3, 4]);

describe('orders respect real capacity', () => {
  it('refuses or limits what the realm cannot afford', () => {
    const { state } = game('cap');
    const f = state.factions[0];
    f.treasury = 100;
    const r1 = applyAction(state, R(), 0, { t: 'build', province: f.capital, building: 'walls' });
    expect(r1.ok).toBe(false);
    const r2 = applyAction(state, R(), 0, { t: 'recruit', province: f.capital, unit: 'cavalry', count: 50000 });
    // 100 dinars cannot raise 50,000 horsemen
    expect(r2.ok === false || r2.partial === true).toBe(true);
    const r3 = applyAction(state, R(), 0, { t: 'setTax', kind: 'land', rate: 0.95 });
    expect(r3.partial).toBe(true);
    expect(f.taxes.land).toBeLessThanOrEqual(0.35);
  });
  it("never lets one crown command the other crown's army", () => {
    const { state } = game('auth');
    const linaArmy = state.armies.find((a) => a.faction === 1)!;
    const r = applyAction(state, R(), 0, { t: 'move', armyId: linaArmy.id, target: state.factions[0].capital });
    expect(r.ok).toBe(false);
    const r2 = applyAction(state, R(), 0, { t: 'disband', armyId: linaArmy.id, unit: 'infantry', count: 10 });
    expect(r2.ok).toBe(false);
  });
  it('requires a federation before a union, and consent for joint agreements', () => {
    const { state } = game('union');
    expect(applyAction(state, R(), 0, { t: 'propose', to: 1, ptype: 'union' }).ok).toBe(false);
    expect(applyAction(state, R(), 0, { t: 'propose', to: 1, ptype: 'federation' }).ok).toBe(true);
    // nothing changes until Lina accepts
    expect(state.treaties.some((t) => t.type === 'federation')).toBe(false);
    const prop = state.proposals.find((p) => p.type === 'federation')!;
    expect(applyAction(state, R(), 1, { t: 'respond', proposalId: prop.id, accept: true }).ok).toBe(true);
    expect(state.treaties.some((t) => t.type === 'federation' && t.until > state.day)).toBe(true);
  });
  it('dry runs never change the world', () => {
    const { state } = game('dry');
    const before = JSON.stringify(state);
    applyAction(state, R(), 0, { t: 'recruit', province: state.factions[0].capital, unit: 'infantry', count: 500 }, true);
    applyAction(state, R(), 0, { t: 'loan', lender: 'merchants', amount: 1000, months: 12 }, true);
    applyAction(state, R(), 0, { t: 'declareWar', target: 2, goal: 'conquest' }, true);
    expect(JSON.stringify(state)).toBe(before);
  });
});

describe('fog of war', () => {
  it('never sends hidden information to a player', () => {
    const { state } = game('fog');
    state.players.lina.ai = true;
    for (let i = 0; i < 24; i++) resolveTurn(state);
    // plant a secret and an undiscovered plot
    const minister = state.characters.find((c) => c.faction === 0 && c.office)!;
    minister.secret = 'foreignAgent';
    minister.secretTarget = 2;
    state.plots.push({ id: 99999, kind: 'coup', faction: 0, leader: minister.id, members: [], target: state.factions[0].ruler, backer: 2, progress: 50, start: state.day, discovered: [], warnings: 0 });
    const v = buildView(state, 'saud');
    const s = JSON.stringify(v);
    for (const leak of ['"secretTarget"', '"pers"', '"plan"', '"truth"', '"rng"', '"ai":{', 'foreignAgent']) expect(s.includes(leak)).toBe(false);
    expect(v.plots.find((p: any) => p.id === 99999)).toBeUndefined();
    // the other crown's exact treasury is never in Saud's view
    const lina = v.factions[1];
    expect(lina.treasuryEst).not.toBe(String(Math.round(state.factions[1].treasury)));
    // decisions are sent without their hidden payloads
    for (const d of v.decisions) expect(d.data).toEqual({});
    // Lina's orders and private inbox are not in Saud's view
    expect(JSON.stringify(v.inbox).includes('"faction":1')).toBe(false);
  });
  it('estimates foreign armies with an error that shrinks with intelligence', () => {
    const { state } = game('est');
    const truth = state.armies.filter((a) => a.faction === 2).reduce((x, a) => x + Object.values(a.units).reduce((p, q) => p + q, 0), 0);
    state.factions[0].intel[2] = 0.05;
    const low = buildView(state, 'saud').factions[2];
    state.factions[0].intel[2] = 0.99;
    const high = buildView(state, 'saud').factions[2];
    expect(high.armyErr).toBeLessThan(low.armyErr);
    expect(Math.abs(high.armyEst - truth)).toBeLessThanOrEqual(Math.max(600, truth * 0.05));
  });
});

describe('Arabic commands', () => {
  it('turns orders into validated actions and refuses fantasies', () => {
    const { state } = game('cmd');
    const r = interpretCommand(state, 'saud', 'ارفع الخراج إلى ١٢٪ واقترض ٥٠٠٠ دينار لمدة سنتين');
    expect(r.actions).toEqual([{ t: 'setTax', kind: 'land', rate: 0.12 }, { t: 'loan', lender: 'merchants', amount: 5000, months: 24 }]);
    expect(interpretCommand(state, 'saud', 'أرسل ٣٠٠٠ دينار إلى الملكة لينا').actions[0]).toMatchObject({ t: 'transfer', to: 'lina', gold: 3000 });
    expect(interpretCommand(state, 'saud', 'جند ألفي فارس').actions[0]).toMatchObject({ t: 'recruit', unit: 'cavalry', count: 2000 });
    const fantasy = interpretCommand(state, 'saud', 'اهزم كل الممالك');
    expect(fantasy.actions).toEqual([]);
    expect(fantasy.rejected.length).toBe(1);
  });
  it('maps a custom crisis answer onto a real option', () => {
    const { state } = game('cmd2');
    const d = { id: 1, faction: 0, template: 'empireDemand', title: '', body: '', created: 0, expires: 30, data: {}, options: [
      { id: 'surrender', label: 'التنازل عن الإقليم حفظًا للسلام', desc: '' },
      { id: 'reject', label: 'رفض المطلب وتعبئة الجيش', desc: '' },
      { id: 'mediation', label: 'طلب وساطة دولية', desc: '' },
      { id: 'economic', label: 'عرض اتفاق اقتصادي بديل', desc: '' },
    ] };
    expect(interpretDecision(state, 'saud', d as any, 'نرفض هذا المطلب ولن نسلم شبرًا').option).toBe('reject');
    expect(interpretDecision(state, 'saud', d as any, 'نطلب وساطة محايدة').option).toBe('mediation');
    expect(interpretDecision(state, 'saud', d as any, 'كلام لا معنى له').option).toBe(null);
  });
});

describe('defeat and continuation', () => {
  it('exiles a crown after a coup, and restores it when the capital is retaken', () => {
    const { state } = game('exile');
    const rng = Rng.fromSeed('exile');
    const usurper = state.characters.find((c) => c.faction === 0 && c.role === 'noble')!;
    exilePlayer(state, rng, state.factions[0], usurper.id, 'coup');
    const f = state.factions[0];
    expect(f.status).toBe('exile');
    expect(state.provinces.filter((p) => p.owner === 0).length).toBe(0);
    const regime = state.factions[state.provinces[f.originalCapital].owner];
    expect(regime.ruler).toBe(usurper.id);
    expect(state.wars.some((w) => w.goal.kind === 'restore' && !w.ended)).toBe(true);
    state.provinces[f.originalCapital].controller = 0;
    checkRestorations(state);
    expect(f.status).toBe('ruling');
    expect(state.provinces[f.originalCapital].owner).toBe(0);
  });
  it('allows permanent defeat, and ends the campaign when both crowns fall', () => {
    const { state } = game('fall');
    destroyFaction(state, state.factions[0], 'conquest');
    destroyFaction(state, state.factions[1], 'conquest');
    expect(state.players.saud.defeated && state.players.lina.defeated).toBe(true);
    resolveTurn(state);
    expect(state.over).toBe(true);
    expect(state.endReason).toBe('bothFallen');
    expect(buildView(state, 'saud').end).toBeTruthy();
  });
});

describe('saves', () => {
  it('round-trips and upgrades older save versions', () => {
    const { state } = game('save');
    resolveTurn(state);
    const json = JSON.stringify(state);
    const back = migrateState(JSON.parse(json));
    expect(JSON.stringify(back)).toBe(json);
    const old = JSON.parse(json);
    old.version = 1;
    delete old.demo;
    for (const f of old.factions) {
      delete f.prisoners;
      delete f.ledgerPrev;
    }
    for (const k of ['saud', 'lina']) delete old.players[k].pace;
    const up = migrateState(old);
    expect(up.version).toBe(STATE_VERSION);
    expect(up.factions[0].ledgerPrev).toBeTruthy();
    resolveTurn(up);
    expect(up.invariantErrors).toEqual([]);
    const future = JSON.parse(json);
    future.version = STATE_VERSION + 1;
    expect(() => migrateState(future)).toThrow();
  });
});


describe('written crisis decisions', () => {
  it('scopes the proposed decision to the acting crown and hides private crisis data', () => {
    const { state } = game('written-crisis');
    const d: Decision = {
      id: 999999, faction: state.players.saud.faction, template: 'fixture',
      title: 'طلب من الجيران', body: 'يطلب الجيران أرضًا.',
      options: [
        { id: 'reject', label: 'رفض الطلب', desc: 'نرفض طلبهم.', aiWeight: 1 },
        { id: 'mediation', label: 'طلب وساطة', desc: 'نطلب وسيطًا.', aiWeight: 1 },
      ],
      created: state.day, expires: state.day + 60, data: { hidden: 'NOT_FOR_MODEL' },
    };
    state.decisions.push(d);
    const c = decisionDecree(state, 'saud', d.id, 'رفض الطلب')!;
    expect(c.direct?.[0]?.action).toEqual({ t: 'decide', decisionId: d.id, option: 'reject', custom: 'رفض الطلب' });
    expect(c.prompt).not.toContain('NOT_FOR_MODEL');
    expect(c.prompt).not.toContain('aiWeight');
    expect(d.resolved).toBeUndefined();
    expect(decisionDecree(state, 'lina', d.id, 'رفض الطلب')).toBeNull();
    expect(decisionDecree(state, 'saud', d.id, 'هل نرفض الطلب؟')?.direct).toBeNull();
    expect(scopeDecisionProposals(state, 'saud', d.id, 'أطلب وساطة', [
      { action: { t: 'decide', decisionId: d.id + 1, option: 'reject' }, ok: true, msg: '' },
      { action: { t: 'decide', decisionId: d.id, option: 'bogus' }, ok: true, msg: '' },
      { action: { t: 'decide', decisionId: d.id, option: 'mediation', custom: 'غير كلام اللاعب' }, ok: true, msg: '' },
    ]).map((p) => p.action)).toEqual([{ t: 'decide', decisionId: d.id, option: 'mediation', custom: 'أطلب وساطة' }]);
    expect(scopeDecisionProposals(state, 'saud', d.id, 'أريد حلًا', [
      { action: { t: 'decide', decisionId: d.id, option: 'reject' }, ok: true, msg: '' },
      { action: { t: 'decide', decisionId: d.id, option: 'mediation' }, ok: true, msg: '' },
    ])).toEqual([]);
    expect(d.resolved).toBeUndefined();
  });
});
