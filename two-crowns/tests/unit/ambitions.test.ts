// Royal ambitions: the ruler's own words, measured by the real simulation.
import { describe, expect, it } from 'vitest';
import { game } from './helpers';
import { applyAction } from '../../src/sim/actions';
import { ambitionFromText, ambitionStep, ambitionsView } from '../../src/sim/ambitions';
import { resolveTurn } from '../../src/sim/turn';
import { Rng } from '../../src/sim/rng';
import type { GameState, Seat } from '../../src/sim/types';

const R = () => new Rng([1, 2, 3, 4]);
const fidOf = (s: GameState, seat: Seat) => s.players[seat].faction;
const set = (s: GameState, seat: Seat, text: string, kind: any, shared = false) => applyAction(s, R(), fidOf(s, seat), { t: 'ambitionSet', text, kind, shared });

describe('ambitions: from words to a measurable aim', () => {
  it('maps Arabic and Saudi-dialect phrasings to the closest ambition', () => {
    const cases: [string, string | null][] = [
      ['أبي أأسس أعظم جامعة في العالم', 'learning'],
      ['أريد أن ينتشر التعليم والمدارس في كل مدينة', 'learning'],
      ['نبي نصير إمبراطورية مع بعض', 'empire'],
      ['أبي أقضي على الفقر المدقع', 'poverty'],
      ['ما أبي أحد من الفقراء يجوع', 'poverty'],
      ['أبني أقوى أسطول وسفن تحكم البحر', 'navy'],
      ['أبي أجمل عاصمة في المشرق', 'capital'],
      ['أبي أنا ولينا نتحد في مملكة واحدة', 'federation'],
      ['توحيد العرشين', 'federation'],
      ['نبي الأمم تحترمنا وتكون لنا هيبة دولية', 'diplomacy'],
      ['جيش لا يُقهر', 'army'],
      ['أبي سلام دائم بلا حروب', 'peace'],
      ['خزينة مليانة ذهب', 'wealth'],
      ['أبي أتوسع وأضم أراضي جديدة', 'expansion'],
      ['أبي أبني المساجد وأرعى الدين', 'faith'],
      ['أبي أستعيد عرش أبائي', 'restore'],
      ['أبي أكون مملكة تجارية والأسواق مزدهرة', 'trade'],
      ['نزهة في الحديقة', null],
    ];
    for (const [text, kind] of cases) expect(ambitionFromText(text), text).toBe(kind);
  });

  it('sets three milestones from where the realm stands, and reaches them only when the realm really changes', () => {
    const { state: s } = game('amb-1');
    const fid = fidOf(s, 'saud');
    const f = s.factions[fid];
    const ships0 = f.fleet.ships;
    const r = set(s, 'saud', 'أبني أقوى أسطول في البحار', 'navy');
    expect(r.ok).toBe(true);
    const a = s.ambitions[0];
    expect(a.milestones.map((m) => m.target)).toEqual([ships0 + 10, ships0 + 25, ships0 + 50]);
    expect(a.milestones.every((m) => m.start === ships0)).toBe(true);
    // nothing happens without real change
    ambitionStep(s);
    expect(a.milestones.some((m) => m.done)).toBe(false);
    // a real fleet grows: the first milestone is reached and recorded once
    f.fleet.ships = ships0 + 12;
    const e0 = s.events.length;
    ambitionStep(s);
    ambitionStep(s);
    expect(a.milestones[0].done).toBeDefined();
    expect(a.milestones[1].done).toBeUndefined();
    expect(s.events.slice(e0).filter((e) => e.type === 'ambition.milestone').length).toBe(1);
    const view = ambitionsView(s, 'saud')[0];
    expect(view.milestones[0].progress).toBe(100);
    expect(view.milestones[1].progress).toBeGreaterThan(0);
    // the whole ambition: achieved once, with a cinematic moment
    f.fleet.ships = ships0 + 60;
    ambitionStep(s);
    ambitionStep(s);
    ambitionStep(s);
    expect(a.achieved).toBeDefined();
    const ach = s.events.slice(e0).filter((e) => e.type === 'ambition.achieved');
    expect(ach.length).toBe(1);
    expect(ach[0].cinematic).toBe('ambition');
    expect(ach[0].important).toBe(true);
  });

  it('keeps the ruler\'s own words (cleaned), at most three at a time, one per aim', () => {
    const { state: s } = game('amb-2');
    expect(set(s, 'saud', 'أعظم <script>جامعة</script> {x}', 'learning').ok).toBe(true);
    expect(s.ambitions[0].text).not.toMatch(/[<>{}]/);
    expect(set(s, 'saud', 'جامعة أخرى', 'learning').ok).toBe(false);
    expect(set(s, 'saud', 'تجارة', 'trade').ok).toBe(true);
    expect(set(s, 'saud', 'سلام', 'peace').ok).toBe(true);
    const fourth = set(s, 'saud', 'جيش', 'army');
    expect(fourth.ok).toBe(false);
    expect(fourth.msg).toContain('ثلاثة');
    // dropping frees a place
    expect(applyAction(s, R(), fidOf(s, 'saud'), { t: 'ambitionDrop', id: s.ambitions[1].id }).ok).toBe(true);
    expect(set(s, 'saud', 'جيش', 'army').ok).toBe(true);
    // the other crown cannot drop it
    expect(applyAction(s, R(), fidOf(s, 'lina'), { t: 'ambitionDrop', id: s.ambitions[0].id }).ok).toBe(false);
  });

  it('shared ambitions need the other crown standing, and both crowns see them', () => {
    const { state: s } = game('amb-3');
    expect(set(s, 'lina', 'نصير إمبراطورية مع بعض', 'empire', true).ok).toBe(true);
    const amb = s.ambitions[0];
    expect(amb.shared).toBe(true);
    expect(ambitionsView(s, 'saud').some((x) => x.id === amb.id && !x.mine)).toBe(true);
    expect(ambitionsView(s, 'lina').some((x) => x.id === amb.id && x.mine)).toBe(true);
    // a personal ambition stays private to its crown
    set(s, 'saud', 'جامعة', 'learning');
    expect(ambitionsView(s, 'lina').some((x) => x.kind === 'learning')).toBe(false);
    // with the partner fallen, no new shared ambition
    s.players.saud.defeated = true;
    expect(set(s, 'lina', 'سلام مشترك', 'peace', true).ok).toBe(false);
  });

  it('stays honest over a played campaign: books balance, nothing is granted without change', () => {
    const { state: s } = game('amb-4');
    set(s, 'saud', 'أجمل عاصمة', 'capital');
    set(s, 'lina', 'خزينة عامرة', 'wealth');
    set(s, 'lina', 'سلام دائم', 'peace');
    for (let i = 0; i < 24; i++) resolveTurn(s);
    expect(s.invariantErrors).toEqual([]);
    for (const a of s.ambitions) {
      for (const m of a.milestones.filter((x) => x.done !== undefined)) expect(m.done!).toBeGreaterThan(a.created);
    }
    const peace = s.ambitions.find((a) => a.kind === 'peace')!;
    const atWarEver = s.events.some((e) => e.type === 'war.declared' && e.factions.includes(s.players.lina.faction));
    if (!atWarEver) expect(peace.milestones[0].done).toBeDefined(); // 12 months of real peace
  });
});
