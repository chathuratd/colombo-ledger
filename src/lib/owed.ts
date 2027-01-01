import type { Person, Transaction } from '../types';
import { accountDirection } from './ledger';

export interface PersonBalance {
  person: Person;
  /** Above zero: they owe you. Below zero: you owe them. */
  balanceMinor: number;
  entryCount: number;
  /** Date of the latest entry that has happened, or empty. */
  lastDate: string;
}

export interface OwedSummary {
  /** People with something open, largest first. */
  open: PersonBalance[];
  /** People who are even with you, by name. */
  settled: PersonBalance[];
  owedToYouMinor: number;
  youOweMinor: number;
}

export function findPersonByName(people: Person[], name: string): Person | undefined {
  const wanted = name.trim().toLowerCase();
  return people.find((p) => p.name.toLowerCase() === wanted);
}

/**
 * Money you give adds to what they owe you, and money you get takes away from it. Lending and
 * paying back are the same two movements, so one balance per person says it all.
 * Entries dated after `todayIso` haven't happened yet.
 */
export function computeOwedSummary(
  people: Person[],
  transactions: Transaction[],
  todayIso: string,
): OwedSummary {
  const byId = new Map<string, PersonBalance>();
  for (const person of people) {
    byId.set(person.id, { person, balanceMinor: person.openingBalanceMinor, entryCount: 0, lastDate: '' });
  }
  for (const tx of transactions) {
    const row = tx.personId ? byId.get(tx.personId) : undefined;
    if (!row) continue;
    row.entryCount += 1;
    if (tx.date > todayIso) continue;
    row.balanceMinor -= accountDirection(tx.type) * tx.amountMinor;
    if (tx.date > row.lastDate) row.lastDate = tx.date;
  }

  const rows = [...byId.values()];
  const byName = (a: PersonBalance, b: PersonBalance) => a.person.name.localeCompare(b.person.name);
  const open = rows.filter((r) => r.balanceMinor !== 0);
  return {
    open: open.sort((a, b) => Math.abs(b.balanceMinor) - Math.abs(a.balanceMinor) || byName(a, b)),
    settled: rows.filter((r) => r.balanceMinor === 0).sort(byName),
    owedToYouMinor: open.reduce((sum, r) => sum + Math.max(0, r.balanceMinor), 0),
    youOweMinor: open.reduce((sum, r) => sum + Math.max(0, -r.balanceMinor), 0),
  };
}
