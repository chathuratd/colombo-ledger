import type { Account, CurrencyCode } from '../types';
import { formatMinor } from './money';

/** The balance an entry can draw on, leaving one entry out of it. Undefined for an unknown account. */
export type BalanceFor = (accountId: string, dateIso: string, exceptId?: string) => number | undefined;

/** Cards are meant to go below zero, and their limit isn't known, so they are left out. */
export const hasOwnMoney = (account: Pick<Account, 'type'>) => account.type !== 'card';

/** What to say when more goes out than an account has, or an empty string. It never stops anyone. */
export function lowBalanceText(
  account: Pick<Account, 'name' | 'type'> | undefined,
  availableMinor: number | undefined,
  amountMinor: number,
  currency: CurrencyCode,
): string {
  if (!account || !hasOwnMoney(account) || availableMinor === undefined || amountMinor <= availableMinor) {
    return '';
  }
  const below = formatMinor(amountMinor - availableMinor, currency);
  if (availableMinor > 0) {
    return `${account.name} only has ${formatMinor(availableMinor, currency)}. This would put it ${below} below zero.`;
  }
  return availableMinor === 0
    ? `${account.name} is empty. This would put it ${below} below zero.`
    : `${account.name} is already below zero. This would make it ${below} below.`;
}
