// The living story is made only of real events: causal chains, biographies,
// and monthly chapters that respect what each crown may know.
import { describe, expect, it } from 'vitest';
import { game } from './helpers';
import { resolveTurn } from '../../src/sim/turn';
import { buildChapter, storyStep } from '../../src/sim/story';
import { narrate } from '../../src/sim/narrative';
import { applyAction } from '../../src/sim/actions';
import { addEvent } from '../../src/sim/util';
import { Rng } from '../../src/sim/rng';
import type { CustomSpec, GameState, Seat } from '../../src/sim/types';
import { STATE_VERSION } from '../../src/sim/types';
import { migrateState } from '../../src/server/migrate';

let oid = 0;
const order = (s: GameState, seat: Seat, action: any) => s.players[seat].orders.push({ oid: `st_${++oid}`, action, submittedDay: s.day });
const academy = (s: GameState, seat: Seat): CustomSpec => ({ name: 'أكاديمية التجنيد', kind: 'institution', category: 'military', scale: 'medium', location: s.factions[s.players[seat].faction].capital, purpose: '', effects: [{ target: 'armyTraining' }, { target: 'officers' }], reactions: [{ group: 'soldiers', sign: 1 }], phased: false });

describe('causal story', () => {
  it("links an institution's whole life back to its founding, as one arc", () => {
    const { state: s } = game('story-1');
    const fid = s.players.saud.faction;
    s.factions[fid].treasury += 8000;
    order(s, 'saud', { t: 'customFound', spec: academy(s, 'saud') });
    for (let i = 0; i < 30; i++) resolveTurn(s);
    const c = s.customs[0];
    const arc = s.arcs.find((a) => a.key === `custom:${c.id}`)!;
    expect(arc).toBeTruthy();
    expect(arc.kind).toBe('institution');
    const evs = arc.events.map((id) => s.events.find((e) => e.id === id)!).filter(Boolean);
    expect(evs.map((e) => e.type)).toEqual(expect.arrayContaining(['custom.founded', 'custom.completed']));
    // every event after the founding points to an earlier real event of the same story
    for (const e of evs.slice(1)) {
      expect(e.cause).toBeDefined();
      const cause = s.events.find((x) => x.id === e.cause)!;
      expect(cause.day).toBeLessThanOrEqual(e.day);
    }
  });

  it('writes biographies from what really happened to a person', () => {
    const { state: s } = game('story-2');
    const fid = s.players.saud.faction;
    const f = s.factions[fid];
    const ch = s.characters.find((c) => c.alive && c.faction === fid && !c.office && c.id !== f.ruler && c.role !== 'ruler')!;
    applyAction(s, new Rng([1, 2, 3, 4]), fid, { t: 'appoint', office: 'military', char: ch.id });
    expect(ch.bio?.at(-1)?.text).toContain('عُيّن');
    // a battle he commands, recorded by the simulation, enters his life
    const first = s.events.length;
    addEvent(s, 'battle', [fid, s.players.lina.faction], 'public', { prov: f.capital, att: fid, def: s.players.lina.faction, winner: fid, cmdA: ch.id, cmdD: -1, decisive: true });
    storyStep(s, first);
    expect(ch.bio?.at(-1)?.text).toContain('انتصر في معركة');
    expect(s.arcs.some((a) => a.key === `char:${ch.id}`)).toBe(true);
  });
});

describe('monthly chapters', () => {
  it("are built from real events only, and never show the other crown's private ones", () => {
    const { state: s } = game('story-3');
    const fs = s.players.saud.faction;
    const fl = s.players.lina.faction;
    s.factions[fs].treasury += 6000;
    s.factions[fl].treasury += 6000;
    order(s, 'saud', { t: 'customFound', spec: academy(s, 'saud') });
    order(s, 'lina', { t: 'customFound', spec: { ...academy(s, 'lina'), name: 'دار الحكمة السرية' } });
    const from = s.day;
    resolveTurn(s);
    const cs = buildChapter(s, 'saud', from, s.day + 1, 1, 1);
    const cl = buildChapter(s, 'lina', from, s.day + 1, 1, 1);
    const text = (c: typeof cs) => c.sections.flatMap((x) => x.items.map((i) => i.text)).join('\n');
    expect(text(cs)).toContain('أكاديمية التجنيد');
    expect(text(cs)).not.toContain('دار الحكمة السرية');
    expect(text(cl)).toContain('دار الحكمة السرية');
    expect(text(cl)).not.toContain('أكاديمية التجنيد');
    // every line is a real event, narrated exactly as the chronicle narrates it
    for (const sec of cs.sections) {
      if (sec.key === 'decisions') continue;
      for (const it of sec.items) {
        const ev = s.events.find((e) => e.id === it.id)!;
        expect(ev).toBeTruthy();
        expect(it.text).toBe(narrate(s, ev, fs).text);
      }
    }
    expect(cs.title.length).toBeGreaterThan(3);
    expect(['calm', 'notable', 'tense', 'crisis', 'war']).toContain(cs.intensity);
  });

  it('keep the story coherent and bounded over years', () => {
    const { state: s } = game('story-4');
    for (const seat of ['saud', 'lina'] as Seat[]) {
      s.factions[s.players[seat].faction].treasury += 9000;
      order(s, seat, { t: 'customFound', spec: academy(s, seat) });
    }
    let lastDay = -1;
    let consequences = 0;
    for (let i = 0; i < 60; i++) {
      const from = s.day;
      resolveTurn(s);
      const ch = buildChapter(s, 'saud', from, s.day + 1, i + 1, i + 1);
      expect(ch.fromDay).toBeGreaterThan(lastDay);
      lastDay = ch.fromDay;
      consequences += ch.sections.find((x) => x.key === 'consequences')?.items.length ?? 0;
    }
    expect(s.arcs.length).toBeLessThanOrEqual(300);
    expect(s.invariantErrors).toEqual([]);
    // what was done years ago keeps surfacing as the cause of later events
    expect(consequences).toBeGreaterThan(0);
  });
});

describe('older campaigns', () => {
  it('upgrade in place to 2.0 and get chapters rebuilt only from their real event log', () => {
    const { state: s0 } = game('story-old');
    for (let i = 0; i < 6; i++) resolveTurn(s0);
    // a 1.x save: no creations, no story arcs, no causal links
    const old = JSON.parse(JSON.stringify(s0));
    old.version = 3;
    delete old.customs;
    delete old.arcs;
    for (const e of old.events) { delete e.cause; delete e.arc; }
    for (const c of old.characters) { delete c.bio; delete c.origin; }
    const ids = new Set(old.events.map((e: any) => e.id));
    const s = migrateState(old);
    expect(s.version).toBe(STATE_VERSION);
    expect(s.customs).toEqual([]);
    expect(s.arcs).toEqual([]);
    // nothing of the past is lost or invented
    expect(s.events.map((e) => e.id)).toEqual([...ids]);
    // a reconstructed chapter for a past month uses only events that really happened
    const ch = buildChapter(s, 'saud', s.day - 60, s.day - 30, 1, s.turn - 2);
    for (const sec of ch.sections) for (const it of sec.items) if (sec.key !== 'decisions') expect(ids.has(it.id)).toBe(true);
    // and the campaign plays on, with 2.0 creations, without breaking its books
    s.factions[s.players.saud.faction].treasury += 6000;
    order(s, 'saud', { t: 'customFound', spec: academy(s, 'saud') });
    for (let i = 0; i < 3; i++) resolveTurn(s);
    expect(s.customs.length).toBe(1);
    expect(s.invariantErrors).toEqual([]);
  });
});
