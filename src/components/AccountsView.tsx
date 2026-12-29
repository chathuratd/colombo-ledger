import { Archive, ArchiveRestore, Pencil, Plus, Scale } from 'lucide-react';
import type { Account, CurrencyCode, Institution, Transaction } from '../types';
import { computeNetWorth, countTransactionsForAccount } from '../lib/ledger';
import { formatMinor } from '../lib/money';
import { AccountRow } from './AccountRow';
import { EmptyState } from './FeedbackStates';
import type { RowAction } from './RowActions';
import { btnPrimary, btnSoft, card, PageHeading, pageClass, SectionBar } from './ui';

export function AccountsView({
  accounts,
  institutions,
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
  institutions: Institution[];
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
  const bankNames = Object.fromEntries(institutions.map((i) => [i.id, i.name]));

  const accountActions = (account: Account): RowAction[] => [
    { label: 'Correct balance', icon: Scale, onSelect: () => onCorrectBalance(account) },
    { label: 'Edit', icon: Pencil, onSelect: () => onEditAccount(account) },
    { label: 'Archive', icon: Archive, onSelect: () => onArchiveAccount(account) },
  ];

  const renderRow = (account: Account, actions: RowAction[]) => (
    <AccountRow
      key={account.id}
      account={account}
      balanceMinor={balances[account.id] ?? 0}
      laterMinor={laterBalances[account.id] ?? balances[account.id] ?? 0}
      entryCount={countTransactionsForAccount(transactions, account.id)}
      bankName={bankNames[account.institutionId ?? '']}
      currency={currency}
      actions={actions}
      onOpen={() => onViewLedger(account.id)}
    />
  );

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
              {active.map((account) => renderRow(account, accountActions(account)))}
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
