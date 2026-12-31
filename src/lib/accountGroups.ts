import type { Account, AccountType } from '../types.ts';
import type { NetWorthSummary } from './ledger.ts';

/**
 * Cards and loans are stored like accounts, because entries are made on them. Nobody thinks of money
 * they owe as an account though, so every list and count keeps the three apart.
 */
export type AccountGroupKind = 'accounts' | 'cards' | 'loans';

export const ACCOUNT_GROUP_LABELS: Record<AccountGroupKind, string> = {
  accounts: 'Accounts',
  cards: 'Credit cards',
  loans: 'Loans and leases',
};

const KINDS = Object.keys(ACCOUNT_GROUP_LABELS) as AccountGroupKind[];

const kindOf = ({ type }: { type: AccountType }): AccountGroupKind =>
  type === 'card' ? 'cards' : type === 'loan' ? 'loans' : 'accounts';

/** The three lists, each in the order it came. */
export function splitAccounts<T extends { type: AccountType }>(
  accounts: T[],
): Record<AccountGroupKind, T[]> {
  const split: Record<AccountGroupKind, T[]> = { accounts: [], cards: [], loans: [] };
  for (const account of accounts) split[kindOf(account)].push(account);
  return split;
}

/** Only the lists with something in them, accounts first. */
export function groupAccounts<T extends { type: AccountType }>(accounts: T[]) {
  const split = splitAccounts(accounts);
  return KINDS.filter((kind) => split[kind].length > 0).map((kind) => ({
    kind,
    label: ACCOUNT_GROUP_LABELS[kind],
    accounts: split[kind],
  }));
}

/** What to call one in a sentence. */
export const accountNoun = (account: Pick<Account, 'type'>): string =>
  account.type === 'card' || account.type === 'loan' ? account.type : 'account';

/** ["2 accounts", "1 card"], leaving out what there is none of. */
export function countAccounts(accounts: Array<{ type: AccountType }>): string[] {
  return groupAccounts(accounts).map(({ kind, accounts: { length } }) => {
    const noun = kind.slice(0, -1);
    return `${length} ${length === 1 ? noun : kind}`;
  });
}

/** Names the field that asks what was paid with, or where the money went. */
export const accountFieldLabel = (accounts: Array<{ type: AccountType }>): string =>
  accounts.some((a) => a.type === 'card') ? 'Account or card' : 'Account';

/** The net balance as two figures that add up to it. */
export function netBalanceParts(net: NetWorthSummary, hasCards: boolean) {
  return hasCards
    ? [
        { label: 'Accounts', minor: net.totalMinor - net.cardsMinor },
        { label: 'Cards', minor: net.cardsMinor },
      ]
    : [
        { label: 'Assets', minor: net.assetsMinor },
        { label: 'Overdrawn', minor: net.liabilitiesMinor },
      ];
}
