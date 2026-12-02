// The legacy: titles only from real accomplishments, once each, with the facts
// that earned them; shames only when the record justifies them.
import { describe, expect, it } from 'vitest';
import { game } from './helpers';
import { legacyStep, legacyView } from '../../src/sim/legacy';
import { ambitionStep } from '../../src/sim/ambitions';
import { resolveTurn } from '../../src/sim/turn';
import { addEvent, charById } from '../../src/sim/util';
import type { GameState, Seat } from '../../src/sim/types';

const fid = (s: GameState, seat: Seat) => s.players[seat].faction;
const ruler = (s: GameState, seat: Seat) => charById(s, s.factions[fid(s, seat)].ruler)!;
const step = (s: GameState) => {
  ambitionStep(s);
  legacyStep(s);
};
const titlesOf = (s: GameState, seat: Seat | 'both') => s.legacy.filter((t) => t.seat === seat);

describe('legacy titles', () => {
  it('grants nothing for a realm that has done nothing yet', () => {
    const { state: s } = game('lg-0');
    step(s);
    for (let i = 0; i < 3; i++) resolveTurn(s);
    expect(s.legacy.filter((t) => t.tone === 'glory' && t.key !== 'unifiers')).toEqual([]);
  });

  it('a conqueror is named once, in the right form for a king and a queen, with the real numbers', () => {
    const { state: s } = game('lg-1');
    step(s);
    for (const seat of ['saud', 'lina'] as Seat[]) {
      const id = fid(s, seat);
      const take = s.provinces.filter((p) => p.owner >= 0 && p.owner !== fid(s, 'saud') && p.owner !== fid(s, 'lina') && s.factions[p.owner].capital !== p.id).slice(seat === 'saud' ? 0 : 5, seat === 'saud' ? 5 : 10);
      for (const p of take) {
        p.owner = id;
        p.controller = id;
      }
    }
    step(s);
    step(s);
    const sa = titlesOf(s, 'saud').filter((t) => t.key.startsWith('conqueror'));
    const li = titlesOf(s, 'lina').filter((t) => t.key.startsWith('conqueror'));
    expect(sa.length).toBe(1);
    expect(li.length).toBe(1);
    const rs = ruler(s, 'saud');
    const rl = ruler(s, 'lina');
    expect(sa[0].title).toBe(`${rs.name} ${rs.gender === 'f' ? 'الفاتحة' : 'الفاتح'}`);
    expect(li[0].title).toBe(`${rl.name} ${rl.gender === 'f' ? 'الفاتحة' : 'الفاتح'}`);
    expect(rl.gender).toBe('f');
    expect(li[0].title.endsWith('الفاتحة')).toBe(true);
    expect(sa[0].reason).toMatch(/إقليمًا/);
    const ev = s.events.filter((e) => e.type === 'legacy.title');
    expect(ev.every((e) => e.important && e.cinematic === 'legacy' && e.vis === 'public')).toBe(true);
    expect(legacyView(s).titles.length).toBe(s.legacy.length);
  });

  it('shames only what the record justifies: two executions are not tyranny, three are', () => {
    const { state: s } = game('lg-2');
    step(s);
    const id = fid(s, 'saud');
    addEvent(s, 'execution', [id], 'public', { char: 1, faction: id, guilty: true });
    addEvent(s, 'execution', [id], 'public', { char: 2, faction: id, guilty: false });
    step(s);
    expect(titlesOf(s, 'saud').some((t) => t.key.startsWith('tyrant'))).toBe(false);
    addEvent(s, 'execution', [id], 'public', { char: 3, faction: id, guilty: false });
    // the other crown's executions do not count against this one
    addEvent(s, 'execution', [fid(s, 'lina')], 'public', { char: 4, faction: fid(s, 'lina') });
    step(s);
    step(s);
    const t = titlesOf(s, 'saud').filter((x) => x.key.startsWith('tyrant'));
    expect(t.length).toBe(1);
    expect(t[0].tone).toBe('shame');
    expect(titlesOf(s, 'lina').some((x) => x.key.startsWith('tyrant'))).toBe(false);
  });

  it('remembers a default and a lost capital as shames, and a long peace as glory', () => {
    const { state: s } = game('lg-3');
    step(s);
    const fl = s.factions[fid(s, 'lina')];
    fl.creditDefaults += 1;
    addEvent(s, 'capital.fallen', [99, fl.id], 'public', { prov: fl.capital, by: 99, from: fl.id, owner: fl.id });
    step(s);
    const keys = titlesOf(s, 'lina').map((t) => t.key);
    expect(keys).toContain('spendthrift:lina');
    expect(keys).toContain('lostCapital:lina');
    expect(titlesOf(s, 'lina').find((t) => t.key === 'spendthrift:lina')!.title.endsWith('المبذّرة')).toBe(true);
    // ten years without war, counted from when the campaign was first measured
    const fs = s.factions[fid(s, 'saud')];
    s.day += 10 * 360 + 30;
    fs.lastAction['peace_since'] = 0;
    fs.lastAction['lg_init'] = 0;
    s.wars = s.wars.filter((w) => !w.attackers.includes(fs.id) && !w.defenders.includes(fs.id));
    step(s);
    expect(titlesOf(s, 'saud').some((t) => t.key === 'peacemaker:saud')).toBe(true);
  });

  it('joint titles for what the two crowns achieved together', () => {
    const { state: s } = game('lg-4');
    step(s);
    expect(s.legacy.some((t) => t.key === 'unifiers')).toBe(false);
    s.treaties.push({ id: s.nextId++, type: 'union', a: fid(s, 'saud'), b: fid(s, 'lina'), secret: false, since: s.day, until: 1e9 });
    s.bilateral.sharedVictories = 3;
    step(s);
    step(s);
    const both = titlesOf(s, 'both');
    expect(both.filter((t) => t.key === 'unifiers').length).toBe(1);
    expect(both.find((t) => t.key === 'unifiers')!.title).toContain('موحدا العروش');
    expect(both.some((t) => t.key === 'allies')).toBe(true);
    // a deep bond must last three years before history calls it so
    s.bilateral.bond = 90;
    step(s);
    expect(both.some((t) => t.key === 'companions')).toBe(false);
    s.day += 3 * 360 + 10;
    step(s);
    expect(titlesOf(s, 'both').some((t) => t.key === 'companions')).toBe(true);
  });

  it('stays consistent over five played years: unique titles, every one with its reason, books balanced', () => {
    const { state: s } = game('lg-5');
    for (let i = 0; i < 60; i++) resolveTurn(s);
    expect(s.invariantErrors).toEqual([]);
    const keys = s.legacy.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const t of s.legacy) expect(t.reason.length).toBeGreaterThan(5);
    // an upgraded campaign: baselines are taken when first seen, never invented
    const f = s.factions[fid(s, 'saud')];
    expect(f.lastAction['lg_init']).toBeDefined();
  });
});
