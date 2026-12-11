// Data integrity + lab engine unit tests. Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { ELEMENTS, BY_SYM, FAMILIES, gridPos, searchElements } from '../site/assets/js/data.js';
import {
  CATALOG, EXPERIMENTS, LOCKED, HAZARD_DEMO, evaluate, isBalanced, molarMass, classifyFreeText,
  MIN_GRAMS, MAX_GRAMS,
} from '../site/assets/js/lab-engine.js';
import { parseGrams, normalizeText } from '../site/assets/js/util.js';

const el = (s) => BY_SYM.get(s);
const iso = (s, a) => el(s).isotopes.find((i) => i.a === a);

test('118 unique elements in the conventional layout', () => {
  assert.equal(ELEMENTS.length, 118);
  assert.deepEqual(ELEMENTS.map((e) => e.z), Array.from({ length: 118 }, (_, i) => i + 1));
  assert.equal(new Set(ELEMENTS.map((e) => e.sym)).size, 118);
  assert.equal(new Set(ELEMENTS.map((e) => e.ar)).size, 118);
  assert.equal(new Set(ELEMENTS.map((e) => e.en)).size, 118);
  const pos = ELEMENTS.map((e) => { const p = gridPos(e); return `${p.col},${p.row}`; });
  assert.equal(new Set(pos).size, 118, 'grid positions unique');
  const perPeriod = [1, 2, 3, 4, 5, 6, 7].map((p) => ELEMENTS.filter((e) => e.period === p).length);
  assert.deepEqual(perPeriod, [2, 8, 8, 18, 18, 32, 32]);
  // landmarks of the conventional table
  assert.deepEqual(gridPos(el('H')), { col: 1, row: 1 });
  assert.deepEqual(gridPos(el('He')), { col: 18, row: 1 });
  assert.deepEqual(gridPos(el('B')), { col: 13, row: 2 });
  assert.deepEqual(gridPos(el('Fe')), { col: 8, row: 4 });
  assert.deepEqual(gridPos(el('Hf')), { col: 4, row: 6 });
  assert.deepEqual(gridPos(el('La')), { col: 3, row: 9 });
  assert.deepEqual(gridPos(el('Lu')), { col: 17, row: 9 });
  assert.deepEqual(gridPos(el('Ac')), { col: 3, row: 10 });
  assert.deepEqual(gridPos(el('Lr')), { col: 17, row: 10 });
  assert.deepEqual(gridPos(el('Og')), { col: 18, row: 7 });
  for (const e of ELEMENTS) {
    assert.ok(FAMILIES.some((f) => f.id === e.family), `family of ${e.sym}`);
    assert.ok(['metal', 'nonmetal', 'metalloid', 'uncertain'].includes(e.metal));
    assert.equal(e.shells.reduce((a, b) => a + b, 0), e.z, `electron shells of ${e.sym}`);
  }
  assert.equal(ELEMENTS.filter((e) => e.family === 'lanthanide').length, 15);
  assert.equal(ELEMENTS.filter((e) => e.family === 'actinide').length, 15);
});

test('standard atomic weights: H, O, Fe, U, Og and revisions', () => {
  assert.equal(ELEMENTS.filter((e) => e.saw).length, 84);
  assert.deepEqual(el('H').saw.interval, ['1.00784', '1.00811']);
  assert.equal(el('H').saw.value, '1.0080');
  assert.deepEqual(el('O').saw.interval, ['15.99903', '15.99977']);
  assert.equal(el('O').saw.value, '15.999');
  assert.equal(el('Fe').saw.value, '55.845');
  assert.equal(el('Fe').saw.unc, '0.002');
  assert.equal(el('Fe').saw.interval, null);
  assert.equal(el('U').saw.value, '238.02891');
  assert.equal(el('U').saw.unc, '0.00003');
  assert.equal(el('U').radioactive, true);
  assert.equal(el('Og').saw, null);
  assert.equal(el('Og').molar, null);
  assert.equal(el('Tc').saw, null);
  assert.equal(el('Zr').saw.value, '91.222');
  assert.equal(el('Gd').saw.value, '157.249');
  assert.equal(el('Lu').saw.value, '174.96669');
  for (const e of ELEMENTS) {
    if (!e.saw) assert.equal(e.molar, null, `${e.sym}: no SAW -> no molar mass`);
    else assert.equal(e.molar, Number(e.saw.value));
  }
});

test('isotopes: real mass numbers, neutrons = A - Z, sourced masses', () => {
  const H = el('H');
  assert.deepEqual(H.isotopes.map((i) => i.a), [1, 2, 3]);
  assert.deepEqual(H.isotopes.map((i) => i.n), [0, 1, 2]);
  assert.equal(iso('H', 3).radioactive, true);
  assert.deepEqual(el('C').isotopes.map((i) => i.a), [12, 13, 14]);
  assert.equal(iso('C', 12).n, 6);
  assert.equal(iso('C', 13).n, 7);
  assert.equal(iso('C', 12).mass, '12');
  assert.equal(iso('C', 12).exact, true);
  assert.ok(iso('C', 13).mass.startsWith('13.00335483'));
  assert.equal(iso('C', 14).radioactive, true);
  assert.deepEqual(el('O').isotopes.filter((i) => i.natural).map((i) => i.a), [16, 17, 18]);
  assert.deepEqual(el('Cl').isotopes.filter((i) => i.natural).map((i) => i.a), [35, 37]);
  assert.ok(el('Cl').isotopes.some((i) => i.a === 36 && i.radioactive));
  assert.equal(el('Fe').defIso, 56);
  assert.equal(iso('Fe', 56).n, 30);
  assert.ok(iso('Fe', 56).mass.startsWith('55.93493'));
  assert.deepEqual(el('U').isotopes.filter((i) => i.natural).map((i) => i.a), [234, 235, 238]);
  assert.equal(iso('U', 238).n, 146);
  assert.ok(el('Og').isotopes.some((i) => i.a === 294 && i.n === 176));
  for (const e of ELEMENTS) {
    assert.ok(e.isotopes.length > 0, e.sym);
    assert.ok(e.isotopes.some((i) => i.a === e.defIso), `default isotope listed for ${e.sym}`);
    for (const i of e.isotopes) {
      assert.ok(Number.isInteger(i.a) && Number.isInteger(i.n), `${e.sym}-${i.a}`);
      assert.equal(i.n, i.a - e.z, `neutrons of ${e.sym}-${i.a}`);
      assert.ok(Math.abs(Number(i.mass) - i.a) < 0.5, `isotope mass near A for ${e.sym}-${i.a}`);
      if (!i.natural) assert.ok(i.radioactive && i.hl, `${e.sym}-${i.a} listed only as a radioactive isotope with half-life`);
    }
    // Monoisotopic elements: SAW must equal the isotope mass within its uncertainty
    const nat = e.isotopes.filter((i) => i.natural);
    if (e.saw && !e.saw.interval && nat.length === 1 && nat[0].abund?.v === '1') {
      assert.ok(Math.abs(Number(e.saw.value) - Number(nat[0].mass)) <= Number(e.saw.unc) + 1e-9, `monoisotopic ${e.sym}`);
    }
  }
});

test('representative abundances are consistent with standard atomic weights', () => {
  // weighted mean of isotope masses vs. SAW for single-value elements with value abundances
  let checked = 0;
  for (const e of ELEMENTS) {
    if (!e.saw || e.saw.interval) continue;
    const nat = e.isotopes.filter((i) => i.natural && i.abund && i.abund.v);
    if (nat.length < 2 || nat.length !== e.isotopes.filter((i) => i.natural).length) continue;
    const sumF = nat.reduce((a, i) => a + Number(i.abund.v), 0);
    if (Math.abs(sumF - 1) > 0.002) continue;
    const mean = nat.reduce((a, i) => a + Number(i.abund.v) * Number(i.mass), 0) / sumF;
    const tol = Math.max(Number(e.saw.unc) * 3, Number(e.saw.value) * 2e-5);
    assert.ok(Math.abs(mean - Number(e.saw.value)) <= tol, `${e.sym}: mean ${mean} vs ${e.saw.value}`);
    checked++;
  }
  assert.ok(checked >= 40, `checked ${checked} elements`);
});

test('search: Arabic, English, symbol, number', () => {
  const one = (q) => [...searchElements(q)];
  assert.deepEqual(one('حديد'), [26]);
  assert.deepEqual(one('الحديد'), [26]);
  assert.ok(one('اكسجين').includes(8));
  assert.ok(one('أكسجين').includes(8));
  assert.ok(one('oxygen').includes(8));
  assert.equal(one('Fe')[0], 26);
  assert.equal(one('fe')[0], 26);
  assert.deepEqual(one('26'), [26]);
  assert.deepEqual(one('٢٦'), [26]);
  assert.deepEqual(one('119'), []);
  assert.deepEqual(one('خارصين'), [30]);
  assert.equal(searchElements('   '), null);
  assert.equal(normalizeText('الأُكسجين'), 'اكسجين');
});

test('lab: every vetted equation is balanced; catalog is safe', () => {
  for (const x of EXPERIMENTS.filter((x) => x.type === 'reaction')) assert.ok(isBalanced(x), x.id);
  const ids = new Set(CATALOG.map((m) => m.id));
  for (const x of EXPERIMENTS) for (const k of x.key) assert.ok(ids.has(k), `${x.id} uses only catalog ids`);
  for (const m of CATALOG.filter((m) => m.kind === 'element')) assert.equal(BY_SYM.get(m.id).radioactive, false);
  assert.ok(LOCKED.every((e) => e.radioactive));
  assert.ok(!/[A-Z][a-z]?\d|\bg\b|غ\b/.test(HAZARD_DEMO.body), 'hazard demo carries no formula or amount');
  assert.equal(HAZARD_DEMO.title, 'خطأ: خطر انفجار');
  // molar masses from the element data
  assert.ok(Math.abs(molarMass('citric') - 192.123) < 0.001);
  assert.ok(Math.abs(molarMass('bicarb') - 84.006) < 0.001);
  assert.ok(Math.abs(molarMass('co2') - 44.009) < 0.001);
});

test('lab: citric acid + baking soda + water — mass balance and excess', () => {
  const r = evaluate([{ id: 'citric', grams: 2 }, { id: 'bicarb', grams: 2 }, { id: 'water', grams: 100 }]);
  assert.equal(r.status, 'ok');
  assert.equal(r.type, 'reaction');
  assert.equal(r.limiting, 'bicarb');
  assert.equal(r.stoichiometric, false);
  const used = (2 / molarMass('bicarb') / 3) * molarMass('citric');
  assert.ok(Math.abs(r.leftovers[0].grams - (2 - used)) < 1e-9);
  assert.equal(r.leftovers[0].s, 'citric');
  assert.ok(Math.abs(r.totalAfter - r.totalBefore) < 1e-9, 'mass conserved');
  const co2 = r.products.find((p) => p.s === 'co2');
  assert.ok(Math.abs(co2.grams - (2 / molarMass('bicarb')) * molarMass('co2')) < 1e-9);
  assert.ok(Math.abs(r.inBeaker - (r.totalBefore - co2.grams)) < 1e-9, 'gas leaves the open beaker');
  // swap the excess
  const r2 = evaluate([{ id: 'citric', grams: 0.5 }, { id: 'bicarb', grams: 5 }, { id: 'water', grams: 50 }]);
  assert.equal(r2.limiting, 'citric');
  assert.equal(r2.leftovers[0].s, 'bicarb');
});

test('lab: stoichiometric mix leaves nothing over', () => {
  const nCit = 0.01;
  const r = evaluate([{ id: 'citric', grams: nCit * molarMass('citric') }, { id: 'bicarb', grams: 3 * nCit * molarMass('bicarb') }, { id: 'water', grams: 100 }]);
  assert.equal(r.stoichiometric, true);
  assert.equal(r.limiting, null);
  assert.deepEqual(r.leftovers, []);
  assert.ok(Math.abs(r.totalAfter - r.totalBefore) < 1e-9);
});

test('lab: vinegar models 5% acetic acid; chalk reaction conserves mass', () => {
  const r = evaluate([{ id: 'vinegar', grams: 100 }, { id: 'bicarb', grams: 10 }]);
  assert.equal(r.status, 'ok');
  const acetic = r.reactants.find((x) => x.s === 'acetic');
  assert.ok(Math.abs(acetic.grams - 5) < 1e-12);
  assert.equal(r.limiting, 'acetic');
  assert.ok(Math.abs(r.totalAfter - 110) < 1e-9);
  const c = evaluate([{ id: 'chalk', grams: 1 }, { id: 'vinegar', grams: 200 }]);
  assert.equal(c.limiting, 'caco3');
  assert.ok(Math.abs(c.totalAfter - c.totalBefore) < 1e-9);
});

test('lab: physical mixing and no-reaction are distinct from unavailable', () => {
  const p = evaluate([{ id: 'salt', grams: 5 }, { id: 'water', grams: 100 }]);
  assert.equal(p.status, 'ok');
  assert.equal(p.type, 'physical');
  assert.equal(p.totalAfter, 105);
  const n = evaluate([{ id: 'Cu', grams: 10 }, { id: 'water', grams: 50 }]);
  assert.equal(n.type, 'none');
  assert.equal(evaluate([{ id: 'Fe', grams: 5 }, { id: 'citric', grams: 5 }]).status, 'unavailable');
  assert.equal(evaluate([{ id: 'bicarb', grams: 5 }, { id: 'vinegar', grams: 50 }, { id: 'water', grams: 50 }]).status, 'unavailable', 'exact match only');
  assert.equal(evaluate([{ id: 'bleach', grams: 5 }, { id: 'water', grams: 5 }]).status, 'unknown-material');
  assert.equal(evaluate([{ id: 'z:92', grams: 5 }, { id: 'water', grams: 5 }]).status, 'blocked-radioactive');
});

test('lab: input bounds', () => {
  assert.equal(evaluate([{ id: 'salt', grams: 0.05 }, { id: 'water', grams: 10 }]).status, 'invalid');
  assert.equal(evaluate([{ id: 'salt', grams: 501 }, { id: 'water', grams: 10 }]).status, 'invalid');
  assert.equal(evaluate([{ id: 'salt', grams: NaN }, { id: 'water', grams: 10 }]).status, 'invalid');
  assert.equal(evaluate([{ id: 'salt', grams: 1 }]).status, 'invalid');
  assert.equal(evaluate([{ id: 'salt', grams: 1 }, { id: 'salt', grams: 2 }]).status, 'invalid');
  assert.equal(evaluate(['salt', 'water', 'sugar', 'sand', 'Fe'].map((id) => ({ id, grams: 1 }))).status, 'invalid');
  assert.deepEqual(parseGrams('٢٫٥', MIN_GRAMS, MAX_GRAMS), { ok: true, value: 2.5 });
  assert.deepEqual(parseGrams('0.1', MIN_GRAMS, MAX_GRAMS), { ok: true, value: 0.1 });
  assert.deepEqual(parseGrams('500', MIN_GRAMS, MAX_GRAMS), { ok: true, value: 500 });
  for (const bad of ['', ' ', '-1', '0', '0.09', '500.001', '1e3', 'abc', '1.2345', 'Infinity', '12,5,1']) {
    assert.equal(parseGrams(bad, MIN_GRAMS, MAX_GRAMS).ok, false, `rejects "${bad}"`);
  }
});

test('lab: free text is matched only against the catalog and element names', () => {
  assert.equal(classifyFreeText('يورانيوم').kind, 'radioactive');
  assert.equal(classifyFreeText('U').kind, 'radioactive');
  assert.equal(classifyFreeText('بلوتونيوم').kind, 'radioactive');
  assert.equal(classifyFreeText('صوديوم').kind, 'not-in-catalog');
  assert.deepEqual(classifyFreeText('حديد'), { kind: 'catalog', id: 'Fe' });
  assert.deepEqual(classifyFreeText('ملح'), { kind: 'catalog', id: 'salt' });
  assert.equal(classifyFreeText('بنزين').kind, 'unknown');
  assert.equal(classifyFreeText('مادة سرية').kind, 'unknown');
  assert.equal(classifyFreeText('').kind, 'empty');
});
