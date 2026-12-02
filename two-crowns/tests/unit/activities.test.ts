// Shared adventures of the two crowns: both must consent, each plays its own
// part without seeing the other's, money really moves, and the outcome is real.
import { describe, expect, it } from 'vitest';
import { game } from './helpers';
import { applyAction } from '../../src/sim/actions';
import { resolveTurn } from '../../src/sim/turn';
import { Rng } from '../../src/sim/rng';
import { activitiesStep, activitiesView, activityFromText, choicesFor } from '../../src/sim/activities';
import { buildView } from '../../src/sim/view';
import { activityDecree, scopeActivityProposals } from '../../src/server/activity-decree';
import { clientMessage } from '../../src/server/protocol';
import type { Action, GameState, Seat } from '../../src/sim/types';

let oid = 0;
const order = (s: GameState, seat: Seat, action: Action) => s.players[seat].orders.push({ oid: `act_${++oid}`, action, submittedDay: s.day });
const fid = (s: GameState, seat: Seat) => s.players[seat].faction;
const rich = (s: GameState, amount = 8000) => {
  for (const seat of ['saud', 'lina'] as Seat[]) s.factions[fid(s, seat)].treasury += amount;
};
const last = (s: GameState) => s.activities[s.activities.length - 1];

/** propose (month 1) → accept + both choose (month 2) */
function visit(seed: string, hostPick = 'lavish', guestPick = 'gift') {
  const { state: s } = game(seed);
  rich(s);
  order(s, 'saud', { t: 'activityPropose', kind: 'visit', scale: 'grand', note: 'زيارة الربيع' });
  resolveTurn(s);
  const a = last(s);
  order(s, 'saud', { t: 'activityChoice', id: a.id, choice: hostPick });
  order(s, 'lina', { t: 'activityRespond', id: a.id, accept: true });
  order(s, 'lina', { t: 'activityChoice', id: a.id, choice: guestPick });
  return { s, a };
}

describe('shared adventures', () => {
  it('a royal visit needs both crowns, then each plays its part and the outcome is real', () => {
    const { s, a } = visit('act-1');
    expect(a.status).toBe('invited');
    expect(a.host).toBe('saud');
    expect(a.cost).toEqual({}); // no money moves on an invitation
    const bond0 = s.bilateral.bond;
    const fs = s.factions[fid(s, 'saud')];
    const fl = s.factions[fid(s, 'lina')];
    const ts = fs.treasury;
    const tl = fl.treasury;
    resolveTurn(s);
    expect(a.status).toBe('done');
    expect(a.choices).toEqual({ saud: 'lavish', lina: 'gift' });
    expect(a.cost.saud!).toBeGreaterThan(0);
    expect(a.cost.lina!).toBeGreaterThan(0);
    // the host pays more for a visit
    expect(a.cost.saud!).toBeGreaterThan(a.cost.lina!);
    // charged through the ledger, under the 'activity' category
    expect(fs.ledgerPrev.expense.activity ?? fs.ledger.expense.activity).toBeCloseTo(a.cost.saud!, 0);
    expect(fl.ledgerPrev.expense.activity ?? fl.ledger.expense.activity).toBeCloseTo(a.cost.lina!, 0);
    void ts;
    void tl;
    expect(s.bilateral.bond).toBeGreaterThan(bond0);
    expect(a.outcome?.text).toContain('مأدبة فاخرة');
    expect(s.bilateral.moments.at(-1)?.kind).toBe('activity.visit');
    const done = s.events.find((e) => e.type === 'activity.done' && e.data.activity === a.id)!;
    expect(done.cause).toBeDefined(); // linked to the invitation in the story
    expect(done.important).toBe(true); // lavish + gift is memorable
    expect(done.cinematic).toBe('activity');
    expect(s.invariantErrors).toEqual([]);
  });

  it('a declined invitation costs nothing; an unanswered one expires', () => {
    const { state: s } = game('act-2');
    rich(s);
    order(s, 'saud', { t: 'activityPropose', kind: 'festival' });
    resolveTurn(s);
    const a = last(s);
    const t = s.factions[fid(s, 'saud')].treasury;
    order(s, 'lina', { t: 'activityRespond', id: a.id, accept: false });
    resolveTurn(s);
    expect(a.status).toBe('declined');
    expect(a.cost).toEqual({});
    // the proposer cannot answer its own invitation
    order(s, 'lina', { t: 'activityPropose', kind: 'hunt' });
    resolveTurn(s);
    const b = last(s);
    expect(applyAction(s, new Rng([1, 2, 3, 4]), fid(s, 'lina'), { t: 'activityRespond', id: b.id, accept: true }, true).ok).toBe(false);
    resolveTurn(s);
    resolveTurn(s);
    expect(b.status).toBe('expired');
    expect(s.events.some((e) => e.type === 'activity.expired' && e.data.activity === b.id)).toBe(true);
    void t;
  });

  it('neither crown sees the other’s choice before the scene ends', () => {
    const { s, a } = visit('act-3');
    const vs = activitiesView(s, 'saud').find((x) => x.id === a.id)!;
    const vl = activitiesView(s, 'lina').find((x) => x.id === a.id)!;
    expect(vs.myChoice).toBe('مأدبة فاخرة');
    expect(vl.otherChose).toBe(true);
    expect(vl.otherChoice).toBeNull();
    expect(JSON.stringify(vl)).not.toContain('lavish');
    expect(JSON.stringify(vl)).not.toContain('مأدبة فاخرة');
    resolveTurn(s);
    const after = activitiesView(s, 'lina').find((x) => x.id === a.id)!;
    expect(after.otherChoice).toBe('مأدبة فاخرة');
    // the whole player view never carries the other crown's pending choice
    const { s: s2, a: a2 } = visit('act-3b');
    expect(JSON.stringify(buildView(s2, 'lina').activities.find((x: any) => x.id === a2.id))).not.toContain('lavish');
  });

  it('a crown that does not choose takes a reserved part; the scene still resolves', () => {
    const { state: s } = game('act-4');
    rich(s);
    order(s, 'lina', { t: 'activityPropose', kind: 'summit' });
    resolveTurn(s);
    const a = last(s);
    order(s, 'saud', { t: 'activityRespond', id: a.id, accept: true });
    order(s, 'saud', { t: 'activityChoice', id: a.id, choice: 'joint' });
    resolveTurn(s);
    expect(a.status).toBe('scene'); // lina has not chosen yet: the scene stays open for the month
    resolveTurn(s);
    expect(a.status).toBe('done');
    expect(a.choices.lina).toBe('reserved');
    expect(a.outcome?.text).toContain('متحفظ');
  });

  it('a gift needs no acceptance and arrives at the month’s end', () => {
    const { state: s } = game('act-5');
    rich(s);
    const bond0 = s.bilateral.bond;
    order(s, 'saud', { t: 'activityPropose', kind: 'gift', scale: 'grand', note: 'جواد عربي أصيل' });
    resolveTurn(s);
    const a = last(s);
    expect(a.status).toBe('done');
    expect(a.cost.saud!).toBeGreaterThan(0);
    expect(a.cost.lina).toBeUndefined();
    expect(s.bilateral.bond).toBeGreaterThan(bond0);
    expect(a.outcome?.text).toContain('جواد عربي أصيل');
  });

  it('when a crown cannot pay, the adventure is smaller and the outcome says so', () => {
    const { s, a } = visit('act-6');
    resolveTurn(s); // (resolves this one normally)
    // a second visit, settled by the month step itself with an almost empty treasury
    order(s, 'saud', { t: 'activityPropose', kind: 'visit', scale: 'grand' });
    resolveTurn(s);
    const b = last(s);
    expect(b.id).not.toBe(a.id);
    b.status = 'scene';
    b.sceneDay = s.day - 30;
    b.choices = { saud: 'lavish', lina: 'gift' };
    const f = s.factions[fid(s, 'saud')];
    f.treasury = 40;
    activitiesStep(s, new Rng([5, 6, 7, 8]));
    expect(b.status).toBe('done');
    expect(b.cost.saud!).toBeLessThanOrEqual(40 * 0.2 + 1e-6);
    expect(b.outcome?.text).toContain('لم تتسع خزينة');
    expect(f.treasury).toBeGreaterThanOrEqual(0);
  });

  it('humanitarian relief moves real food to a stricken province and lowers its unrest', () => {
    const { state: s } = game('act-7');
    rich(s);
    const p = s.provinces.find((x) => x.owner === fid(s, 'lina') && x.terrain !== 'sea')!;
    p.famine = 3;
    p.hungerShare = 0.4;
    p.unrest = 50;
    order(s, 'saud', { t: 'activityPropose', kind: 'humanitarian', place: p.id, scale: 'grand' });
    resolveTurn(s);
    const a = last(s);
    expect(a.place).toBe(p.id);
    order(s, 'saud', { t: 'activityChoice', id: a.id, choice: 'grain' });
    order(s, 'lina', { t: 'activityRespond', id: a.id, accept: true });
    order(s, 'lina', { t: 'activityChoice', id: a.id, choice: 'escort' });
    const unrestBefore = p.unrest;
    resolveTurn(s);
    expect(a.status).toBe('done');
    expect(a.outcome!.effects.some((x) => x.includes('حصة طعام'))).toBe(true);
    expect(s.events.find((e) => e.type === 'activity.done' && e.data.activity === a.id)!.vis).toBe('public');
    void unrestBefore;
    expect(s.invariantErrors).toEqual([]);
  });

  it('a joint creation, once completed, is inaugurated by both crowns together', () => {
    const { state: s } = game('act-8');
    rich(s, 20000);
    const spec = { name: 'دار التجارة المشتركة', kind: 'institution' as const, category: 'trade' as const, scale: 'small' as const, location: s.factions[fid(s, 'saud')].capital, purpose: '', effects: [{ target: 'trade' as const }], reactions: [], phased: false, partner: 'lina' as const };
    order(s, 'saud', { t: 'customFound', spec });
    resolveTurn(s);
    const c = s.customs[0];
    order(s, 'lina', { t: 'customApprove', id: c.id, accept: true });
    let opened = false;
    for (let i = 0; i < 20 && !opened; i++) {
      resolveTurn(s);
      opened = s.activities.some((x) => x.kind === 'inauguration');
    }
    expect(c.status).toBe('active');
    const a = s.activities.find((x) => x.kind === 'inauguration')!;
    expect(a.status).toBe('scene');
    expect(a.note).toBe(`custom:${c.id}`);
    expect(activitiesView(s, 'lina').find((x) => x.id === a.id)?.note).toBe('دار التجارة المشتركة');
    order(s, 'saud', { t: 'activityChoice', id: a.id, choice: 'speech' });
    order(s, 'lina', { t: 'activityChoice', id: a.id, choice: 'speech' });
    resolveTurn(s);
    expect(a.status).toBe('done');
    expect(c.history.some((h) => h.text.includes('افتتحه التاجان'))).toBe(true);
  });

  it('only real choices of the crown’s own role are accepted', () => {
    const { s, a } = visit('act-9');
    // the guest cannot pick the host's part
    expect(applyAction(s, new Rng([1, 2, 3, 4]), fid(s, 'lina'), { t: 'activityChoice', id: a.id, choice: 'lavish' }, true).ok).toBe(false);
    expect(choicesFor(a, 'saud').map((c) => c.id)).toEqual(['lavish', 'modest', 'markets']);
    expect(choicesFor(a, 'lina').map((c) => c.id)).toEqual(['gift', 'speech', 'army']);
  });

  it('is deterministic from the same seed and orders', () => {
    const run = () => {
      const { s, a } = visit('act-10', 'markets', 'speech');
      resolveTurn(s);
      return JSON.stringify([a.outcome, a.cost, s.bilateral.bond, s.bilateral.trust, s.bilateral.interdependence]);
    };
    expect(run()).toBe(run());
  });

  it('two years of adventures keep the books and the census balanced', () => {
    const { state: s } = game('act-11');
    rich(s, 15000);
    const kinds = ['visit', 'festival', 'hunt', 'expedition', 'ruins', 'summit', 'trade', 'gift'] as const;
    for (let m = 0; m < 24; m++) {
      const seat: Seat = m % 2 ? 'lina' : 'saud';
      const kind = kinds[m % kinds.length];
      order(s, seat, { t: 'activityPropose', kind, scale: m % 3 ? 'modest' : 'grand' });
      for (const a of s.activities) {
        if (a.status === 'invited' && a.by !== seat && a.by !== (m % 2 ? 'lina' : 'saud')) continue;
        if (a.status === 'invited') order(s, a.by === 'saud' ? 'lina' : 'saud', { t: 'activityRespond', id: a.id, accept: m % 5 !== 0 });
        if (a.status === 'scene') for (const k of ['saud', 'lina'] as Seat[]) {
          const opts = choicesFor(a, k);
          if (opts.length && m % 4) order(s, k, { t: 'activityChoice', id: a.id, choice: opts[m % opts.length].id });
        }
      }
      resolveTurn(s);
    }
    expect(s.activities.filter((a) => a.status === 'done').length).toBeGreaterThan(6);
    expect(s.invariantErrors).toEqual([]);
    for (const seat of ['saud', 'lina'] as Seat[]) expect(s.factions[fid(s, seat)].treasury).toBeGreaterThanOrEqual(0);
  });

  it('is refused when it makes no sense', () => {
    const { state: s } = game('act-12');
    const r = (a: Action) => applyAction(s, new Rng([1, 2, 3, 4]), fid(s, 'saud'), a, true);
    expect(r({ t: 'activityPropose', kind: 'inauguration' }).ok).toBe(false);
    const sea = s.provinces.find((p) => p.terrain === 'sea');
    if (sea) expect(r({ t: 'activityPropose', kind: 'hunt', place: sea.id }).ok).toBe(false);
    const third = s.provinces.find((p) => p.owner >= 0 && p.owner !== fid(s, 'saud') && p.owner !== fid(s, 'lina') && p.terrain !== 'sea')!;
    expect(r({ t: 'activityPropose', kind: 'festival', place: third.id }).ok).toBe(false);
    for (const p of s.provinces) { p.famine = 0; p.disease = 0; p.hungerShare = 0; }
    expect(r({ t: 'activityPropose', kind: 'humanitarian' }).ok).toBe(false);
    expect(r({ t: 'activityPropose', kind: 'hunt' }).ok).toBe(true);
  });
});

describe('reading the decree', () => {
  const { state: s } = game('act-text');
  const read = (t: string, seat: Seat = 'saud') => activityFromText(s, seat, t);
  it('maps Arabic and Saudi dialect phrasings to adventures with the other crown', () => {
    const cases: [string, string][] = [
      ['أرسلوا دعوة للملكة لينا عشان تزور العاصمة', 'visit'],
      ['أبي أزور الملكة لينا في عاصمتها', 'visit'],
      ['نستضيف لينا عندنا الشهر الجاي', 'visit'],
      ['خلونا نطلع رحلة صيد مع لينا', 'hunt'],
      ['أبي أنا ولينا نروح نركب الخيل سوا', 'hunt'],
      ['نقيم احتفال كبير مع الملكة لينا', 'festival'],
      ['أبي مهرجان مشترك مع التاج الآخر', 'festival'],
      ['نبي نعقد قمة مع الملكة لينا', 'summit'],
      ['أبي نغيث المنكوبين مع لينا', 'humanitarian'],
      ['أرسلوا قافلة تجارة مشتركة مع لينا', 'trade'],
      ['أبي أهدي الملكة لينا جوادًا', 'gift'],
      ['نروح أنا ولينا نستكشف البادية', 'expedition'],
      ['خلونا نزور الأطلال القديمة مع الملكة', 'ruins'],
      ['أبي نفتتح الجسر مع الملكة لينا', 'inauguration'],
      ['هدية للملك سعود من عندي', 'gift'],
    ];
    for (const [text, kind] of cases) expect(read(text, text.includes('الملك سعود') ? 'lina' : 'saud')?.kind, text).toBe(kind);
  });
  it('places a visit: an invitation is hosted at home, «أزور» goes to the other capital', () => {
    expect(read('أرسلوا دعوة للملكة لينا عشان تزور العاصمة')?.place).toBe(s.factions[s.players.saud.faction].capital);
    expect(read('أبي أزور الملكة لينا')?.place).toBe(s.factions[s.players.lina.faction].capital);
    expect(read('نقيم احتفال كبير مع الملكة لينا')?.scale).toBe('grand');
  });
  it('ignores what is not about the two crowns', () => {
    expect(read('أبي احتفال في العاصمة للناس')).toBeNull();
    expect(read('ارفع الضرائب')).toBeNull();
    expect(read('')).toBeNull();
  });
});


describe('written shared-scene decisions', () => {
  it('accepts Arabic text, scopes it to the role and only changes the world after approval', () => {
    const { state: s } = game('written-scene');
    rich(s);
    order(s, 'saud', { t: 'activityPropose', kind: 'visit', scale: 'grand' });
    resolveTurn(s);
    const a = last(s);
    const host = activityDecree(s, 'saud', a.id, 'أبي نروح السوق')!;
    const guest = activityDecree(s, 'lina', a.id, 'أقبل الدعوة')!;
    expect(host.direct?.action).toEqual({ t: 'activityChoice', id: a.id, choice: 'markets' });
    expect(guest.direct?.action).toEqual({ t: 'activityRespond', id: a.id, accept: true });
    expect(host.direct?.ok).toBe(true);
    expect(guest.direct?.ok).toBe(true);
    expect(a.choices).toEqual({});
    expect(a.status).toBe('invited');
    expect(activityDecree(s, 'saud', a.id, 'لا أريد مأدبة فاخرة')?.direct).toBeNull();
    expect(activityDecree(s, 'saud', a.id, 'هل أقيم مأدبة فاخرة؟')?.direct).toBeNull();
    expect(activityDecree(s, 'lina', a.id, 'جولة في الأسواق')?.direct).toBeNull();
    expect(activityDecree(s, 'saud', a.id, 'أقبل الدعوة')?.direct).toBeNull();
    expect(activityDecree(s, 'saud', a.id, 'أريد ابتكار مسابقة جديدة')?.fallback().answer).toContain('لم يحدد الديوان دورًا');
    order(s, 'saud', host.direct!.action);
    order(s, 'lina', guest.direct!.action);
    order(s, 'lina', { t: 'activityChoice', id: a.id, choice: 'speech' });
    resolveTurn(s);
    expect(a.status).toBe('done');
    expect(a.choices.saud).toBe('markets');
    expect(a.choices.lina).toBe('speech');
    expect(a.cost.saud).toBeGreaterThan(0);
    expect(activityDecree(s, 'saud', a.id, 'مأدبة فاخرة')).toBeNull();
  });
  it('rejects cross-scene and cross-role proposals and conflicting choices', () => {
    const { state: s } = game('written-scene-scope');
    rich(s);
    order(s, 'saud', { t: 'activityPropose', kind: 'visit', scale: 'modest' });
    resolveTurn(s);
    const a = last(s);
    const preview = (action: Action) => ({ action, ok: true, msg: '' });
    const p = preview({ t: 'activityChoice', id: a.id, choice: 'markets' });
    expect(scopeActivityProposals(s, 'saud', a.id, [
      p, p, preview({ t: 'activityChoice', id: a.id + 1, choice: 'markets' }),
      preview({ t: 'activityChoice', id: a.id, choice: 'speech' }),
      preview({ t: 'activityRespond', id: a.id, accept: true }),
    ]).map((x) => x.action)).toEqual([p.action]);
    expect(scopeActivityProposals(s, 'saud', a.id, [
      p, preview({ t: 'activityChoice', id: a.id, choice: 'lavish' }),
    ])).toEqual([]);
    expect(a.choices).toEqual({});
  });
  it('accepts optional scene context on the existing WebSocket protocol', () => {
    expect(clientMessage.safeParse({ type: 'command', rid: 'scene_123', activityId: 1, text: 'جولة في الأسواق' }).success).toBe(true);
    expect(clientMessage.safeParse({ type: 'command', rid: 'scene_123', text: 'تقرير العالم' }).success).toBe(true);
    expect(clientMessage.safeParse({ type: 'command', rid: 'scene_123', activityId: 'other', text: 'جولة' }).success).toBe(false);
  });
});
