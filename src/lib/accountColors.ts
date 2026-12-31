import type { Account, AccountColor, AccountType } from '../types.ts';

/**
 * Shades live in index.css as --account-*, one set per theme. The order keeps neighbours easy to
 * tell apart, also for colour-blind readers, and new accounts take the first unused one.
 */
export const ACCOUNT_COLORS: Array<{ value: AccountColor; label: string }> = [
  { value: 'blue', label: 'Blue' },
  { value: 'ochre', label: 'Ochre' },
  { value: 'violet', label: 'Violet' },
  { value: 'clay', label: 'Clay' },
  { value: 'teal', label: 'Teal' },
  { value: 'rose', label: 'Rose' },
  { value: 'olive', label: 'Olive' },
  { value: 'plum', label: 'Plum' },
];

/** For accounts saved before colours existed. */
const COLOR_BY_TYPE: Record<AccountType, AccountColor> = {
  cash: 'ochre',
  bank: 'blue',
  wallet: 'violet',
  card: 'clay',
  loan: 'plum',
};

export function accountColorOf(account: { type: AccountType; color?: unknown }): AccountColor {
  const known = ACCOUNT_COLORS.find((c) => c.value === account.color);
  return known?.value ?? COLOR_BY_TYPE[account.type];
}

export function nextAccountColor(accounts: Account[]): AccountColor {
  const used = new Set(accounts.map((a) => a.color));
  const free = ACCOUNT_COLORS.find((c) => !used.has(c.value));
  return (free ?? ACCOUNT_COLORS[accounts.length % ACCOUNT_COLORS.length]).value;
}

export function accountColorVar(color: AccountColor): string {
  return `var(--account-${color})`;
}
