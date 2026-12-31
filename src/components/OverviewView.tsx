import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  Check,
  ChevronRight,
  HandCoins,
  Sprout,
} from 'lucide-react';
import { useState } from 'react';
import {
  ACCOUNT_TYPE_LABELS,
  type Account,
  type Budget,
  type Category,
  type CurrencyCode,
  type Investment,
  type Person,
  type RecurringRule,
  type SavingsGoal,
  type Transaction,
  type TransactionType,
} from '../types';
import { formatMonthLabel, formatShortDate, toLocalIsoDate } from '../lib/dates';
import { depositInfo, depositsDue, maturityText } from '../lib/fixedDeposits';
import type { InstitutionOverview } from '../lib/institutions';
import { computeMonthlySummary, computeNetWorth, groupTransactionsByDay } from '../lib/ledger';
import type { Holding, Portfolio } from '../lib/investments';
import { formatMinor } from '../lib/money';
import type { PlanTab } from '../lib/navigation';
import type { OwedSummary } from '../lib/owed';
import { computeBudgetProgress, getDueRecurringRules } from '../lib/planning';
import { computeSafeToSpend } from '../lib/safeToSpend';
import { creditDue, laterInstallmentsMinor, type Credit } from '../lib/credit';
import { ACCOUNT_GROUP_LABELS, countAccounts, groupAccounts, netBalanceParts } from '../lib/accountGroups';
import { AccountBadge } from './AccountIcon';
import { BanksCard } from './BanksCard';
import { DayGroupList } from './DayGroupList';
import { CreditDueCard } from './CreditDueCard';
import { creditSummary } from './CreditDetailsSheet';
import { DepositsDueCard } from './DepositsDueCard';
import { EmptyState } from './FeedbackStates';
import { GainText, InvestmentBadge } from './InvestmentParts';
import { OwedAmount } from './OwedView';
import { SafeToSpendSheet } from './SafeToSpendSheet';
import { btnPrimary, btnSecondary, btnSoft, card, cardLink, MonthSwitcher, ProgressBar } from './ui';

const RECENT_LIMIT = 8;

const QUICK_ENTRIES: Array<{ type: TransactionType; label: string; icon: typeof ArrowUpRight }> = [
  { type: 'expense', label: 'Expense', icon: ArrowUpRight },
  { type: 'income', label: 'Income', icon: ArrowDownLeft },
  { type: 'transfer', label: 'Transfer', icon: ArrowLeftRight },
  { type: 'gave', label: 'Owed', icon: HandCoins },
  { type: 'buy', label: 'Invest', icon: Sprout },
];

/** A line at the bottom of the balance panel that opens something. */
const heroRow =
  'w-full min-h-14 pt-2 border-t border-hero-ink/15 flex items-center gap-3 text-left';

function HeroFigures({
  items,
  currency,
}: {
  items: Array<{ label: string; minor: number }>;
  currency: CurrencyCode;
}) {
  return (
    <>
      <span
        className={`min-w-0 flex-1 gap-x-6 ${
          // Four don't fit side by side, so they line up two by two.
          items.length > 3 ? 'grid grid-cols-2 gap-y-2' : 'flex flex-wrap gap-y-1'
        }`}
      >
        {items.map((item) => (
          <span key={item.label} className="min-w-0">
            <span className="block text-[13px] text-hero-muted">{item.label}</span>
            <span className="block text-[17px] font-semibold tabular-nums break-words">
              {formatMinor(item.minor, currency, { hideCurrency: true })}
            </span>
          </span>
        ))}
      </span>
      <ChevronRight className="w-4 h-4 shrink-0 -mr-1.5" aria-hidden="true" />
    </>
  );
}

export function OverviewView({
  accounts,
  categories,
  transactions,
  budgets,
  recurring,
  goals,
  people,
  owed,
  investments,
  portfolio,
  banks,
  balances,
  currency,
  selectedMonth,
  onMonthChange,
  onOpenNewTransaction,
  onEditTransaction,
  onRepeatTransaction,
  onDeleteTransaction,
  onViewAllTransactions,
  credit,
  onOpenAccount,
  onPayCredit,
  onOpenPerson,
  onOpenInvestments,
  onOpenInvestment,
  onOpenBanks,
  onManageAccounts,
  onOpenPlan,
  onRecordRecurring,
  onConfirmInterest,
  onEndDeposit,
}: {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  recurring: RecurringRule[];
  goals: SavingsGoal[];
  people: Person[];
  owed: OwedSummary;
  investments: Investment[];
  portfolio: Portfolio;
  banks: InstitutionOverview;
  balances: Record<string, number>;
  currency: CurrencyCode;
  selectedMonth: string;
  onMonthChange: (month: string) => void;
  onOpenNewTransaction: (initialType?: TransactionType) => void;
  onEditTransaction: (tx: Transaction) => void;
  onRepeatTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (tx: Transaction) => void;
  onViewAllTransactions: () => void;
  credit: Credit;
  onOpenAccount: (account: Account) => void;
  /** Pays a card or a loan. */
  onPayCredit: (account: Account) => void;
  onOpenPerson: (person: Person) => void;
  onOpenInvestments: () => void;
  onOpenInvestment: (holding: Holding) => void;
  /** Opens one bank, or the list of them. */
  onOpenBanks: (institutionId?: string) => void;
  onManageAccounts: () => void;
  onOpenPlan: (tab: PlanTab) => void;
  onRecordRecurring: (rule: RecurringRule) => void;
  onConfirmInterest: (holding: Holding) => void;
  onEndDeposit: (holding: Holding) => void;
}) {
  const [safeOpen, setSafeOpen] = useState(false);
  const activeAccounts = accounts.filter((a) => !a.archived);
  /** The ones in the net balance. */
  const ownAccounts = activeAccounts.filter((a) => a.type !== 'loan');
  const hasLoans = accounts.some((a) => a.type === 'loan' && (!a.archived || balances[a.id]));
  const groups = groupAccounts(activeAccounts);
  const accountLists =
    groups.length > 0
      ? groups
      : [{ kind: 'accounts' as const, label: ACCOUNT_GROUP_LABELS.accounts, accounts: [] }];
  const personMap = Object.fromEntries(people.map((p) => [p.id, p]));
  const investmentMap = Object.fromEntries(investments.map((i) => [i.id, i]));
  const accountMap = Object.fromEntries(accounts.map((a) => [a.id, a]));
  const categoryMap = Object.fromEntries(categories.map((c) => [c.id, c]));

  const netWorth = computeNetWorth(accounts, balances, laterInstallmentsMinor(credit));
  /** Owed over months or years, so not in the net balance. */
  const laterDebts = [
    ...(hasLoans ? [{ label: 'Loans', minor: netWorth.loansMinor }] : []),
    ...(netWorth.installmentsMinor < 0
      ? [{ label: 'Later installments', minor: netWorth.installmentsMinor }]
      : []),
  ];
  const monthly = computeMonthlySummary(transactions, selectedMonth);
  const budgetRows = computeBudgetProgress(budgets, transactions, categories, selectedMonth);
  const dueReminders = getDueRecurringRules(recurring);
  const dueDeposits = depositsDue(portfolio.open);
  const dueCredit = creditDue(credit);
  const safe = computeSafeToSpend(
    netWorth.totalMinor,
    recurring,
    transactions,
    goals,
    toLocalIsoDate(),
    credit,
  );
  const spentOfIncome =
    monthly.incomeMinor > 0
      ? Math.round((monthly.expenseMinor / monthly.incomeMinor) * 100)
      : null;

  const recentGroups = groupTransactionsByDay(
    [...transactions]
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
      .slice(0, RECENT_LIMIT),
  );

  const dueCards = (dueReminders.length > 0 || dueDeposits.length > 0 || dueCredit.length > 0) && (
    <div className="space-y-4">
      <CreditDueCard
        due={dueCredit}
        currency={currency}
        canPay={ownAccounts.some((a) => a.type !== 'card')}
        onViewAll={onManageAccounts}
        onOpen={onOpenAccount}
        onPay={onPayCredit}
      />
      {dueReminders.length > 0 && (
        <section aria-label="Upcoming bills" className={`${card} border-warning/40 p-4 sm:p-5`}>
          <div className="flex items-center justify-between gap-2 -mt-2">
            <h2 className="text-base font-semibold text-ink inline-flex items-center gap-2">
              <CalendarClock className="w-[18px] h-[18px] text-warning shrink-0" aria-hidden="true" />
              Upcoming bills
            </h2>
            <button type="button" onClick={() => onOpenPlan('recurring')} className={cardLink}>
              View all
            </button>
          </div>
          <ul className="divide-y divide-rule">
            {dueReminders.slice(0, 2).map(({ rule, info }) => (
              <li key={rule.id} className="py-2.5 last:pb-0 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[15px] font-medium text-ink leading-snug line-clamp-2">{rule.title}</p>
                  <p className="text-[13px] text-ink-muted">
                    <span
                      className={`font-semibold ${info.status === 'overdue' ? 'text-expense' : 'text-warning'}`}
                    >
                      {info.label}
                    </span>
                    {' · '}
                    <span className="tabular-nums">{formatMinor(rule.amountMinor, currency)}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRecordRecurring(rule)}
                  aria-label={`Record ${rule.title} as paid`}
                  className={`${btnSoft} shrink-0`}
                >
                  <Check className="w-4 h-4" aria-hidden="true" />
                  Record
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <DepositsDueCard
        due={dueDeposits}
        currency={currency}
        canConfirm={ownAccounts.length > 0}
        limit={2}
        onViewAll={onOpenInvestments}
        onOpen={onOpenInvestment}
        onConfirmInterest={onConfirmInterest}
        onEndDeposit={onEndDeposit}
      />
    </div>
  );

  const banksCard = (
    <BanksCard
      overview={banks}
      currency={currency}
      onOpen={(institutionId) => onOpenBanks(institutionId)}
      onOpenAll={() => onOpenBanks()}
    />
  );

  return (
    <div className="max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-10 pt-4 md:pt-8 lg:pt-10">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-4 lg:gap-8 items-start">
        <div className="min-w-0 space-y-4 lg:space-y-6">
          {/* Balance */}
          <section
            aria-labelledby="balance-heading"
            className="rounded-3xl bg-hero border border-hero-border text-hero-ink p-5 sm:p-7"
          >
            <div className="flex items-center justify-between gap-2 -mt-2.5">
              <h1 id="balance-heading" className="text-sm font-medium text-hero-muted">
                Net balance
              </h1>
              <button
                type="button"
                onClick={onManageAccounts}
                className="min-h-12 pl-3 -mr-2 inline-flex items-center gap-0.5 text-sm font-semibold text-hero-ink whitespace-nowrap rounded-full"
              >
                {countAccounts(ownAccounts).join(', ') || '0 accounts'}
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <p
              data-testid="net-balance-value"
              className="font-display text-[clamp(1.875rem,9vw,3.25rem)] leading-[1.1] font-medium tracking-tight tabular-nums break-words"
            >
              {formatMinor(netWorth.totalMinor, currency)}
            </p>
            {(netWorth.liabilitiesMinor < 0 || netWorth.cardsMinor !== 0) && (
              <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-hero-muted">
                {netBalanceParts(netWorth, netWorth.cardsMinor !== 0).map((part) => (
                  <div key={part.label} className="flex gap-1.5">
                    <dt>{part.label}</dt>
                    <dd className="tabular-nums font-medium text-hero-ink">
                      {formatMinor(part.minor, currency, { hideCurrency: true })}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {activeAccounts.length > 0 && (
              <button
                type="button"
                onClick={() => setSafeOpen(true)}
                aria-haspopup="dialog"
                className={`mt-4 ${heroRow}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="text-[13px] text-hero-muted inline-flex items-center gap-1.5">
                    {safe.safeMinor < 0 && (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-hero-ink" aria-hidden="true" />
                    )}
                    {safe.safeMinor < 0 ? 'Short by' : 'Safe to spend'} until{' '}
                    {formatShortDate(safe.untilIso)}
                  </span>
                  <span className="block text-[17px] font-semibold tabular-nums break-words">
                    {formatMinor(Math.abs(safe.safeMinor), currency)}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 shrink-0 -mr-1.5" aria-hidden="true" />
              </button>
            )}
            {laterDebts.length > 0 && investments.length === 0 && (
              <button type="button" onClick={onManageAccounts} className={`mt-2 ${heroRow}`}>
                <HeroFigures
                  currency={currency}
                  items={[
                    ...laterDebts,
                    { label: 'Total worth', minor: netWorth.allOwedMinor },
                  ]}
                />
              </button>
            )}
            <button
              type="button"
              onClick={onOpenInvestments}
              className={`${activeAccounts.length > 0 ? 'mt-2' : 'mt-4'} -mb-2 ${heroRow}`}
            >
              {investments.length > 0 ? (
                <HeroFigures
                  currency={currency}
                  items={[
                    { label: 'Investments', minor: portfolio.valueMinor },
                    ...laterDebts,
                    {
                      label: laterDebts.length > 0 ? 'Total worth' : 'Total with balance',
                      minor: netWorth.allOwedMinor + portfolio.valueMinor,
                    },
                  ]}
                />
              ) : (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] text-hero-muted">Investments</span>
                    <span className="block text-[15px] font-semibold">Add what you hold</span>
                  </span>
                  <ChevronRight className="w-4 h-4 shrink-0 -mr-1.5" aria-hidden="true" />
                </>
              )}
            </button>
          </section>

          {/* Quick entry */}
          {/* The narrowest phones get three buttons over two, so the words keep their room. */}
          <section
            aria-label="Quick entry"
            className="grid grid-cols-5 gap-1.5 sm:gap-3 max-[359px]:grid-cols-6 max-[359px]:[&>*]:col-span-2 max-[359px]:[&>:nth-child(n+4)]:col-span-3"
          >
            {QUICK_ENTRIES.map(({ type, label, icon: Icon }) => (
              <button
                key={type}
                type="button"
                onClick={() => onOpenNewTransaction(type)}
                aria-label={
                  type === 'gave'
                    ? 'Add money owed'
                    : type === 'buy'
                      ? 'Buy or sell an investment'
                      : `Add ${label.toLowerCase()}`
                }
                className={`${btnSecondary} max-sm:flex-col !px-0.5 py-2 !gap-1 sm:!gap-2 max-sm:!text-[13px]`}
              >
                <Icon className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                {label}
              </button>
            ))}
          </section>

          {/* Month cash flow */}
          <section aria-label="Monthly cash flow" className={`${card} p-4 sm:p-5`}>
            <div className="-mt-2">
              <MonthSwitcher month={selectedMonth} onChange={onMonthChange} />
            </div>
            <dl className="mt-1 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3">
              <div className="min-w-0">
                <dt className="text-[13px] text-ink-muted">Income</dt>
                <dd className="tabular-amount text-[17px] sm:text-xl font-semibold text-income break-words">
                  {formatMinor(monthly.incomeMinor, currency, { showSign: true, hideCurrency: true })}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[13px] text-ink-muted">Spent</dt>
                <dd className="tabular-amount text-[17px] sm:text-xl font-semibold text-ink break-words">
                  {formatMinor(-monthly.expenseMinor || 0, currency, { hideCurrency: true })}
                </dd>
              </div>
              <div className="col-span-2 sm:col-span-1 flex items-baseline justify-between gap-3 sm:block border-t border-rule sm:border-0 pt-3 sm:pt-0">
                <dt className="text-[13px] text-ink-muted">Left over</dt>
                <dd
                  className={`tabular-amount text-[17px] sm:text-xl font-semibold ${
                    monthly.netMinor > 0
                      ? 'text-income'
                      : monthly.netMinor < 0
                        ? 'text-expense'
                        : 'text-ink'
                  }`}
                >
                  {formatMinor(monthly.netMinor, currency, {
                    showSign: monthly.netMinor > 0,
                    hideCurrency: true,
                  })}
                </dd>
              </div>
            </dl>
            <div className="mt-3.5 space-y-2">
              {spentOfIncome !== null && (
                <ProgressBar
                  percent={spentOfIncome}
                  tone={spentOfIncome > 100 ? 'expense' : spentOfIncome >= 80 ? 'warning' : 'accent'}
                />
              )}
              <p className="text-[13px] text-ink-muted">
                {monthly.incomeMinor === 0 && monthly.expenseMinor === 0
                  ? `Nothing logged in ${formatMonthLabel(selectedMonth)} yet.`
                  : spentOfIncome === null
                    ? 'No income logged this month.'
                    : `Spent ${spentOfIncome}% of this month’s income · ${monthly.transactionCount} ${
                        monthly.transactionCount === 1 ? 'entry' : 'entries'
                      }`}
              </p>
            </div>
          </section>

          {/* These need action, so on phones they come before the activity list */}
          {dueCards && <div className="lg:hidden">{dueCards}</div>}
          <div className="lg:hidden empty:hidden">{banksCard}</div>

          {/* Recent activity */}
          <section aria-labelledby="recent-heading">
            <div className="flex items-center justify-between gap-3 min-h-12">
              <h2 id="recent-heading" className="font-display text-xl font-medium text-ink">
                Recent activity
              </h2>
              {transactions.length > 0 && (
                <button
                  type="button"
                  onClick={onViewAllTransactions}
                  className={`${cardLink} inline-flex items-center gap-1`}
                >
                  View all
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
            {recentGroups.length === 0 ? (
              <EmptyState
                title="Your ledger is ready"
                description="Record your first expense, income, or transfer to see your daily balance take shape."
                action={
                  <button type="button" onClick={() => onOpenNewTransaction('expense')} className={btnPrimary}>
                    Add first entry
                  </button>
                }
              />
            ) : (
              <DayGroupList
                groups={recentGroups}
                currency={currency}
                accountMap={accountMap}
                categoryMap={categoryMap}
                personMap={personMap}
                investmentMap={investmentMap}
                headingLevel="h3"
                onEdit={onEditTransaction}
                onRepeat={onRepeatTransaction}
                onDelete={onDeleteTransaction}
              />
            )}
          </section>
        </div>

        <aside aria-label="Banks, accounts, cards, investments, money owed, and budgets" className="min-w-0 space-y-4 lg:sticky lg:top-10">
          {dueCards && <div className="hidden lg:block">{dueCards}</div>}
          <div className="hidden lg:block empty:hidden">{banksCard}</div>

          {accountLists.map(({ kind, label, accounts: list }) => (
            <section key={kind} aria-labelledby={`${kind}-rail-heading`} className={`${card} overflow-hidden`}>
              <div className="flex items-center justify-between gap-2 pl-4 sm:pl-5 pr-4 pt-2">
                <h2 id={`${kind}-rail-heading`} className="text-base font-semibold text-ink">
                  {label}
                </h2>
                <button
                  type="button"
                  onClick={onManageAccounts}
                  aria-label={`Manage ${label.toLowerCase()}`}
                  className={cardLink}
                >
                  Manage
                </button>
              </div>
              {list.length === 0 ? (
                <div className="px-4 sm:px-5 pb-5 space-y-3">
                  <p className="text-sm text-ink-muted">
                    Add a cash wallet, bank account, card, or digital wallet to track balances.
                  </p>
                  <button type="button" onClick={onManageAccounts} className={`${btnSecondary} w-full`}>
                    Create account
                  </button>
                </div>
              ) : (
                <ul className="pb-1.5">
                  {list.map((account) => {
                    const balance = balances[account.id] ?? 0;
                    const card = credit.cards[account.id];
                    const loan = credit.loans[account.id];
                    const [note] = creditSummary({ card, loan }, currency);
                    return (
                      <li key={account.id}>
                        <button
                          type="button"
                          onClick={() => onOpenAccount(account)}
                          aria-label={`${account.name}, ${formatMinor(balance, currency)}.${note ? ` ${note}.` : ''} ${card || loan ? 'See details' : 'View history'}`}
                          className="w-full min-h-14 px-4 sm:px-5 py-2 flex items-center gap-3 text-left hover:bg-subtle/60 active:bg-subtle transition-colors"
                        >
                          <AccountBadge account={account} className="size-9" />
                          <span className="min-w-0 flex-1">
                            <span className="block text-[15px] font-medium text-ink break-words">
                              {account.name}
                            </span>
                            <span className="block text-[13px] text-ink-muted">
                              {note ?? ACCOUNT_TYPE_LABELS[account.type]}
                            </span>
                          </span>
                          <span
                            className={`tabular-amount text-[15px] font-semibold shrink-0 ${
                              balance < 0 ? 'text-expense' : 'text-ink'
                            }`}
                          >
                            {formatMinor(balance, currency, { hideCurrency: true })}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ))}

          {portfolio.open.length > 0 && (
            <section aria-labelledby="investments-rail-heading" className={`${card} overflow-hidden`}>
              <div className="flex items-center justify-between gap-2 pl-4 sm:pl-5 pr-4 pt-2">
                <h2 id="investments-rail-heading" className="text-base font-semibold text-ink">
                  Investments
                </h2>
                <button type="button" onClick={onOpenInvestments} className={cardLink}>
                  View all
                </button>
              </div>
              <ul className="pb-1.5">
                {portfolio.open.slice(0, 3).map((holding) => (
                  <li key={holding.investment.id}>
                    <button
                      type="button"
                      onClick={() => onOpenInvestment(holding)}
                      className="w-full min-h-14 px-4 sm:px-5 py-2 flex items-center gap-3 text-left hover:bg-subtle/60 active:bg-subtle transition-colors"
                    >
                      <InvestmentBadge kind={holding.investment.kind} className="size-9" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-medium text-ink break-words">
                          {holding.investment.name}
                        </span>
                        {holding.investment.kind === 'fixed_deposit' ? (
                          <span className="block text-[13px] text-ink-muted">
                            {maturityText(depositInfo(holding)) || 'Fixed deposit'}
                          </span>
                        ) : (
                          <GainText
                            gainMinor={holding.gainMinor}
                            costMinor={holding.costMinor}
                            currency={currency}
                          />
                        )}
                      </span>
                      <span className="tabular-amount text-[15px] font-semibold text-ink shrink-0">
                        {formatMinor(holding.valueMinor, currency, { hideCurrency: true })}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {owed.open.length > 0 && (
            <section aria-labelledby="owed-rail-heading" className={`${card} overflow-hidden`}>
              <div className="flex items-center justify-between gap-2 pl-4 sm:pl-5 pr-4 pt-2">
                <h2 id="owed-rail-heading" className="text-base font-semibold text-ink">
                  Money owed
                </h2>
                <button type="button" onClick={() => onOpenPlan('owed')} className={cardLink}>
                  View all
                </button>
              </div>
              <ul className="pb-1.5">
                {owed.open.slice(0, 3).map((row) => (
                  <li key={row.person.id}>
                    <button
                      type="button"
                      onClick={() => onOpenPerson(row.person)}
                      className="w-full min-h-14 px-4 sm:px-5 py-2 flex items-center gap-3 text-left hover:bg-subtle/60 active:bg-subtle transition-colors"
                    >
                      <span className="min-w-0 flex-1 text-[15px] font-medium text-ink truncate">
                        {row.person.name}
                      </span>
                      <OwedAmount balanceMinor={row.balanceMinor} currency={currency} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {budgetRows.length > 0 && (
            <section aria-labelledby="budgets-rail-heading" className={`${card} p-4 sm:p-5`}>
              <div className="flex items-center justify-between gap-2 -mt-2">
                <h2 id="budgets-rail-heading" className="text-base font-semibold text-ink">
                  Budgets
                </h2>
                <button type="button" onClick={() => onOpenPlan('budgets')} className={cardLink}>
                  Open plan
                </button>
              </div>
              <ul className="space-y-3.5 mt-1">
                {budgetRows.slice(0, 3).map((row) => {
                  const isOver = row.status === 'over';
                  const isNear = row.status === 'near';
                  return (
                    <li key={row.budget.id} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="font-medium text-ink truncate">{row.categoryName}</span>
                        <span
                          className={`shrink-0 inline-flex items-center gap-1 ${
                            isOver
                              ? 'text-expense font-semibold'
                              : isNear
                                ? 'text-warning font-semibold'
                                : 'text-ink-muted'
                          }`}
                        >
                          {(isOver || isNear) && (
                            <AlertTriangle
                              className="w-3.5 h-3.5"
                              aria-label={isOver ? 'Over budget' : 'Near limit'}
                            />
                          )}
                          <span className="tabular-amount">{row.percent}%</span>
                        </span>
                      </div>
                      <ProgressBar
                        percent={row.percent}
                        tone={isOver ? 'expense' : isNear ? 'warning' : 'accent'}
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </aside>
      </div>

      <SafeToSpendSheet
        open={safeOpen}
        onClose={() => setSafeOpen(false)}
        safe={safe}
        goals={goals}
        currency={currency}
        onOpenBills={() => {
          setSafeOpen(false);
          onOpenPlan('recurring');
        }}
      />
    </div>
  );
}
