// Every change to a treasury goes through these helpers so that each dinar is
// attributed to a legitimate source or sink. invariants.ts verifies the books.

import type { Faction } from './types';

export const INCOME_SOURCES = new Set([
  'landTax', 'tradeTax', 'pollTax', 'noblesTax', 'craftTax', // taxation
  'loan', 'seigniorage', 'tribute', 'loot', 'transfer', 'gift', 'ransom', 'reparations', 'aid', 'confiscation',
  'subsidy', 'refund', 'grainSale', 'project', 'loanReturn', 'windfall',
  'institution', 'sale', // fees and charges collected by royal creations; sale of an institution
  'recovered', // 3.0: stolen funds recovered when a mystery is solved
]);

export const EXPENSE_SINKS = new Set([
  'armyPay', 'fleetPay', 'officialPay', 'court', 'maintenance', 'welfare', 'education', 'intel', 'interest', 'principal',
  'tribute', 'construction', 'recruitment', 'ships', 'drill', 'foodImport', 'grainPurchase', 'gift', 'transfer', 'aid',
  'reward', 'celebration', 'patronage', 'reparations', 'ransom', 'arrears', 'project', 'restoration', 'bribe', 'loanOut',
  'investigation', 'decision', 'envoy', 'relief',
  'institutionBuild', 'institutionRun', // royal creations: construction/enactment, and operation
  'activity', // 3.0: shared adventures of the two crowns (visits, journeys, festivals, missions)
]);

export function credit(f: Faction, cat: string, amount: number) {
  if (!(amount > 0) || !Number.isFinite(amount)) return;
  if (!INCOME_SOURCES.has(cat)) throw new Error(`invalid income source ${cat}`);
  f.treasury += amount;
  f.ledger.income[cat] = (f.ledger.income[cat] ?? 0) + amount;
  f.ledgerYear.income[cat] = (f.ledgerYear.income[cat] ?? 0) + amount;
}

/** Spend up to `amount`; returns what was actually paid. Treasury never goes negative. */
export function pay(f: Faction, cat: string, amount: number): number {
  if (!(amount > 0) || !Number.isFinite(amount)) return 0;
  if (!EXPENSE_SINKS.has(cat)) throw new Error(`invalid expense sink ${cat}`);
  const paid = Math.min(amount, Math.max(0, f.treasury));
  if (paid <= 0) return 0;
  f.treasury -= paid;
  f.ledger.expense[cat] = (f.ledger.expense[cat] ?? 0) + paid;
  f.ledgerYear.expense[cat] = (f.ledgerYear.expense[cat] ?? 0) + paid;
  return paid;
}

/** Spend exactly `amount` or nothing. */
export function spend(f: Faction, cat: string, amount: number): boolean {
  if (amount <= 0) return true;
  if (f.treasury + 1e-6 < amount) return false;
  pay(f, cat, amount);
  return true;
}

/** Move money between two treasuries (conserved). */
export function transferGold(from: Faction, to: Faction, amount: number, outCat = 'transfer', inCat = 'transfer'): number {
  const paid = pay(from, outCat, amount);
  if (paid > 0) credit(to, inCat, paid);
  return paid;
}

export function resetLedger(f: Faction) {
  if (Object.keys(f.ledger.income).length || Object.keys(f.ledger.expense).length) f.ledgerPrev = f.ledger;
  f.ledger = { income: {}, expense: {}, start: f.treasury, end: f.treasury };
}

export function resetYearLedger(f: Faction) {
  f.ledgerYear = { income: {}, expense: {}, start: f.treasury, end: f.treasury };
}

export function ledgerBalanceError(f: Faction): number {
  let inc = 0;
  let exp = 0;
  for (const v of Object.values(f.ledger.income)) inc += v;
  for (const v of Object.values(f.ledger.expense)) exp += v;
  return f.ledger.start + inc - exp - f.treasury;
}
