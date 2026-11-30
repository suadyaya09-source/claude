// Consistency checks run after every turn. Violations are recorded (and fail
// the automated test suites); they never silently "fix" the world.

import { EXPENSE_SINKS, INCOME_SOURCES, ledgerBalanceError } from './ledger';
import type { GameState } from './types';
import { KLASSES, UNIT_TYPES } from './types';
import { totalHumans } from './turn';

export function checkInvariants(state: GameState, popBefore?: number): string[] {
  const errs: string[] = [];
  for (const f of state.factions) {
    if (!Number.isFinite(f.treasury)) errs.push(`F${f.id} treasury not finite`);
    if (f.treasury < -0.01) errs.push(`F${f.id} treasury negative ${f.treasury}`);
    const e = ledgerBalanceError(f);
    if (Math.abs(e) > 0.5) errs.push(`F${f.id} ledger mismatch ${e.toFixed(2)}`);
    for (const k of Object.keys(f.ledger.income)) if (!INCOME_SOURCES.has(k)) errs.push(`F${f.id} unknown income ${k}`);
    for (const k of Object.keys(f.ledger.expense)) if (!EXPENSE_SINKS.has(k)) errs.push(`F${f.id} unknown expense ${k}`);
    for (const l of f.loans) if (!(l.principal >= 0) || !Number.isFinite(l.rate)) errs.push(`F${f.id} bad loan`);
    if (!(f.granary >= -1e-6) || !Number.isFinite(f.granary)) errs.push(`F${f.id} granary ${f.granary}`);
    if (!(f.manpower >= -1e-6)) errs.push(`F${f.id} manpower ${f.manpower}`);
    for (const [k, g] of Object.entries(f.groups)) if (!(g.loyalty >= 0 && g.loyalty <= 100)) errs.push(`F${f.id} group ${k} loyalty ${g.loyalty}`);
    if (!(f.priceLevel > 0) || !Number.isFinite(f.priceLevel)) errs.push(`F${f.id} priceLevel ${f.priceLevel}`);
    if (!(f.merchantCapital >= 0)) errs.push(`F${f.id} merchantCapital ${f.merchantCapital}`);
    if (f.relations.length !== state.factions.length) errs.push(`F${f.id} relations length`);
  }
  for (const p of state.provinces) {
    for (const k of KLASSES) {
      const v = p.pop[k];
      if (!Number.isFinite(v) || v < 0 || Math.round(v) !== v) errs.push(`P${p.id} pop ${k}=${v}`);
    }
    if (!(p.food >= -1e-3) || !Number.isFinite(p.food)) errs.push(`P${p.id} food ${p.food}`);
    if (p.owner >= state.factions.length || p.controller >= state.factions.length) errs.push(`P${p.id} bad owner`);
    if (p.owner >= 0 && !state.factions[p.owner].alive) errs.push(`P${p.id} owned by dead realm`);
    if (p.terrain === 'sea' && p.owner >= 0) errs.push(`P${p.id} sea owned`);
  }
  for (const a of state.armies) {
    for (const u of UNIT_TYPES) if (!Number.isFinite(a.units[u]) || a.units[u] < 0) errs.push(`A${a.id} ${u}=${a.units[u]}`);
    if (!(a.wounded >= 0)) errs.push(`A${a.id} wounded ${a.wounded}`);
    if (!state.factions[a.faction]?.alive) errs.push(`A${a.id} of dead realm`);
    for (const k of ['training', 'morale', 'equipment', 'fatigue', 'loyalty', 'experience'] as const) if (!(a[k] >= 0 && a[k] <= 1)) errs.push(`A${a.id} ${k}=${a[k]}`);
  }
  state.characters.forEach((c, i) => {
    if (c.id !== i) errs.push(`C${i} id mismatch`);
  });
  for (const f of state.factions) {
    if (!f.alive) continue;
    const r = state.characters[f.ruler];
    if (!r) errs.push(`F${f.id} has no ruler`);
  }
  // demographic accounting: every person is born, dies, or is still here
  if (popBefore !== undefined) {
    const d = state.demo;
    const after = totalHumans(state);
    const expected = popBefore + d.births + d.immigrated - d.deaths - d.killed - d.starved - d.executed - d.emigrated;
    const diff = after - expected;
    // rounding of fractional class shares is tolerated up to a few hundred souls
    if (Math.abs(diff) > Math.max(800, popBefore * 0.0005)) errs.push(`demography mismatch ${Math.round(diff)} (before ${popBefore}, after ${after})`);
  }
  if (errs.length) {
    state.invariantErrors.push(...errs.slice(0, 20).map((e) => `T${state.turn}: ${e}`));
    if (state.invariantErrors.length > 100) state.invariantErrors.splice(0, state.invariantErrors.length - 100);
  }
  return errs;
}
