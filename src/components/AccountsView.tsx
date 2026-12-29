import { Archive, ArchiveRestore, Landmark, Pencil, Plus, Scale } from 'lucide-react';
import { useState } from 'react';
import {
  ACCOUNT_TYPE_LABELS,
  type Account,
  type CurrencyCode,
  type Institution,
  type Transaction,
} from '../types';
import { formatShortDate } from '../lib/dates';
import { formatRateBps } from '../lib/fixedDeposits';
import { groupByBankInstitution } from '../lib/institutions';
import type { Holding, Portfolio } from '../lib/investments';
import { computeNetWorth, countTransactionsForAccount } from '../lib/ledger';
import { formatMinor } from '../lib/money';
import { AccountBadge } from './AccountIcon';
import { EmptyState } from './FeedbackStates';
import { InvestmentBadge } from './InvestmentParts';
import { RowActions, type RowAction } from './RowActions';
import { btnPrimary, btnSoft, card, PageHeading, pageClass, SectionBar, Segmented } from './ui';

type AccountsMode = 'list' | 'bank';

const VIEW_MODES = [
  { value: 'list' as AccountsMode, label: 'All' },
  { value: 'bank' as AccountsMode, label: 'By bank' },
];

export function AccountsView({
  accounts,
  institutions,
  portfolio,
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
  onOpenInvestments,
}: {
  accounts: Account[];
  institutions: Institution[];
  portfolio: Portfolio;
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
  onOpenInvestments: () => void;
}) {
  const [viewMode, setViewMode] = useState<AccountsMode>('list');
  const netWorth = computeNetWorth(accounts, balances);
  const active = accounts.filter((a) => !a.archived);
  const archived = accounts.filter((a) => a.archived);
  const institutionMap = Object.fromEntries(institutions.map((i) => [i.id, i]));
  const openFds = portfolio.open.filter((h) => h.investment.kind === 'fixed_deposit' && h.held);
  const { groups: bankGroups, ungroupedAccounts } = groupByBankInstitution(
    active,
    openFds,
    balances,
    institutions,
  );
  const hasBankGroups = bankGroups.length > 0;
  const activeView: AccountsMode = hasBankGroups ? viewMode : 'list';

  const accountActions = (account: Account): RowAction[] => [
    { label: 'Correct balance', icon: Scale, onSelect: () => onCorrectBalance(account) },
    { label: 'Edit', icon: Pencil, onSelect: () => onEditAccount(account) },
    { label: 'Archive', icon: Archive, onSelect: () => onArchiveAccount(account) },
  ];

  const renderRow = (account: Account, actions: RowAction[], showInstitution = true) => {
    const balance = balances[account.id] ?? 0;
    const laterMinor = laterBalances[account.id] ?? balance;
    const entryCount = countTransactionsForAccount(transactions, account.id);
    const bankName =
      showInstitution && account.institutionId ? institutionMap[account.institutionId]?.name : '';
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
                bankName,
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

  const renderFdRow = (holding: Holding) => {
    const { investment } = holding;
    const meta = [
      'Fixed deposit',
      investment.interestRateBps !== undefined ? formatRateBps(investment.interestRateBps) : '',
      investment.maturityDate ? `Matures ${formatShortDate(investment.maturityDate)}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <li key={investment.id}>
        <button
          type="button"
          onClick={onOpenInvestments}
          className="w-full px-4 py-3 flex items-start gap-3 text-left hover:bg-subtle/60 active:bg-subtle transition-colors"
        >
          <InvestmentBadge kind="fixed_deposit" className="size-10" />
          <span className="min-w-0 flex-1">
            <span className="flex flex-col sm:flex-row sm:items-baseline justify-between sm:gap-3">
              <span className="text-[15px] font-semibold text-ink leading-snug break-words">
                {investment.name}
              </span>
              <span className="tabular-amount text-[15px] font-semibold text-ink shrink-0">
                {formatMinor(holding.valueMinor, currency, { hideCurrency: true })}
              </span>
            </span>
            <span className="block text-[13px] text-ink-muted leading-snug mt-0.5">{meta}</span>
          </span>
        </button>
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
            {hasBankGroups && (
              <div className="mb-3 max-w-xs">
                <Segmented
                  label="Group accounts"
                  options={VIEW_MODES}
                  value={activeView}
                  onChange={setViewMode}
                />
              </div>
            )}

            {activeView === 'bank' ? (
              <div className="space-y-4">
                {bankGroups.map((group) => (
                  <div key={group.institution.id} className={`${card} overflow-hidden`}>
                    <div className="px-4 py-3 border-b border-rule flex items-center justify-between gap-3 bg-subtle/40">
                      <span className="inline-flex items-center gap-2.5 min-w-0">
                        <span className="size-8 rounded-xl bg-accent-soft text-accent inline-flex items-center justify-center shrink-0">
                          <Landmark className="w-4 h-4" aria-hidden="true" />
                        </span>
                        <span className="text-[15px] font-semibold text-ink truncate">
                          {group.institution.name}
                        </span>
                      </span>
                      <span className="text-right shrink-0">
                        <span className="block tabular-amount text-[15px] font-semibold text-ink">
                          {formatMinor(group.totalMinor, currency, { hideCurrency: true })}
                        </span>
                        {group.fds.length > 0 && group.accounts.length > 0 && (
                          <span className="block text-xs text-ink-muted tabular-nums">
                            {formatMinor(group.accountsBalanceMinor, currency, { hideCurrency: true })} accounts ·{' '}
                            {formatMinor(group.fdValueMinor, currency, { hideCurrency: true })} FDs
                          </span>
                        )}
                      </span>
                    </div>
                    <ul className="divide-y divide-rule">
                      {group.accounts.map((account) =>
                        renderRow(account, accountActions(account), false),
                      )}
                      {group.fds.map(renderFdRow)}
                    </ul>
                  </div>
                ))}
                {ungroupedAccounts.length > 0 && (
                  <div className={`${card} overflow-hidden`}>
                    <div className="px-4 py-2.5 border-b border-rule bg-subtle/40">
                      <span className="text-[13px] font-semibold text-ink-muted">
                        Other accounts
                      </span>
                    </div>
                    <ul className="divide-y divide-rule">
                      {ungroupedAccounts.map((account) =>
                        renderRow(account, accountActions(account), false),
                      )}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <ul className={`${card} divide-y divide-rule overflow-hidden`}>
                {active.map((account) => renderRow(account, accountActions(account)))}
              </ul>
            )}
            <p className="px-1 pt-2.5 text-[13px] text-ink-muted">
              Choose an account to see its entries.
              {activeView === 'bank' && ' Fixed deposits are kept apart from your net balance.'}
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
