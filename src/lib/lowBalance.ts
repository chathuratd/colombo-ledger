import type { Account, CurrencyCode } from '../types';
import { formatMinor } from './money';

/** The balance an entry can draw on, leaving one entry out of it. Undefined for an unknown account. */
export type BalanceFor = (accountId: string, dateIso: string, exceptId?: string) => number | undefined;

/** Cards and loans are meant to go below zero. */
export const hasOwnMoney = (account: Pick<Account, 'type'>) =>
  account.type !== 'card' && account.type !== 'loan';

/** What can be spent from an account with this balance. Undefined when nothing says where it ends. */
export function spendableMinor(
  account: Pick<Account, 'type' | 'creditLimitMinor'>,
  balanceMinor: number,
): number | undefined {
  if (hasOwnMoney(account)) return balanceMinor;
  return account.type === 'card' && account.creditLimitMinor
    ? account.creditLimitMinor + balanceMinor
    : undefined;
}

/** What to say when more goes out than an account has, or an empty string. It never stops anyone. */
export function lowBalanceText(
  account: Pick<Account, 'name' | 'type' | 'creditLimitMinor'> | undefined,
  balanceMinor: number | undefined,
  amountMinor: number,
  currency: CurrencyCode,
): string {
  if (!account || balanceMinor === undefined) return '';
  const availableMinor = spendableMinor(account, balanceMinor);
  if (availableMinor === undefined || amountMinor <= availableMinor) return '';
  const below = formatMinor(amountMinor - availableMinor, currency);
  if (account.type === 'card') {
    if (availableMinor > 0) {
      return `${account.name} only has ${formatMinor(availableMinor, currency)} left of its limit. This would go ${below} over.`;
    }
    return availableMinor === 0
      ? `${account.name} is at its limit. This would go ${below} over.`
      : `${account.name} is already over its limit. This would make it ${below} over.`;
  }
  if (availableMinor > 0) {
    return `${account.name} only has ${formatMinor(availableMinor, currency)}. This would put it ${below} below zero.`;
  }
  return availableMinor === 0
    ? `${account.name} is empty. This would put it ${below} below zero.`
    : `${account.name} is already below zero. This would make it ${below} below.`;
}
