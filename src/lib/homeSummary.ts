import type { Account, CurrencyCode } from '../types.ts';
import { ACCOUNT_GROUP_LABELS, countAccounts, splitAccounts } from './accountGroups.ts';
import type { InstitutionOverview } from './institutions.ts';
import type { Portfolio } from './investments.ts';
import type { NetWorthSummary } from './ledger.ts';
import { formatMinor } from './money.ts';
import type { OwedSummary } from './owed.ts';

export type SummaryKind = 'accounts' | 'cards' | 'loans' | 'investments' | 'owed' | 'banks';

export interface SummaryRow {
  kind: SummaryKind;
  label: string;
  note: string;
  /** Left out where a figure would only repeat the rows above. */
  minor?: number;
}

const BANKS_NAMED = 2;

function nameBanks({ groups }: InstitutionOverview): string {
  const names = groups.map((group) => group.institution.name);
  const more = names.length - BANKS_NAMED;
  return more > 0 ? `${names.slice(0, BANKS_NAMED).join(', ')} and ${more} more` : names.join(' and ');
}

/**
 * Everything someone has and owes, one line for each kind. The first four add up to the total worth;
 * money owed between people isn't part of it.
 */
export function summarizeHome(
  data: {
    accounts: Account[];
    balances: Record<string, number>;
    netWorth: NetWorthSummary;
    portfolio: Portfolio;
    owed: OwedSummary;
    banks: InstitutionOverview;
  },
  currency: CurrencyCode,
): SummaryRow[] {
  const { accounts, balances, netWorth, portfolio, owed, banks } = data;
  const plain = (minor: number) => formatMinor(minor, currency, { hideCurrency: true });
  // An archived one still counts for as long as there is something in it.
  const shown = splitAccounts(accounts.filter((a) => !a.archived || balances[a.id]));
  const rows: SummaryRow[] = [];

  if (shown.accounts.length > 0) {
    rows.push({
      kind: 'accounts',
      label: ACCOUNT_GROUP_LABELS.accounts,
      note: countAccounts(shown.accounts).join(),
      minor: netWorth.totalMinor - netWorth.cardsMinor,
    });
  }
  if (shown.cards.length > 0) {
    const later = netWorth.installmentsMinor;
    rows.push({
      kind: 'cards',
      label: ACCOUNT_GROUP_LABELS.cards,
      note: [...countAccounts(shown.cards), later < 0 && `${plain(-later)} in later installments`]
        .filter(Boolean)
        .join(' · '),
      minor: netWorth.cardsMinor + later,
    });
  }
  if (shown.loans.length > 0) {
    rows.push({
      kind: 'loans',
      label: ACCOUNT_GROUP_LABELS.loans,
      note: countAccounts(shown.loans).join(),
      minor: netWorth.loansMinor,
    });
  }
  const held = portfolio.open.length;
  rows.push({
    kind: 'investments',
    label: 'Investments',
    note: held > 0 ? `${held} held` : 'Add what you hold',
    ...(held > 0 && { minor: portfolio.valueMinor }),
  });
  if (owed.open.length > 0) {
    const owing = owed.open.filter((row) => row.balanceMinor > 0).length;
    const youOwe = owed.open.length - owing;
    rows.push({
      kind: 'owed',
      label: 'Money owed',
      note: [
        owing > 0 && `${owing} ${owing === 1 ? 'owes' : 'owe'} you`,
        youOwe > 0 && `you owe ${youOwe}`,
      ]
        .filter(Boolean)
        .join(', ')
        .replace(/^y/, 'Y'),
      minor: owed.owedToYouMinor - owed.youOweMinor,
    });
  }
  // With only cash there is nothing that could be at a bank.
  if (banks.groups.length + banks.unlinkedAccounts.length + banks.unlinkedHoldings.length > 0) {
    rows.push({
      kind: 'banks',
      label: 'Banks',
      note: nameBanks(banks) || 'See what you have at each one',
    });
  }
  return rows;
}
