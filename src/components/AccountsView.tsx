import { Archive, ArchiveRestore, Pencil, Plus, Scale } from 'lucide-react';
import { ACCOUNT_TYPE_LABELS, type Account, type CurrencyCode, type Transaction } from '../types';
import { computeNetWorth, countTransactionsForAccount } from '../lib/ledger';
import { formatMinor } from '../lib/money';
import { AccountBadge } from './AccountIcon';
import { EmptyState } from './FeedbackStates';
import { RowActions, type RowAction } from './RowActions';
import { btnPrimary, btnSoft, card, PageHeading, pageClass, SectionBar } from './ui';

export function AccountsView({
  accounts,
  transactions,
  balances,
  laterBalances,
  currency,
  onAddAccount,
  onEditAccount,
  onCorrectBalance,
  onArchiveAccount,
  onUnarchiveAccount,
  onViewLedger,
}: {
  accounts: Account[];
  transactions: Transaction[];
  balances: Record<string, number>;
  /** With the entries dated after today counted too. */
  laterBalances: Record<string, number>;
  currency: CurrencyCode;
  onAddAccount: () => void;
  onEditAccount: (account: Account) => void;
  onCorrectBalance: (account: Account) => void;
  onArchiveAccount: (account: Account) => void;
  onUnarchiveAccount: (account: Account) => void;
  onViewLedger: (accountId: string) => void;
}) {
  const netWorth = computeNetWorth(accounts, balances);
  const active = accounts.filter((a) => !a.archived);
  const archived = accounts.filter((a) => a.archived);

  const renderRow = (account: Account, actions: RowAction[]) => {
    const balance = balances[account.id] ?? 0;
    const laterMinor = laterBalances[account.id] ?? balance;
    const entryCount = countTransactionsForAccount(transactions, account.id);
    return (
      <li key={account.id} className="flex items-center pr-1">
        <button
          type="button"
          onClick={() => onViewLedger(account.id)}
          className="flex-1 min-w-0 pl-4 pr-2 py-3.5 flex items-start gap-3 text-left hover:bg-subtle/60 active:bg-subtle transition-colors"
        >
          <AccountBadge account={account} />
          <span className="min-w-0 flex-1">
            <span className="flex flex-col sm:flex-row sm:items-baseline justify-between sm:gap-3">
              <span className="text-[15px] font-semibold text-ink leading-snug">
                {account.name}
              </span>
              <span
                className={`tabular-amount text-[15px] font-semibold ${
                  balance < 0 ? 'text-expense' : 'text-ink'
                }`}
              >
                {formatMinor(balance, currency, { hideCurrency: true })}
              </span>
            </span>
            <span className="block text-[13px] text-ink-muted leading-snug mt-0.5">
              {[
                ACCOUNT_TYPE_LABELS[account.type],
                `${entryCount} ${entryCount === 1 ? 'entry' : 'entries'}`,
                account.note,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <span className="block text-[13px] text-ink-muted leading-snug">
              Opened with{' '}
              <span className="tabular-nums">
                {formatMinor(account.openingBalanceMinor, currency, { hideCurrency: true })}
              </span>
            </span>
            {laterMinor !== balance && (
              <span className="block text-[13px] text-ink-muted leading-snug">
                <span className="tabular-nums">
                  {formatMinor(laterMinor, currency, { hideCurrency: true })}
                </span>{' '}
                after entries dated later
              </span>
            )}
          </span>
        </button>
        <RowActions subject={account.name} actions={actions} />
      </li>
    );
  };

  return (
    <div className={`${pageClass} max-w-[860px]`}>
      <PageHeading
        title="Accounts"
        description="Cash, bank accounts, cards, and wallets kept in sync with your ledger."
      />

      {active.length === 0 ? (
        <EmptyState
          title="No accounts added"
          description="Create at least one cash, bank, card, or wallet account to start recording entries."
          action={
            <button type="button" onClick={onAddAccount} className={btnPrimary}>
              Add first account
            </button>
          }
        />
      ) : (
        <>
          <section aria-label="Balance summary" className={`${card} p-4 sm:p-5`}>
            <p className="text-[13px] text-ink-muted">Net balance</p>
            <p className="font-display text-[clamp(1.75rem,8vw,2.25rem)] leading-tight font-medium text-ink tabular-nums break-words">
              {formatMinor(netWorth.totalMinor, currency)}
            </p>
            <dl className="mt-3 pt-3 border-t border-rule grid grid-cols-2 gap-4">
              <div className="min-w-0">
                <dt className="text-[13px] text-ink-muted">Assets</dt>
                <dd className="tabular-amount text-[15px] font-semibold text-ink break-words">
                  {formatMinor(netWorth.assetsMinor, currency, { hideCurrency: true })}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[13px] text-ink-muted">Cards and overdrawn</dt>
                <dd className="tabular-amount text-[15px] font-semibold text-ink break-words">
                  {formatMinor(netWorth.liabilitiesMinor, currency, { hideCurrency: true })}
                </dd>
              </div>
            </dl>
          </section>

          <section aria-labelledby="account-list-heading">
            <SectionBar
              id="account-list-heading"
              title={`${active.length} ${active.length === 1 ? 'account' : 'accounts'}`}
              action={
                <button type="button" onClick={onAddAccount} className={btnSoft}>
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Add account
                </button>
              }
            />
            <ul className={`${card} divide-y divide-rule overflow-hidden`}>
              {active.map((account) =>
                renderRow(account, [
                  { label: 'Correct balance', icon: Scale, onSelect: () => onCorrectBalance(account) },
                  { label: 'Edit', icon: Pencil, onSelect: () => onEditAccount(account) },
                  { label: 'Archive', icon: Archive, onSelect: () => onArchiveAccount(account) },
                ]),
              )}
            </ul>
            <p className="px-1 pt-2.5 text-[13px] text-ink-muted">
              Choose an account to see its entries.
            </p>
          </section>
        </>
      )}

      {archived.length > 0 && (
        <section aria-labelledby="archived-heading">
          <h2 id="archived-heading" className="font-display text-xl font-medium text-ink pl-1">
            Archived
          </h2>
          <p className="pl-1 mb-2.5 text-[13px] text-ink-muted">
            Kept for their history, and left out of lists and forms.
          </p>
          <ul className={`${card} divide-y divide-rule overflow-hidden`}>
            {archived.map((account) =>
              renderRow(account, [
                {
                  label: 'Unarchive',
                  icon: ArchiveRestore,
                  onSelect: () => onUnarchiveAccount(account),
                },
              ]),
            )}
          </ul>
        </section>
      )}
    </div>
  );
}
