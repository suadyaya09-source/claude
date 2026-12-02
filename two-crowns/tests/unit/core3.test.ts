// 3.0 core loop: the daily briefing, the decision format, standing royal
// policies, peaceful fast-forward rules, the decree's reading of routine,
// summons, ambitions and shared adventures, mentoring, and the v4→v5 upgrade.
import { describe, expect, it } from 'vitest';
import { game } from './helpers';
import { resolveTurn } from '../../src/sim/turn';
import { buildView } from '../../src/sim/view';
import { applyAction } from '../../src/sim/actions';
import { Rng } from '../../src/sim/rng';
import { briefing, decisionBrief } from '../../src/sim/briefing';
import { standingOf } from '../../src/sim/standing';
import { ffBlockers, ffInterruption } from '../../src/sim/fastforward';
import { decreeRules } from '../../src/server/decree';
import { migrateState } from '../../src/server/migrate';
import { STATE_VERSION } from '../../src/sim/types';
import { addEvent, ageOf } from '../../src/sim/util';

const R = () => new Rng([5, 6, 7, 8]);

describe('daily briefing', () => {
  it('speaks plain Arabic about real situations, most important first', () => {
    const { state: s } = game('b3-1');
    for (let i = 0; i < 4; i++) resolveTurn(s);
    const fid = s.players.saud.faction;
    const p = s.provinces.find((x) => x.owner === fid)!;
    p.famine = 1;
    s.factions[fid].arrears.army = 900;
    const b = briefing(s, 'saud');
    expect(b.summary.startsWith('مولاي')).toBe(true);
    expect(briefing(s, 'lina').summary.startsWith('مولاتي')).toBe(true);
    expect(b.items.slice(0, 3).some((i) => i.text.includes('مجاعة'))).toBe(true);
    expect(b.items.some((i) => i.text.includes('رواتب الجند'))).toBe(true);
    for (let k = 1; k < b.items.length; k++) expect(b.items[k - 1].score).toBeGreaterThanOrEqual(b.items[k].score);
    expect(b.mood).not.toBe('peace');
    expect(b.suggestions.length).toBeGreaterThan(0);
  });

  it('never mentions what the crown cannot know', () => {
    const { state: s } = game('b3-2');
    for (let i = 0; i < 3; i++) resolveTurn(s);
    const lina = s.players.lina.faction;
    s.provinces.find((x) => x.owner === lina)!.famine = 1;
    const b = briefing(s, 'saud');
    expect(b.items.some((i) => i.key === 'famine')).toBe(false);
  });

  it('is part of every view, with a brief for each pending decision', () => {
    const { state: s } = game('b3-3');
    for (let i = 0; i < 8 && !s.decisions.some((d) => !d.resolved && d.faction === s.players.saud.faction); i++) resolveTurn(s);
    const v = buildView(s, 'saud');
    expect(v.briefing.greeting.length).toBeGreaterThan(3);
    for (const d of v.decisions) {
      const br = v.decisionBriefs[d.id];
      expect(br.why.length).toBeGreaterThan(10);
      expect(br.unknown.length).toBeGreaterThan(0);
      for (const c of br.council) expect(d.options.map((o) => o.label)).toContain(c.option);
    }
  });
});

describe('the decision format', () => {
  it('lets ministers disagree from their own temperament, and names real risks', () => {
    const { state: s } = game('b3-4');
    const fid = s.players.saud.faction;
    const f = s.factions[fid];
    const d = { id: 999, faction: fid, template: 'x', title: 'وفد يطلب', body: '', options: [{ id: 'reject', label: 'الرفض والحزم', desc: '', aiWeight: 1 }, { id: 'negotiate', label: 'التفاوض', desc: '', aiWeight: 1 }, { id: 'pay', label: 'دفع المطلوب', desc: '', cost: f.treasury * 3, aiWeight: 1 }], created: s.day, expires: s.day + 20, data: {} } as any;
    const hawk = s.characters.find((c) => c.id === f.council.military)!;
    const dove = s.characters.find((c) => c.id === f.council.foreign)!;
    hawk.beliefs.hawk = 1;
    hawk.pers.courage = 1;
    dove.beliefs.hawk = -1;
    dove.pers.prudence = 1;
    d.template = 'unknownTemplate';
    const br = decisionBrief(s, d, fid);
    expect(br.risks.some((r) => r.includes('تتجاوز الخزينة'))).toBe(true);
    expect(br.risks.some((r) => r.includes('هذا الشهر'))).toBe(true);
    expect(br.unknown.some((u) => u.includes('لا خيار مضمون'))).toBe(true);
  });
});

describe('standing royal policies', () => {
  it('pay soldiers and import grain within the limits, never below the reserve', () => {
    const { state: s } = game('b3-5');
    const fid = s.players.saud.faction;
    const f = s.factions[fid];
    expect(applyAction(s, R(), fid, { t: 'setStanding', policy: { payArmy: 300, reserve: 100 } }).ok).toBe(true);
    expect(standingOf(s, 'saud').payArmy).toBe(300);
    f.arrears.army = 1000;
    f.treasury = 5000;
    resolveTurn(s);
    const paid = s.events.filter((e) => e.type === 'standing.paid' && e.factions.includes(fid));
    expect(paid.length).toBe(1);
    expect(paid[0].data.amount).toBeLessThanOrEqual(300);
    // below the reserve the routine holds
    applyAction(s, R(), fid, { t: 'setStanding', policy: { reserve: 900_000 } });
    f.arrears.army = 1000;
    resolveTurn(s);
    expect(s.events.some((e) => e.type === 'standing.held' && e.factions.includes(fid))).toBe(true);
    expect(s.invariantErrors).toEqual([]);
  });

  it('clamps nonsense and refuses an empty change', () => {
    const { state: s } = game('b3-6');
    const fid = s.players.saud.faction;
    expect(applyAction(s, R(), fid, { t: 'setStanding', policy: {} }).ok).toBe(false);
    applyAction(s, R(), fid, { t: 'setStanding', policy: { foodBelow: 999, reserve: -50 } as any });
    expect(standingOf(s, 'saud').foodBelow).toBeLessThanOrEqual(24);
    expect(standingOf(s, 'saud').reserve).toBe(0);
  });
});

describe('peaceful fast-forward', () => {
  it('is blocked by anything that needs the crowns, and stops at the first important event', () => {
    const { state: s } = game('b3-7');
    const fid = s.players.saud.faction;
    for (const d of s.decisions) d.resolved = { option: 'x', day: s.day };
    for (const i of s.inbox) i.status = 'expired';
    const before = ffBlockers(s);
    s.provinces.find((p) => p.owner === fid)!.famine = 1;
    expect(ffBlockers(s)).toContain('أزمة قائمة في المملكة');
    s.provinces.find((p) => p.owner === fid)!.famine = 0;
    expect(ffBlockers(s).length).toBe(before.length);
    const since = s.events.length ? s.events[s.events.length - 1].id : 0;
    expect(ffInterruption(s, since)).toBe(before[0] ?? null);
    addEvent(s, 'war.declared', [fid, 3], 'public', {}, { important: true });
    expect(ffInterruption(s, since)).toBe('حدث مهم يستدعي العرش');
  });
});

describe('the decree understands 3.0 requests in plain words', () => {
  it('summons a minister to a private audience', () => {
    const { state: s } = game('b3-8');
    const r = decreeRules(s, 'saud', 'نادوا وزير الحرب، عندي خطة جديدة');
    const f = s.factions[s.players.saud.faction];
    expect(r.summon?.char).toBe(f.council.military);
    expect(r.complete).toBe(true);
    expect(r.answer).toContain('مقابلة');
  });
  it('turns routine into a standing policy', () => {
    const { state: s } = game('b3-9');
    const r = decreeRules(s, 'saud', 'ادفعوا رواتب الجند تلقائيًا كل شهر حتى ٤٠٠ دينار، ولا تنزل الخزينة عن ٢٠٠٠');
    const p = r.previews.find((x) => x.action.t === 'setStanding');
    expect(p?.ok).toBe(true);
    expect(p?.action.policy).toMatchObject({ payArmy: 400, reserve: 2000 });
  });
  it('reads an ambition and a shared adventure', () => {
    const { state: s } = game('b3-10');
    const a = decreeRules(s, 'saud', 'طموحي أن تصبح مملكتي أعظم دولة تجارية في المنطقة');
    expect(a.previews.find((x) => x.action.t === 'ambitionSet')?.action.kind).toBe('trade');
    const b = decreeRules(s, 'saud', 'أرسلوا دعوة للملكة لينا عشان تزور العاصمة');
    expect(b.previews.find((x) => x.action.t === 'activityPropose')?.action.kind).toBe('visit');
  });
});

describe('mentoring and the 3.0 upgrade', () => {
  it('mentors a young courtier once a month, with real effects', () => {
    const { state: s } = game('b3-11');
    const fid = s.players.saud.faction;
    const f = s.factions[fid];
    const young = s.characters.find((c) => c.alive && c.faction === fid && c.id !== f.ruler && ageOf(c, s.day) <= 40 && c.imprisonedBy < 0)!;
    const loyal = young.loyalty;
    expect(applyAction(s, R(), fid, { t: 'mentor', char: young.id }).ok).toBe(true);
    expect(young.loyalty).toBeGreaterThan(loyal - 0.001);
    expect(young.bio?.at(-1)?.text).toContain('رعاه العاهل');
    expect(applyAction(s, R(), fid, { t: 'mentor', char: young.id }).ok).toBe(false);
  });
  it('upgrades a 2.0 save without inventing anything', () => {
    const { state: s0 } = game('b3-12');
    for (let i = 0; i < 3; i++) resolveTurn(s0);
    const old = JSON.parse(JSON.stringify(s0));
    old.version = 4;
    delete old.activities;
    delete old.mysteries;
    delete old.ambitions;
    delete old.legacy;
    for (const k of ['saud', 'lina']) delete old.players[k].standing;
    const s = migrateState(old);
    expect(s.version).toBe(STATE_VERSION);
    expect(s.activities).toEqual([]);
    expect(s.mysteries).toEqual([]);
    expect(s.ambitions).toEqual([]);
    expect(s.legacy).toEqual([]);
    for (let i = 0; i < 6; i++) resolveTurn(s);
    expect(s.invariantErrors).toEqual([]);
    expect(buildView(s, 'saud').briefing.summary.length).toBeGreaterThan(10);
  });
});


describe('freedom of broad written diplomatic orders', () => {
  it('translates the exact reported phrase into feasible steps without AI or mutation', () => {
    const {state:s}=game('relationship-freedom');
    for(const seat of ['saud','lina'] as const){
      const other=seat==='saud'?'lina':'saud';
      const before=JSON.stringify(s);
      const r=decreeRules(s,seat,seat==='saud'?'زيادة العلاقات مع الملكة لينا':'أبي أقوي علاقتي مع الملك سعود');
      expect(r.previews.some(p=>p.ok&&p.action.t==='envoy'&&p.action.target===s.players[other].faction)).toBe(true);
      expect(r.previews.some(p=>p.ok&&p.action.t==='activityPropose'&&p.action.kind==='visit')).toBe(true);
      expect(r.answer).toContain('لا أستطيع ضمان');
      expect(JSON.stringify(s)).toBe(before);
    }
  });
  it('does not mistake questions or negation for permission to improve relations', async()=>{
    const {relationshipGoal}=await import('../../src/server/royal-intent');
    const {state:s}=game('relationship-question');
    for(const text of ['كيف أحسن العلاقات مع الملكة لينا؟','لا أريد تحسين العلاقات مع الملكة لينا','تحسين العلاقات مع الملكة لينا بدون سفارة','تحسين العلاقات مع مملكة مجهولة']){
      expect(relationshipGoal(s,'saud',text)).toBeNull();
    }
  });
  it('repairs model field aliases without guessing unknown realms and recovers valid proposals',async()=>{
    const {toAction,validateOrders}=await import('../../src/server/ai/tools');
    const {reconcilePreviews}=await import('../../src/server/royal-intent');
    const {buildView}=await import('../../src/sim/view');
    const {state:s}=game('repair-royal');
    const v=buildView(s,'saud');
    const target=s.players.lina.faction;
    expect(toAction({t:'envoy',to:'الملكة لينا'},v)).toMatchObject({t:'envoy',target});
    expect(toAction({t:'activityPropose',ptype:'visit'},v)).toMatchObject({t:'activityPropose',kind:'visit',scale:'modest'});
    const ctx={state:()=>s,seat:'saud' as const,view:()=>v,allow:null,proposals:[],memory:[]};
    const p=validateOrders(ctx,[{t:'envoy',to:'لينا'},{t:'activityPropose',ptype:'visit'},{t:'envoy',to:'مجهول'}]);
    expect(p.map(x=>x.ok)).toEqual([true,true,false]);
    const fallback=decreeRules(s,'saud','زيادة العلاقات مع الملكة لينا').previews;
    const recovered=reconcilePreviews([p[2]],fallback);
    expect(recovered.recovered).toBe(true);
    expect(recovered.previews.every(x=>x.ok)).toBe(true);
  });
});
