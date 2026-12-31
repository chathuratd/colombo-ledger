import { Banknote, CreditCard, KeyRound, Landmark, Smartphone } from 'lucide-react';
import { accountColorOf, accountColorVar } from '../lib/accountColors';
import type { Account, AccountType } from '../types';

export function AccountIcon({
  type,
  className = 'w-4 h-4',
}: {
  type: AccountType;
  className?: string;
}) {
  switch (type) {
    case 'cash':
      return <Banknote className={className} aria-hidden="true" />;
    case 'bank':
      return <Landmark className={className} aria-hidden="true" />;
    case 'card':
      return <CreditCard className={className} aria-hidden="true" />;
    case 'wallet':
      return <Smartphone className={className} aria-hidden="true" />;
    case 'loan':
      return <KeyRound className={className} aria-hidden="true" />;
  }
}

/** The account's icon on a soft tile of its own colour. */
export function AccountBadge({ account, className = 'size-10' }: { account: Account; className?: string }) {
  const color = accountColorVar(accountColorOf(account));
  return (
    <span
      style={{ color, backgroundColor: `color-mix(in srgb, ${color} 14%, transparent)` }}
      className={`${className} rounded-xl flex items-center justify-center shrink-0`}
    >
      <AccountIcon type={account.type} className="w-[18px] h-[18px]" />
    </span>
  );
}

/**
 * A thin strip on a row's left edge in the account's colour. Transfers show both accounts, the
 * paying one on top. The names are always in the row's text, so the colour is only a shortcut.
 */
export function AccountStrip({ accounts }: { accounts: Array<Account | undefined> }) {
  return (
    <span aria-hidden="true" className="absolute left-0 inset-y-2.5 w-1 flex flex-col gap-0.5">
      {accounts.map((account, index) => (
        <span
          key={index}
          style={{
            backgroundColor: account ? accountColorVar(accountColorOf(account)) : 'var(--border-strong)',
          }}
          className="flex-1 rounded-r-full"
        />
      ))}
    </span>
  );
}
