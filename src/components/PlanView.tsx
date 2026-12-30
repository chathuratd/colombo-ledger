import {
  AlertTriangle,
  CalendarClock,
  Check,
  Pause,
  Pencil,
  Play,
  Plus,
  SkipForward,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import type {
  Account,
  Budget,
  Category,
  CurrencyCode,
  Person,
  RecurringFrequency,
  RecurringRule,
  SavingsGoal,
  Transaction,
} from '../types';
import { formatMonthLabel, formatShortDate, toLocalIsoDate } from '../lib/dates';
import type { Holding } from '../lib/investments';
import { formatMinor } from '../lib/money';
import type { PlanTab } from '../lib/navigation';
import type { OwedSummary } from '../lib/owed';
import {
  classifyRecurringStatus,
  computeBudgetProgress,
  computeBudgetTotals,
  computeGoalProgress,
  getDueRecurringRules,
  type GoalProgress,
} from '../lib/planning';
import { EntryIcon } from './EntryIcon';
import { EmptyState } from './FeedbackStates';
import { OwedView } from './OwedView';
import {
  BudgetSheet,
  GoalFundsSheet,
  GoalSheet,
  RecurringSheet,
  type BudgetPayload,
  type GoalPayload,
  type RecurringPayload,
} from './PlanSheets';
import { RowActions } from './RowActions';
import {
  btnPrimary,
  btnSecondary,
  btnSoft,
  card,
  MonthSwitcher,
  PageHeading,
  pageClass,
  ProgressBar,
  SectionBar,
  Segmented,
  type ProgressTone,
} from './ui';

const FREQUENCY_LABELS: Record<RecurringFrequency, string> = {
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
};

const summaryFigure =
  'font-display text-[clamp(1.75rem,8vw,2.25rem)] leading-tight font-medium tabular-nums break-words';
const rowButton =
  'flex-1 min-w-0 pl-4 pr-2 py-3.5 text-left hover:bg-subtle/60 active:bg-subtle transition-colors';

/** What a goal that follows something is kept in, or why it can't follow it any more. */
function goalPlace(goal: SavingsGoal, accounts: Account[], holdings: Holding[]): { text: string; isGone: boolean } | null {
  if (!goal.followsBalance) return null;
  if (!goal.investmentId) {
    return { text: `Everything in ${accounts.find((a) => a.id === goal.accountId)?.name ?? 'its account'}`, isGone: false };
  }
  const holding = holdings.find((h) => h.investment.id === goal.investmentId);
  return holding
    ? { text: `Everything in ${holding.investment.name}`, isGone: false }
    : { text: 'You no longer hold the investment it was kept in. Edit the goal and choose where the savings are now.', isGone: true };
}

type PlanSheet =
  | { kind: 'budget'; budget?: Budget }
  | { kind: 'recurring'; rule?: RecurringRule }
  | { kind: 'goal'; goal?: SavingsGoal }
  | { kind: 'funds'; goal: SavingsGoal };

function goalPace(row: GoalProgress, currency: CurrencyCode): string {
  if (!row.goal.targetDate) return 'No target date';
  const date = formatShortDate(row.goal.targetDate);
  if (row.completed) return `Target date ${date}`;
  if (row.monthsRemaining === 0 || row.monthlyNeededMinor === null) {
    return `Target date passed (${date})`;
  }
  return `Save ${formatMinor(row.monthlyNeededMinor, currency)} a month to reach it by ${date}`;
}

export function PlanView({
  tab,
  onTabChange,
  accounts,
  balances,
  holdings,
  categories,
  transactions,
  budgets,
  recurring,
  goals,
  owed,
  currency,
  selectedMonth,
  errorMessage,
  onOpenSheet,
  onMonthChange,
  onSaveBudget,
  onDeleteBudget,
  onSaveRecurring,
  onDeleteRecurring,
  onRecordRecurring,
  onSkipRecurring,
  onToggleRecurringActive,
  onSaveGoal,
  onAdjustGoalSaved,
  onDeleteGoal,
  onAddPerson,
  onEditPerson,
  onDeletePerson,
  onAddOwedEntry,
  onSettle,
  onOpenPerson,
  onFilterByCategory,
}: {
  tab: PlanTab;
  onTabChange: (tab: PlanTab) => void;
  accounts: Account[];
  balances: Record<string, number>;
  /** Investments held now. */
  holdings: Holding[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  recurring: RecurringRule[];
  goals: SavingsGoal[];
  owed: OwedSummary;
  currency: CurrencyCode;
  selectedMonth: string;
  /** Shown inside an open sheet, because page-level messages sit behind it. */
  errorMessage?: string;
  /** Clears any earlier error, so a fresh form never opens with one. */
  onOpenSheet: () => void;
  onMonthChange: (month: string) => void;
  onSaveBudget: (payload: BudgetPayload) => Promise<boolean>;
  /** Ends the budget from the month on screen; earlier months keep it. */
  onDeleteBudget: (budget: Budget) => Promise<void>;
  onSaveRecurring: (payload: RecurringPayload) => Promise<boolean>;
  onDeleteRecurring: (rule: RecurringRule) => Promise<void>;
  /** Opens the form for this time's amount. */
  onRecordRecurring: (rule: RecurringRule) => void;
  onSkipRecurring: (rule: RecurringRule) => Promise<void>;
  onToggleRecurringActive: (rule: RecurringRule) => Promise<void>;
  onSaveGoal: (payload: GoalPayload) => Promise<boolean>;
  onAdjustGoalSaved: (goal: SavingsGoal, deltaMinor: number) => Promise<boolean>;
  onDeleteGoal: (goal: SavingsGoal) => Promise<void>;
  onAddPerson: () => void;
  onEditPerson: (person: Person) => void;
  onDeletePerson: (person: Person) => void;
  onAddOwedEntry: () => void;
  onSettle: (person: Person, balanceMinor: number) => void;
  onOpenPerson: (person: Person) => void;
  onFilterByCategory: (categoryId: string, month: string) => void;
}) {
  // The sheet stays mounted while it animates out; a new id resets its form on each open.
  const [sheet, setSheet] = useState<{ id: number; open: boolean; target: PlanSheet } | null>(null);
  const openSheet = (target: PlanSheet) => {
    onOpenSheet();
    setSheet((prev) => ({ id: (prev?.id ?? 0) + 1, open: true, target }));
  };
  const closeSheet = () => setSheet((prev) => prev && { ...prev, open: false });

  const todayIso = toLocalIsoDate();
  const accountMap = Object.fromEntries(accounts.map((a) => [a.id, a]));
  // Loan payments have their own dates, so bills and goals leave loans out.
  const activeAccounts = accounts.filter((a) => !a.archived && a.type !== 'loan');
  const categoryMap = Object.fromEntries(categories.map((c) => [c.id, c]));
  const expenseCategories = categories.filter((c) => c.kind === 'expense');

  const budgetRows = computeBudgetProgress(budgets, transactions, categories, selectedMonth);
  const budgetTotals = computeBudgetTotals(budgetRows);

  const dueReminders = getDueRecurringRules(recurring, todayIso);
  const sortedRecurring = [...recurring].sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    return a.nextDueDate.localeCompare(b.nextDueDate) || a.title.localeCompare(b.title);
  });

  const goalRows = goals.map((g) => computeGoalProgress(g, todayIso));
  const goalTargetMinor = goals.reduce((sum, g) => sum + g.targetMinor, 0);
  const goalSavedMinor = goals.reduce((sum, g) => sum + g.savedMinor, 0);
  const goalPercent =
    goalTargetMinor > 0 ? Math.min(100, Math.round((goalSavedMinor / goalTargetMinor) * 100)) : 0;

  const tabOptions = [
    {
      value: 'budgets' as PlanTab,
      label: 'Budgets',
      badge: budgetTotals.overCount > 0 ? String(budgetTotals.overCount) : undefined,
      ariaLabel: budgetTotals.overCount > 0 ? `Budgets, ${budgetTotals.overCount} over` : undefined,
    },
    {
      value: 'recurring' as PlanTab,
      label: 'Bills',
      badge: dueReminders.length > 0 ? String(dueReminders.length) : undefined,
      ariaLabel: dueReminders.length > 0 ? `Bills, ${dueReminders.length} due` : undefined,
    },
    { value: 'owed' as PlanTab, label: 'Owed' },
    { value: 'goals' as PlanTab, label: 'Goals' },
  ];

  const overallTone: ProgressTone =
    budgetTotals.remainingMinor < 0 ? 'expense' : budgetTotals.percent >= 80 ? 'warning' : 'accent';

  const target = sheet?.target;
  const sheetProps = { open: sheet?.open ?? false, onClose: closeSheet, currency, errorMessage };

  return (
    <div className={`${pageClass} max-w-[860px]`}>
      <PageHeading
        title="Plan"
        description="Monthly budgets, recurring bills with reminders, money owed, and savings goals."
      />

      <Segmented
        label="Planning sections"
        options={tabOptions}
        value={tab}
        onChange={onTabChange}
        fitLabels
        className="md:max-w-lg"
      />

      {tab === 'budgets' && (
        <>
          <section aria-label="Month summary" className={`${card} p-4 sm:p-5`}>
            <div className="-mt-2">
              <MonthSwitcher month={selectedMonth} onChange={onMonthChange} />
            </div>
            {budgetRows.length > 0 && (
              <div className="mt-1 space-y-3">
                <div>
                  <p className="text-[13px] text-ink-muted">
                    {budgetTotals.remainingMinor < 0 ? 'Over budget by' : 'Left to spend'}
                  </p>
                  <p
                    className={`${summaryFigure} ${
                      budgetTotals.remainingMinor < 0 ? 'text-expense' : 'text-ink'
                    }`}
                  >
                    {formatMinor(Math.abs(budgetTotals.remainingMinor), currency)}
                  </p>
                </div>
                <ProgressBar percent={budgetTotals.percent} tone={overallTone} />
                <p className="text-[13px] text-ink-muted">
                  Spent{' '}
                  <span className="tabular-nums text-ink">
                    {formatMinor(budgetTotals.spentMinor, currency, { hideCurrency: true })}
                  </span>{' '}
                  of{' '}
                  <span className="tabular-nums text-ink">
                    {formatMinor(budgetTotals.budgetedMinor, currency, { hideCurrency: true })}
                  </span>{' '}
                  ({budgetTotals.percent}%)
                </p>
              </div>
            )}
          </section>

          {budgetRows.length === 0 ? (
            <EmptyState
              title={`No budgets for ${formatMonthLabel(selectedMonth)}`}
              description="Set a monthly limit for a category to see when you’re getting close to it. It carries over until you change it."
              action={
                <button
                  type="button"
                  onClick={() => openSheet({ kind: 'budget' })}
                  disabled={expenseCategories.length === 0}
                  className={btnPrimary}
                >
                  Add budget
                </button>
              }
            />
          ) : (
            <section aria-labelledby="budget-list-heading">
              <SectionBar
                id="budget-list-heading"
                title="By category"
                action={
                  <button
                    type="button"
                    onClick={() => openSheet({ kind: 'budget' })}
                    disabled={expenseCategories.length === 0}
                    className={btnSoft}
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    Add budget
                  </button>
                }
              />
              <ul className={`${card} divide-y divide-rule overflow-hidden`}>
                {budgetRows.map((row) => {
                  const isOver = row.status === 'over';
                  const isNear = row.status === 'near';
                  return (
                    <li key={row.budget.id} className="flex items-center pr-1">
                      <button
                        type="button"
                        onClick={() => onFilterByCategory(row.budget.categoryId, selectedMonth)}
                        className={`${rowButton} space-y-2`}
                      >
                        <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                          <span className="text-[15px] font-semibold text-ink">{row.categoryName}</span>
                          <span
                            className={`text-sm ${isOver ? 'text-expense font-semibold' : 'text-ink-secondary'}`}
                          >
                            <span className="tabular-nums font-semibold">
                              {formatMinor(Math.abs(row.remainingMinor), currency, { hideCurrency: true })}
                            </span>{' '}
                            {isOver ? 'over' : 'left'}
                          </span>
                        </span>
                        <ProgressBar
                          percent={row.percent}
                          tone={isOver ? 'expense' : isNear ? 'warning' : 'accent'}
                        />
                        <span className="flex flex-wrap items-center justify-between gap-x-3 text-[13px] text-ink-muted">
                          <span>
                            <span className="tabular-nums">
                              {formatMinor(row.spentMinor, currency, { hideCurrency: true })}
                            </span>{' '}
                            of{' '}
                            <span className="tabular-nums">
                              {formatMinor(row.budget.limitMinor, currency, { hideCurrency: true })}
                            </span>
                          </span>
                          {isOver || isNear ? (
                            <span
                              className={`font-semibold inline-flex items-center gap-1 ${
                                isOver ? 'text-expense' : 'text-warning'
                              }`}
                            >
                              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                              {isOver ? 'Over budget' : 'Near limit'} · {row.percent}%
                            </span>
                          ) : (
                            <span>{row.percent}%</span>
                          )}
                        </span>
                      </button>
                      <RowActions
                        subject={`${row.categoryName} budget`}
                        actions={[
                          {
                            label: 'Edit',
                            icon: Pencil,
                            onSelect: () => openSheet({ kind: 'budget', budget: row.budget }),
                          },
                          {
                            label: 'Remove',
                            icon: Trash2,
                            danger: true,
                            onSelect: () => void onDeleteBudget(row.budget),
                          },
                        ]}
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}

      {tab === 'recurring' && (
        <>
          {dueReminders.length > 0 && (
            <section
              aria-labelledby="due-heading"
              className={`${card} !border-warning/40 p-4 sm:p-5`}
            >
              <h2
                id="due-heading"
                className="text-base font-semibold text-ink inline-flex items-center gap-2"
              >
                <CalendarClock className="w-[18px] h-[18px] text-warning shrink-0" aria-hidden="true" />
                {dueReminders.length === 1 ? '1 entry is due' : `${dueReminders.length} entries are due`}
              </h2>
              <ul className="divide-y divide-rule">
                {dueReminders.map(({ rule, info }) => (
                  <li
                    key={rule.id}
                    className="py-3 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-[15px] font-semibold text-ink leading-snug">{rule.title}</p>
                      <p className="text-[13px] text-ink-muted">
                        <span
                          className={`font-semibold ${info.status === 'overdue' ? 'text-expense' : 'text-warning'}`}
                        >
                          {info.label}
                        </span>
                        {' · '}
                        <span className="tabular-nums">{formatMinor(rule.amountMinor, currency)}</span>
                        {' · '}
                        {accountMap[rule.accountId]?.name ?? 'Deleted account'}
                      </p>
                    </div>
                    <div className="grid grid-cols-2 sm:flex gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void onSkipRecurring(rule)}
                        aria-label={`Skip ${rule.title} this time`}
                        className={btnSecondary}
                      >
                        <SkipForward className="w-4 h-4" aria-hidden="true" />
                        Skip
                      </button>
                      <button
                        type="button"
                        onClick={() => onRecordRecurring(rule)}
                        aria-label={`Record ${rule.title} now`}
                        className={btnSoft}
                      >
                        <Check className="w-4 h-4" aria-hidden="true" />
                        Record
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {sortedRecurring.length === 0 ? (
            <EmptyState
              title="No recurring bills or income yet"
              description="Schedule rent, electricity, subscriptions, or salary to get reminders and record each one as it happens."
              action={
                <button
                  type="button"
                  onClick={() => openSheet({ kind: 'recurring' })}
                  disabled={activeAccounts.length === 0}
                  className={btnPrimary}
                >
                  Add first bill
                </button>
              }
            />
          ) : (
            <section aria-labelledby="recurring-list-heading">
              <SectionBar
                id="recurring-list-heading"
                title="Schedule"
                action={
                  <button
                    type="button"
                    onClick={() => openSheet({ kind: 'recurring' })}
                    disabled={activeAccounts.length === 0}
                    className={btnSoft}
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    Add bill
                  </button>
                }
              />
              <ul className={`${card} divide-y divide-rule overflow-hidden`}>
                {sortedRecurring.map((rule) => {
                  const info = classifyRecurringStatus(rule, todayIso);
                  const categoryName = rule.categoryId
                    ? categoryMap[rule.categoryId]?.name ?? 'Deleted category'
                    : 'Transfer';
                  const amountTone =
                    rule.type === 'income'
                      ? 'text-income'
                      : rule.type === 'transfer'
                        ? 'text-transfer'
                        : 'text-ink';
                  const statusTone =
                    info.status === 'overdue'
                      ? 'text-expense font-semibold'
                      : info.status === 'due-today' || info.status === 'upcoming'
                        ? 'text-warning font-semibold'
                        : info.status === 'paused'
                          ? 'text-ink font-semibold'
                          : '';
                  return (
                    <li key={rule.id} className="flex items-center pr-1">
                      <button
                        type="button"
                        onClick={() => openSheet({ kind: 'recurring', rule })}
                        className={`${rowButton} flex items-start gap-3`}
                      >
                        <EntryIcon type={rule.type} categoryName={categoryName} />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-col sm:flex-row sm:items-baseline justify-between sm:gap-3">
                            <span className="text-[15px] font-semibold text-ink leading-snug">
                              {rule.title}
                            </span>
                            <span className={`tabular-amount text-[15px] font-semibold ${amountTone}`}>
                              {formatMinor(
                                rule.type === 'expense' ? -rule.amountMinor : rule.amountMinor,
                                currency,
                                { showSign: rule.type === 'income', hideCurrency: true },
                              )}
                            </span>
                          </span>
                          <span className="block text-[13px] text-ink-muted leading-snug mt-0.5">
                            {FREQUENCY_LABELS[rule.frequency]} · {categoryName} ·{' '}
                            {accountMap[rule.accountId]?.name ?? 'Deleted account'}
                          </span>
                          <span className="block text-[13px] text-ink-muted leading-snug mt-0.5">
                            {rule.active && `${formatShortDate(rule.nextDueDate)} · `}
                            <span className={statusTone}>{info.label}</span>
                          </span>
                        </span>
                      </button>
                      <RowActions
                        subject={rule.title}
                        actions={[
                          ...(rule.active
                            ? [{ label: 'Record', icon: Check, onSelect: () => onRecordRecurring(rule) }]
                            : []),
                          {
                            label: rule.active ? 'Pause' : 'Resume',
                            icon: rule.active ? Pause : Play,
                            onSelect: () => void onToggleRecurringActive(rule),
                          },
                          {
                            label: 'Edit',
                            icon: Pencil,
                            onSelect: () => openSheet({ kind: 'recurring', rule }),
                          },
                          {
                            label: 'Delete',
                            icon: Trash2,
                            danger: true,
                            onSelect: () => void onDeleteRecurring(rule),
                          },
                        ]}
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}

      {tab === 'owed' && (
        <OwedView
          summary={owed}
          currency={currency}
          canAddEntry={activeAccounts.length > 0}
          onAddEntry={onAddOwedEntry}
          onAddPerson={onAddPerson}
          onEditPerson={onEditPerson}
          onDeletePerson={onDeletePerson}
          onSettle={onSettle}
          onOpenPerson={onOpenPerson}
        />
      )}

      {tab === 'goals' && goals.length === 0 && (
        <EmptyState
          title="No savings goals yet"
          description="Track progress toward an emergency fund, a trip, or a big purchase, with a suggested monthly amount."
          action={
            <button type="button" onClick={() => openSheet({ kind: 'goal' })} className={btnPrimary}>
              Create first goal
            </button>
          }
        />
      )}

      {tab === 'goals' && goals.length > 0 && (
        <>
          <section aria-label="Total saved" className={`${card} p-4 sm:p-5 space-y-3`}>
            <div>
              <h2 className="text-[13px] text-ink-muted">Saved across all goals</h2>
              <p className={`${summaryFigure} text-ink`}>{formatMinor(goalSavedMinor, currency)}</p>
            </div>
            <ProgressBar percent={goalPercent} />
            <p className="text-[13px] text-ink-muted">
              {goalPercent}% of{' '}
              <span className="tabular-nums text-ink">{formatMinor(goalTargetMinor, currency)}</span>
            </p>
          </section>

          <section aria-labelledby="goal-list-heading">
            <SectionBar
              id="goal-list-heading"
              title="Your goals"
              action={
                <button type="button" onClick={() => openSheet({ kind: 'goal' })} className={btnSoft}>
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Add goal
                </button>
              }
            />
            <ul className="space-y-3">
              {goalRows.map((row) => {
                const place = goalPlace(row.goal, accounts, holdings);
                return (
                <li key={row.goal.id} className={`${card} p-4 sm:p-5 space-y-3`}>
                  <div className="flex items-start justify-between gap-2 -mt-1.5 -mr-2.5">
                    <div className="min-w-0 pt-2.5">
                      <h3 className="text-base font-semibold text-ink leading-snug">{row.goal.name}</h3>
                      {row.goal.note && (
                        <p className="text-[13px] text-ink-muted leading-snug">{row.goal.note}</p>
                      )}
                      {place && !place.isGone && (
                        <p className="text-[13px] text-ink-muted leading-snug break-words">{place.text}</p>
                      )}
                    </div>
                    <RowActions
                      subject={row.goal.name}
                      actions={[
                        {
                          label: 'Edit',
                          icon: Pencil,
                          onSelect: () => openSheet({ kind: 'goal', goal: row.goal }),
                        },
                        {
                          label: 'Delete',
                          icon: Trash2,
                          danger: true,
                          onSelect: () => void onDeleteGoal(row.goal),
                        },
                      ]}
                    />
                  </div>
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13px] text-ink-muted">
                      <span>
                        <span className="tabular-nums text-[17px] font-semibold text-ink">
                          {formatMinor(row.goal.savedMinor, currency, { hideCurrency: true })}
                        </span>{' '}
                        of{' '}
                        <span className="tabular-nums">
                          {formatMinor(row.goal.targetMinor, currency, { hideCurrency: true })}
                        </span>
                      </span>
                      {row.completed ? (
                        <span className="font-semibold text-income inline-flex items-center gap-1">
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          Reached
                        </span>
                      ) : (
                        <span>{row.percent}%</span>
                      )}
                    </div>
                    <ProgressBar percent={row.percent} />
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-[13px] text-ink-muted leading-snug text-pretty">{goalPace(row, currency)}</p>
                    {!place && (
                      <button
                        type="button"
                        onClick={() => openSheet({ kind: 'funds', goal: row.goal })}
                        aria-label={`Add or withdraw money, ${row.goal.name}`}
                        className={btnSecondary}
                      >
                        Add or withdraw
                      </button>
                    )}
                  </div>
                  {place?.isGone && (
                    <p className="flex items-start gap-1.5 text-[13px] font-medium text-warning leading-snug">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      {place.text}
                    </p>
                  )}
                </li>
                );
              })}
            </ul>
          </section>
        </>
      )}

      {target?.kind === 'budget' && (
        <BudgetSheet
          key={sheet!.id}
          {...sheetProps}
          budget={target.budget}
          budgets={budgets}
          month={selectedMonth}
          expenseCategories={expenseCategories}
          onSave={onSaveBudget}
        />
      )}
      {target?.kind === 'recurring' && (
        <RecurringSheet
          key={sheet!.id}
          {...sheetProps}
          rule={target.rule}
          accounts={activeAccounts}
          categories={categories}
          onSave={onSaveRecurring}
        />
      )}
      {target?.kind === 'goal' && (
        <GoalSheet
          key={sheet!.id}
          {...sheetProps}
          goal={target.goal}
          goals={goals}
          accounts={activeAccounts}
          balances={balances}
          holdings={holdings}
          onSave={onSaveGoal}
        />
      )}
      {target?.kind === 'funds' && (
        <GoalFundsSheet key={sheet!.id} {...sheetProps} goal={target.goal} onAdjust={onAdjustGoalSaved} />
      )}
    </div>
  );
}
