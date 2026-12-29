import type { CurrencyCode, OwedType } from '../types';
import { formatMinor } from './money';

/** "You gave Nimal" or "Nimal gave you". */
export function describeOwedEntry(type: OwedType, personName: string): string {
  return type === 'gave' ? `You gave ${personName}` : `${personName} gave you`;
}

/** "Nimal owes you LKR 3,000.00", "You owe Nimal LKR 500.00" or "You and Nimal are even". */
export function describeOwedBalance(
  personName: string,
  balanceMinor: number,
  currency: CurrencyCode,
): string {
  if (balanceMinor === 0) return `You and ${personName} are even`;
  const amount = formatMinor(Math.abs(balanceMinor), currency);
  return balanceMinor > 0 ? `${personName} owes you ${amount}` : `You owe ${personName} ${amount}`;
}
