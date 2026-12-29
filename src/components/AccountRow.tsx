import { ACCOUNT_TYPE_LABELS, type Account, type CurrencyCode } from '../types';
import { formatMinor } from '../lib/money';
import { AccountBadge } from './AccountIcon';
import { RowActions, type RowAction } from './RowActions';

/** One account in a list, with what is in it and where it is kept. */
export function AccountRow({
  account,
  balanceMinor,
  laterMinor,
  entryCount,
  bankName,
  currency,
  actions,
  onOpen,
}: {
  account: Account;
  balanceMinor: number;
  /** With the entries dated after today counted too. */
  laterMinor: number;
  entryCount: number;
  bankName?: string;
  currency: CurrencyCode;
  actions: RowAction[];
  onOpen: () => void;
}) {
  const plain = (minor: number) => (
    <span className="tabular-nums">{formatMinor(minor, currency, { hideCurrency: true })}</span>
  );
  return (
    <li className="flex items-center pr-1">
      <button
        type="button"
        onClick={onOpen}
        className="flex-1 min-w-0 pl-4 pr-2 py-3.5 flex items-start gap-3 text-left hover:bg-subtle/60 active:bg-subtle transition-colors"
      >
        <AccountBadge account={account} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-col sm:flex-row sm:items-baseline justify-between sm:gap-3">
            <span className="text-[15px] font-semibold text-ink leading-snug">{account.name}</span>
            <span
              className={`tabular-amount text-[15px] font-semibold ${
                balanceMinor < 0 ? 'text-expense' : 'text-ink'
              }`}
            >
              {formatMinor(balanceMinor, currency, { hideCurrency: true })}
            </span>
          </span>
          <span className="block text-[13px] text-ink-muted leading-snug mt-0.5">
            {[
              ACCOUNT_TYPE_LABELS[account.type],
              // Often the account is named after its bank, and saying it twice doesn't help.
              bankName && bankName !== account.name && bankName,
              `${entryCount} ${entryCount === 1 ? 'entry' : 'entries'}`,
              account.note,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <span className="block text-[13px] text-ink-muted leading-snug">
            Opened with {plain(account.openingBalanceMinor)}
          </span>
          {laterMinor !== balanceMinor && (
            <span className="block text-[13px] text-ink-muted leading-snug">
              {plain(laterMinor)} after entries dated later
            </span>
          )}
        </span>
      </button>
      <RowActions subject={account.name} actions={actions} />
    </li>
  );
}
