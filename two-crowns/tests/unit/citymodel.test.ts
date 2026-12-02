// The city you can see is drawn only from what the simulation holds.
import { describe, expect, it } from 'vitest';
import { cityModel, houseCount, visualOf, type CityInput } from '../../src/client/cityModel';
import { cinematicsFrom, inaugurationFrom, resetCinematics } from '../../src/client/cinematics';
import { game } from './helpers';
import { buildView } from '../../src/sim/view';
import { resolveTurn } from '../../src/sim/turn';
import type { CustomSpec } from '../../src/sim/types';

const none = { irrigation: 0, granary: 0, market: 0, caravanserai: 0, road: 0, walls: 0, port: 0, madrasa: 0, hospital: 0, aqueduct: 0, barracks: 0, workshop: 0 };
const base = (over: Partial<CityInput> = {}): CityInput => ({
  id: 7, town: 'الرملة', kind: 'city', terrain: 'plains', coastal: false, river: false, walls: 0, port: 0, prosperity: 50, devastation: 0,
  famine: false, disease: false, pop: { farmers: 20000, artisans: 4000, merchants: 1500, nobles: 300, clergy: 400, scholars: 200, officials: 300 },
  popEst: 27000, buildings: { ...none }, season: 'الربيع', customs: [], ...over,
});

describe('city model', () => {
  it('is deterministic for the same city in the same state', () => {
    const a = cityModel(base({ buildings: { ...none, market: 2, madrasa: 1 } }));
    const b = cityModel(base({ buildings: { ...none, market: 2, madrasa: 1 } }));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    // another city looks different
    const c = cityModel(base({ id: 8, buildings: { ...none, market: 2, madrasa: 1 } }));
    expect(JSON.stringify(c.houses)).not.toBe(JSON.stringify(a.houses));
  });

  it('draws only the buildings and creations that exist, at their real level', () => {
    const m = cityModel(base({ buildings: { ...none, market: 2, hospital: 1 }, customs: [] }));
    expect(m.landmarks.map((l) => l.key).sort()).toEqual(['hospital', 'market']);
    expect(m.landmarks.find((l) => l.key === 'market')!.level).toBe(2);
    expect(m.creations).toEqual([]);
    expect(m.walls).toBeNull();
    expect(m.harbour).toBeNull();
    // a creation still awaiting the partner's approval, or rejected, does not stand anywhere
    const pending = cityModel(base({ customs: [{ id: 1, name: 'دار', category: 'education', scale: 'medium', status: 'awaiting', progress: 0, efficiency: 0, damaged: 0 }, { id: 2, name: 'سوق', category: 'trade', scale: 'small', status: 'rejected', progress: 0, efficiency: 0, damaged: 0 }] }));
    expect(pending.creations).toEqual([]);
    // a law has no building: it is counted, not drawn
    const law = cityModel(base({ customs: [{ id: 3, name: 'قانون الأسواق', kind: 'law', category: 'trade', scale: 'small', status: 'active', progress: 100, efficiency: 70, damaged: 0 }] }));
    expect(law.creations).toEqual([]);
    expect(law.decrees).toBe(1);
  });

  it('shows each creation by its field, size and real status', () => {
    const customs = [
      { id: 10, name: 'أكاديمية', category: 'military', scale: 'large', status: 'building', progress: 42, efficiency: 0, damaged: 0 },
      { id: 11, name: 'جامعة', category: 'education', scale: 'grand', status: 'active', progress: 100, efficiency: 80, damaged: 0 },
      { id: 12, name: 'بيمارستان', category: 'health', scale: 'small', status: 'suspended', progress: 100, efficiency: 50, damaged: 0 },
      { id: 13, name: 'سوق', category: 'trade', scale: 'medium', status: 'destroyed', progress: 100, efficiency: 0, damaged: 100 },
      { id: 14, name: 'خان', category: 'economy', scale: 'medium', status: 'active', progress: 100, efficiency: 60, damaged: 35 },
    ];
    const m = cityModel(base({ customs }));
    const by = (id: number) => m.creations.find((c) => c.id === id)!;
    expect(by(10).shape).toBe('fort');
    expect(by(10).visual).toBe('scaffold');
    expect(by(10).progress).toBe(42);
    expect(by(11).shape).toBe('library');
    expect(by(11).visual).toBe('lit');
    expect(by(11).glow).toBeCloseTo(0.8);
    expect(by(11).size).toBeGreaterThan(by(10).size);
    expect(by(12).visual).toBe('grey');
    expect(by(13).visual).toBe('ruins');
    expect(by(14).smoke).toBe(true);
    expect(visualOf('closed')).toBe('muted');
    expect(visualOf('sold')).toBe('muted');
    expect(visualOf('failed')).toBe('abandoned');
  });

  it('grows with the population, and shows ruin, war and want where they are real', () => {
    expect(houseCount(3_000)).toBeLessThan(houseCount(30_000));
    expect(houseCount(30_000)).toBeLessThan(houseCount(300_000));
    const small = cityModel(base({ pop: undefined, popEst: 4000 }));
    const big = cityModel(base({ pop: undefined, popEst: 400_000 }));
    expect(big.houses.length).toBeGreaterThan(small.houses.length);
    const calm = cityModel(base());
    expect(calm.ruins.length).toBe(0);
    expect(calm.houses.some((h) => h.ruined)).toBe(false);
    expect(calm.tents.length).toBe(0);
    const ruined = cityModel(base({ devastation: 70 }));
    expect(ruined.ruins.length).toBeGreaterThan(0);
    expect(ruined.houses.filter((h) => h.ruined).length).toBeGreaterThan(0);
    const besieged = cityModel(base({ walls: 2, siege: { by: 3, progress: 70 } }));
    expect(besieged.tents.length).toBeGreaterThan(0);
    expect(besieged.walls).toEqual({ level: 2, breached: true });
    expect(besieged.people.length).toBe(0);
    const hungry = cityModel(base({ famine: true, buildings: { ...none, market: 1 } }));
    expect(hungry.stalls).toEqual({ empty: true });
    const port = cityModel(base({ coastal: true, port: 2 }));
    expect(port.harbour!.ships).toBeGreaterThanOrEqual(2);
    const rich = cityModel(base({ prosperity: 90 }));
    const poor = cityModel(base({ prosperity: 10 }));
    expect(rich.lanterns.length).toBeGreaterThan(poor.lanterns.length);
  });
});

describe('inauguration ceremonies', () => {
  it('are staged from a real completed creation, with the real court and real figures', () => {
    resetCinematics();
    const { state: s } = game('cine-ina');
    const fid = s.players.saud.faction;
    s.factions[fid].treasury += 20000;
    const spec: CustomSpec = { name: 'أكاديمية الفرسان', kind: 'institution', category: 'military', scale: 'medium', location: s.factions[fid].capital, purpose: '', effects: [{ target: 'armyTraining' }, { target: 'officers' }], reactions: [], phased: false };
    s.players.saud.orders.push({ oid: 'ina_1', action: { t: 'customFound', spec }, submittedDay: s.day });
    let opened = false;
    for (let i = 0; i < 24 && !opened; i++) {
      const before = s.day;
      resolveTurn(s);
      const v = buildView(s, 'saud');
      const cines = cinematicsFrom(v, before);
      const ina = cines.find((c) => c.kind === 'inauguration');
      if (ina) {
        opened = true;
        const c = v.customs.find((x) => x.name === 'أكاديمية الفرسان')!;
        expect(ina.headline).toContain('أكاديمية الفرسان');
        expect(ina.text).toContain(c.town);
        expect(ina.lines!.join(' ')).toContain(String(c.effects[0].label));
        // the figures on screen are the creation's own
        expect(ina.lines!.join(' ')).toMatch(/[٠-٩0-9]/);
        // and it is never staged twice
        expect(cinematicsFrom(v, before).some((x) => x.kind === 'inauguration')).toBe(false);
      }
    }
    expect(opened).toBe(true);
  });

  it('are not invented for events that are not completions of our own creations', () => {
    const { state: s } = game('cine-none');
    const v = buildView(s, 'saud');
    const fake = { id: 999999, day: s.day, date: '', type: 'custom.completed', headline: null, text: 'اكتمل «لا وجود له» في مكان ما.', tone: 'good' as const, important: true, factions: [v.me.faction] };
    expect(inaugurationFrom(v, fake)).toBeNull();
  });
});
