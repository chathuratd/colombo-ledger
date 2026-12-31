import { Archive, ArchiveRestore, Pencil, Plus, Scale } from 'lucide-react';
import type { Account, CurrencyCode, Institution, Transaction } from '../types';
import { ACCOUNT_GROUP_LABELS, netBalanceParts, splitAccounts } from '../lib/accountGroups';
import { laterInstallmentsMinor, type Credit } from '../lib/credit';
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
  credit,
  currency,
  onAddAccount,
  onAddCard,
  onAddLoan,
  onEditAccount,
  onCorrectBalance,
  onArchiveAccount,
  onUnarchiveAccount,
  onOpenAccount,
}: {
  accounts: Account[];
  institutions: Institution[];
  transactions: Transaction[];
  balances: Record<string, number>;
  /** With the entries dated after today counted too. */
  laterBalances: Record<string, number>;
  credit: Credit;
  currency: CurrencyCode;
  onAddAccount: () => void;
  onAddCard: () => void;
  onAddLoan: () => void;
  onEditAccount: (account: Account) => void;
  onCorrectBalance: (account: Account) => void;
  onArchiveAccount: (account: Account) => void;
  onUnarchiveAccount: (account: Account) => void;
  onOpenAccount: (account: Account) => void;
}) {
  const netWorth = computeNetWorth(accounts, balances, laterInstallmentsMinor(credit));
  const hasLater = netWorth.installmentsMinor < 0;
  const { accounts: active, cards, loans } = splitAccounts(accounts.filter((a) => !a.archived));
  const isEmpty = active.length + cards.length === 0;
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
      card={credit.cards[account.id]}
      loan={credit.loans[account.id]}
      onOpen={() => onOpenAccount(account)}
    />
  );

  return (
    <div className={`${pageClass} max-w-[860px]`}>
      <PageHeading
        title="Accounts"
        description="Your cash, bank accounts, and wallets, then the cards and loans you pay back."
      />

      {isEmpty ? (
        <EmptyState
          title="No accounts added"
          description="Add your cash, a bank account, a wallet, or a card to start recording entries."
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
              {netBalanceParts(netWorth, cards.length > 0).map((part) => (
                <div key={part.label} className="min-w-0">
                  <dt className="text-[13px] text-ink-muted">{part.label}</dt>
                  <dd className="tabular-amount text-[15px] font-semibold text-ink break-words">
                    {formatMinor(part.minor, currency, { hideCurrency: true })}
                  </dd>
                </div>
              ))}
            </dl>
            {hasLater && (
              <p className="mt-3 text-[13px] text-ink-muted leading-snug">
                Not taken off yet:{' '}
                <span className="tabular-nums font-medium text-ink-secondary">
                  {formatMinor(-netWorth.installmentsMinor, currency, { hideCurrency: true })}
                </span>{' '}
                in later installments.
              </p>
            )}
          </section>

          <section aria-labelledby="account-list-heading">
            <SectionBar
              id="account-list-heading"
              title={ACCOUNT_GROUP_LABELS.accounts}
              action={
                <button type="button" onClick={onAddAccount} className={btnSoft}>
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Add account
                </button>
              }
            />
            {active.length > 0 ? (
              <>
                <ul className={`${card} divide-y divide-rule overflow-hidden`}>
                  {active.map((account) => renderRow(account, accountActions(account)))}
                </ul>
                <p className="px-1 pt-2.5 text-[13px] text-ink-muted">
                  Choose an account to see its entries.
                </p>
              </>
            ) : (
              <p className={`${card} p-4 text-sm text-ink-muted`}>
                Add the bank account, cash, or wallet you pay from.
              </p>
            )}
          </section>

          <section aria-labelledby="card-list-heading">
            <SectionBar
              id="card-list-heading"
              title={ACCOUNT_GROUP_LABELS.cards}
              action={
                <button type="button" onClick={onAddCard} className={btnSoft}>
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Add card
                </button>
              }
            />
            {cards.length > 0 ? (
              <>
                <ul className={`${card} divide-y divide-rule overflow-hidden`}>
                  {cards.map((account) => renderRow(account, accountActions(account)))}
                </ul>
                <p className="px-1 pt-2.5 text-[13px] text-ink-muted">
                  What you owe on them now is taken off your net balance.
                  {hasLater && ' An installment is, once it’s on your statement.'}
                </p>
              </>
            ) : (
              <p className={`${card} p-4 text-sm text-ink-muted`}>
                Add one to see what you owe, what you can still spend, and when to pay.
              </p>
            )}
          </section>
        </>
      )}

      {(!isEmpty || loans.length > 0) && (
        <section aria-labelledby="loan-list-heading">
          <SectionBar
            id="loan-list-heading"
            title={ACCOUNT_GROUP_LABELS.loans}
            action={
              <button type="button" onClick={onAddLoan} className={btnSoft}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                Add loan
              </button>
            }
          />
          {loans.length > 0 ? (
            <>
              <ul className={`${card} divide-y divide-rule overflow-hidden`}>
                {loans.map((account) => renderRow(account, accountActions(account)))}
              </ul>
              <p className="px-1 pt-2.5 text-[13px] text-ink-muted">
                Not in your net balance. Reports take them off your total worth.
              </p>
            </>
          ) : (
            <p className={`${card} p-4 text-sm text-ink-muted`}>
              Add one to see what you still owe, and when to pay.
            </p>
          )}
        </section>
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
