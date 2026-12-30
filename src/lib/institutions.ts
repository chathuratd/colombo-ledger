import type { Account, Institution, Investment } from '../types.ts';
import type { Holding } from './investments.ts';

const nameKey = (name: string) => name.trim().toLowerCase();

export function sortInstitutions(institutions: Institution[]): Institution[] {
  return [...institutions].sort((a, b) => a.name.localeCompare(b.name));
}

export function findInstitutionByName(institutions: Institution[], name: string): Institution | undefined {
  const wanted = nameKey(name);
  return institutions.find((i) => nameKey(i.name) === wanted);
}

/** The one meant by a name as people say it: "Sampath" is "Sampath Bank", unless two would fit. */
export function matchInstitution(institutions: Institution[], spoken: string): Institution | undefined {
  const wanted = nameKey(spoken);
  if (!wanted) return undefined;
  const exact = findInstitutionByName(institutions, spoken);
  if (exact) return exact;
  const close = institutions.filter(({ name }) => {
    const known = nameKey(name);
    return known.startsWith(`${wanted} `) || wanted.startsWith(`${known} `);
  });
  return close.length === 1 ? close[0] : undefined;
}

/**
 * Backups from before there was one shared list can have the same bank or company twice. Keeps the
 * first of each name, and says which one an old id now stands for.
 */
export function joinSameNames(institutions: Institution[]): {
  institutions: Institution[];
  keptId: (id: string | undefined) => string | undefined;
} {
  const kept = new Map<string, Institution>();
  const ids = new Map<string, string>();
  for (const institution of institutions) {
    const key = nameKey(institution.name);
    if (!kept.has(key)) kept.set(key, institution);
    ids.set(institution.id, kept.get(key)!.id);
  }
  return {
    institutions: [...kept.values()],
    keptId: (id) => (id === undefined ? undefined : ids.get(id)),
  };
}

/** "HNB" stays as it is, "Sampath Bank" is SB, and "Commercial" is C. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/);
  if (words.length === 1 && /^\p{Lu}{2,3}$/u.test(words[0])) return words[0];
  return words
    .slice(0, 2)
    .map((word) => [...word][0] ?? '')
    .join('')
    .toUpperCase();
}

export interface InstitutionGroup {
  institution: Institution;
  /** In use now. Archived accounts are left out, as they are everywhere else. */
  accounts: Account[];
  holdings: Holding[];
  /** Without loans, which have their own total. */
  accountsMinor: number;
  loansMinor: number;
  investmentsMinor: number;
  totalMinor: number;
}

export interface InstitutionOverview {
  /** Largest total first. */
  groups: InstitutionGroup[];
  /** With no bank or company chosen. Cash is left out, because it can't have one. */
  unlinkedAccounts: Account[];
  unlinkedHoldings: Holding[];
}

export function groupByInstitution(
  institutions: Institution[],
  accounts: Account[],
  holdings: Holding[],
  balances: Record<string, number>,
): InstitutionOverview {
  const active = accounts.filter((a) => !a.archived);
  const known = new Set(institutions.map((i) => i.id));
  const isLinked = (item: { institutionId?: string }) =>
    item.institutionId !== undefined && known.has(item.institutionId);

  const groups = institutions.map((institution): InstitutionGroup => {
    const own = active.filter((a) => a.institutionId === institution.id);
    const held = holdings.filter((h) => h.investment.institutionId === institution.id);
    const totalOf = (list: Account[]) => list.reduce((sum, a) => sum + (balances[a.id] ?? 0), 0);
    const accountsMinor = totalOf(own.filter((a) => a.type !== 'loan'));
    const loansMinor = totalOf(own.filter((a) => a.type === 'loan'));
    const investmentsMinor = held.reduce((sum, h) => sum + h.valueMinor, 0);
    return {
      institution,
      accounts: own,
      holdings: held,
      accountsMinor,
      loansMinor,
      investmentsMinor,
      totalMinor: accountsMinor + loansMinor + investmentsMinor,
    };
  });

  return {
    groups: groups.sort(
      (a, b) => b.totalMinor - a.totalMinor || a.institution.name.localeCompare(b.institution.name),
    ),
    unlinkedAccounts: active.filter((a) => a.type !== 'cash' && !isLinked(a)),
    unlinkedHoldings: holdings.filter((h) => !isLinked(h.investment)),
  };
}

const counted = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** "2 accounts · 1 loan · 1 deposit · 1 investment", or empty. */
export function describeContents(
  accounts: Array<Pick<Account, 'type'>>,
  investments: Investment[],
): string {
  const loans = accounts.filter((a) => a.type === 'loan').length;
  const accountCount = accounts.length - loans;
  const deposits = investments.filter((i) => i.kind === 'fixed_deposit').length;
  const others = investments.length - deposits;
  return [
    accountCount > 0 && counted(accountCount, 'account', 'accounts'),
    loans > 0 && counted(loans, 'loan', 'loans'),
    deposits > 0 && counted(deposits, 'deposit', 'deposits'),
    others > 0 && counted(others, 'investment', 'investments'),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Everything still pointing at it, archived accounts and sold investments too. */
export function linkedTo(institutionId: string, accounts: Account[], investments: Investment[]) {
  return {
    accounts: accounts.filter((a) => a.institutionId === institutionId),
    investments: investments.filter((i) => i.institutionId === institutionId),
  };
}
