import type { Account, Institution, InstitutionKind, Investment } from '../types';
import type { Holding } from './investments';

export interface BankGroup {
  institution: Institution;
  accounts: Account[];
  fds: Holding[];
  accountsBalanceMinor: number;
  fdValueMinor: number;
  totalMinor: number;
}

export interface InvestmentInstitutionGroup {
  institution: Institution;
  holdings: Holding[];
  valueMinor: number;
  costMinor: number;
  gainMinor: number;
}

export function sortInstitutions(institutions: Institution[]): Institution[] {
  return [...institutions].sort(
    (a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name),
  );
}

export function institutionsOfKind(
  institutions: Institution[],
  kind: InstitutionKind,
): Institution[] {
  return institutions
    .filter((i) => i.kind === kind)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function findInstitutionByName(
  institutions: Institution[],
  name: string,
  kind: InstitutionKind,
): Institution | undefined {
  const wanted = name.trim().toLowerCase();
  return institutions.find((i) => i.kind === kind && i.name.toLowerCase() === wanted);
}

export function countInstitutionUse(
  institutionId: string,
  accounts: Account[],
  investments: Investment[],
): { accounts: number; investments: number; total: number } {
  const accCount = accounts.filter((a) => a.institutionId === institutionId).length;
  const invCount = investments.filter((i) => i.institutionId === institutionId).length;
  return { accounts: accCount, investments: invCount, total: accCount + invCount };
}

/**
 * Groups bank/card accounts and fixed deposits under their parent bank institution.
 */
export function groupByBankInstitution(
  accounts: Account[],
  fdHoldings: Holding[],
  balances: Record<string, number>,
  institutions: Institution[],
): { groups: BankGroup[]; ungroupedAccounts: Account[]; ungroupedFds: Holding[] } {
  const banks = institutionsOfKind(institutions, 'bank');
  const bankIds = new Set(banks.map((b) => b.id));

  const groups: BankGroup[] = banks
    .map((institution) => {
      const bankAccounts = accounts.filter((a) => a.institutionId === institution.id);
      const bankFds = fdHoldings.filter(
        (h) => h.investment.kind === 'fixed_deposit' && h.investment.institutionId === institution.id,
      );
      const accountsBalanceMinor = bankAccounts.reduce((sum, a) => sum + (balances[a.id] ?? 0), 0);
      const fdValueMinor = bankFds.reduce((sum, h) => sum + h.valueMinor, 0);
      return {
        institution,
        accounts: bankAccounts,
        fds: bankFds,
        accountsBalanceMinor,
        fdValueMinor,
        totalMinor: accountsBalanceMinor + fdValueMinor,
      };
    })
    .filter((g) => g.accounts.length > 0 || g.fds.length > 0)
    .sort((a, b) => b.totalMinor - a.totalMinor || a.institution.name.localeCompare(b.institution.name));

  const ungroupedAccounts = accounts.filter(
    (a) => !a.institutionId || !bankIds.has(a.institutionId),
  );
  const ungroupedFds = fdHoldings.filter(
    (h) =>
      h.investment.kind === 'fixed_deposit' &&
      (!h.investment.institutionId || !bankIds.has(h.investment.institutionId)),
  );

  return { groups, ungroupedAccounts, ungroupedFds };
}

/**
 * Groups non-FD investments (unit trusts, shares, other) under their investment institution.
 */
export function groupByInvestmentInstitution(
  holdings: Holding[],
  institutions: Institution[],
): { groups: InvestmentInstitutionGroup[]; ungrouped: Holding[] } {
  const invInstitutions = institutionsOfKind(institutions, 'investment');
  const instIds = new Set(invInstitutions.map((i) => i.id));

  const groups: InvestmentInstitutionGroup[] = invInstitutions
    .map((institution) => {
      const items = holdings.filter(
        (h) => h.investment.kind !== 'fixed_deposit' && h.investment.institutionId === institution.id,
      );
      return {
        institution,
        holdings: items,
        valueMinor: items.reduce((sum, h) => sum + h.valueMinor, 0),
        costMinor: items.reduce((sum, h) => sum + h.costMinor, 0),
        gainMinor: items.reduce((sum, h) => sum + h.gainMinor, 0),
      };
    })
    .filter((g) => g.holdings.length > 0)
    .sort((a, b) => b.valueMinor - a.valueMinor || a.institution.name.localeCompare(b.institution.name));

  const ungrouped = holdings.filter(
    (h) =>
      h.investment.kind !== 'fixed_deposit' &&
      (!h.investment.institutionId || !instIds.has(h.investment.institutionId)),
  );

  return { groups, ungrouped };
}
