import type {
  Budget,
  Category,
  RecurringFrequency,
  RecurringRule,
  SavingsGoal,
  Transaction,
} from '../types.ts';
import { shiftMonthKey, toLocalIsoDate } from './dates.ts';
import type { Holding } from './investments.ts';
import { accountDirection } from './ledger.ts';

export type BudgetStatus = 'ok' | 'near' | 'over';

export interface BudgetProgress {
  budget: Budget;
  categoryName: string;
  spentMinor: number;
  remainingMinor: number;
  percent: number;
  status: BudgetStatus;
}

export interface BudgetTotals {
  budgetedMinor: number;
  spentMinor: number;
  remainingMinor: number;
  percent: number;
  nearCount: number;
  overCount: number;
}

/**
 * Threshold at which a category budget shows a near-limit warning.
 */
export const NEAR_LIMIT_PERCENT = 80;

/**
 * The budgets in force in a month. A limit holds from the month it was set until the next one set
 * for that category; a limit of 0 ends it.
 */
export function budgetsInForce(budgets: Budget[], monthKey: string): Budget[] {
  const latest = new Map<string, Budget>();
  for (const budget of budgets) {
    if (budget.month > monthKey) continue;
    const other = latest.get(budget.categoryId);
    if (!other || budget.month > other.month) latest.set(budget.categoryId, budget);
  }
  return [...latest.values()].filter((b) => b.limitMinor > 0);
}

/** The next month after this one where the category has a limit of its own, if any. */
export function nextBudgetChange(
  budgets: Budget[],
  categoryId: string,
  monthKey: string,
): Budget | undefined {
  return budgets
    .filter((b) => b.categoryId === categoryId && b.month > monthKey)
    .sort((a, b) => a.month.localeCompare(b.month))[0];
}

export interface BudgetChange {
  categoryId: string;
  month: string;
  /** 0 ends the budget. */
  limitMinor: number;
  /** Leave the months after this one as they are now. */
  onlyThisMonth: boolean;
}

/** Which budget rows to save and which to delete for a change. Rows are reused where they exist. */
export function planBudgetChange(
  budgets: Budget[],
  change: BudgetChange,
  createId: () => string,
  now: string,
): { put: Budget[]; removeIds: string[] } {
  const { categoryId, month, limitMinor } = change;
  const own = budgets.filter((b) => b.categoryId === categoryId);
  const rowAt = (key: string) => own.find((b) => b.month === key);
  const row = (key: string, limit: number): Budget => {
    const existing = rowAt(key);
    return {
      id: existing?.id ?? createId(),
      categoryId,
      month: key,
      limitMinor: limit,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
  };

  const put: Budget[] = [];
  if (change.onlyThisMonth) {
    const nextMonth = shiftMonthKey(month, 1);
    if (!rowAt(nextMonth)) {
      const current = budgetsInForce(own, month)[0];
      put.push(row(nextMonth, current?.limitMinor ?? 0));
    }
  } else if (limitMinor === 0) {
    // Ending a budget also clears limits set for later, or it would come back by itself.
    const later = own.filter((b) => b.month > month).map((b) => b.id);
    if (budgetsInForce(own, shiftMonthKey(month, -1)).length > 0) {
      return { put: [row(month, 0)], removeIds: later };
    }
    // Nothing earlier carries over, so the row itself can go too.
    const current = rowAt(month);
    return { put, removeIds: current ? [current.id, ...later] : later };
  }
  put.push(row(month, limitMinor));
  return { put, removeIds: [] };
}

export function computeBudgetProgress(
  budgets: Budget[],
  transactions: Transaction[],
  categories: Category[],
  monthKey: string,
): BudgetProgress[] {
  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const spentByCategory = new Map<string, number>();

  for (const tx of transactions) {
    if (tx.type !== 'expense' || !tx.categoryId) continue;
    if (!tx.date.startsWith(monthKey)) continue;
    spentByCategory.set(tx.categoryId, (spentByCategory.get(tx.categoryId) ?? 0) + tx.amountMinor);
  }

  return budgetsInForce(budgets, monthKey)
    .map((budget) => {
      const spentMinor = spentByCategory.get(budget.categoryId) ?? 0;
      const remainingMinor = budget.limitMinor - spentMinor;
      const percent =
        budget.limitMinor > 0 ? Math.round((spentMinor / budget.limitMinor) * 100) : 0;
      let status: BudgetStatus = 'ok';
      if (spentMinor > budget.limitMinor) {
        status = 'over';
      } else if (percent >= NEAR_LIMIT_PERCENT) {
        status = 'near';
      }
      return {
        budget,
        categoryName: categoryMap.get(budget.categoryId)?.name ?? 'Deleted category',
        spentMinor,
        remainingMinor,
        percent,
        status,
      };
    })
    .sort((a, b) => {
      // Surface over-budget and near-limit rows first, then highest share used.
      const rank = { over: 0, near: 1, ok: 2 };
      const rankDiff = rank[a.status] - rank[b.status];
      if (rankDiff !== 0) return rankDiff;
      return b.percent - a.percent || a.categoryName.localeCompare(b.categoryName);
    });
}

export function computeBudgetTotals(rows: BudgetProgress[]): BudgetTotals {
  let budgetedMinor = 0;
  let spentMinor = 0;
  let nearCount = 0;
  let overCount = 0;

  for (const row of rows) {
    budgetedMinor += row.budget.limitMinor;
    spentMinor += row.spentMinor;
    if (row.status === 'near') nearCount += 1;
    if (row.status === 'over') overCount += 1;
  }

  return {
    budgetedMinor,
    spentMinor,
    remainingMinor: budgetedMinor - spentMinor,
    percent: budgetedMinor > 0 ? Math.round((spentMinor / budgetedMinor) * 100) : 0,
    nearCount,
    overCount,
  };
}

/** The day of the month a bill belongs on. Bills from before this was stored use their next date. */
export function dueDayOf(
  rule: Pick<RecurringRule, 'frequency' | 'nextDueDate' | 'dueDay'>,
): number | undefined {
  if (rule.frequency === 'weekly') return undefined;
  const fromDate = Number(rule.nextDueDate.slice(8, 10));
  return rule.dueDay ?? (fromDate || undefined);
}

/**
 * Advances an ISO date (YYYY-MM-DD) by one recurrence step. Months too short for `dueDay` use their
 * last day, and the month after goes back to it: 31 Jan, 28 Feb, 31 Mar.
 */
export function advanceDueDate(
  isoDate: string,
  frequency: RecurringFrequency,
  dueDay?: number,
): string {
  const [y, m, dayInDate] = isoDate.split('-').map(Number);
  if (!y || !m || !dayInDate) return isoDate;
  const d = frequency === 'weekly' ? dayInDate : (dueDay ?? dayInDate);

  if (frequency === 'weekly') {
    const dt = new Date(y, m - 1, d + 7);
    return toLocalIsoDate(dt);
  }

  if (frequency === 'monthly') {
    const targetMonthIndex = m - 1 + 1;
    const targetYear = y + Math.floor(targetMonthIndex / 12);
    const targetMonth = ((targetMonthIndex % 12) + 12) % 12;
    const maxDay = new Date(targetYear, targetMonth + 1, 0).getDate();
    return toLocalIsoDate(new Date(targetYear, targetMonth, Math.min(d, maxDay)));
  }

  // yearly
  const targetYear = y + 1;
  const maxDay = new Date(targetYear, m, 0).getDate();
  return toLocalIsoDate(new Date(targetYear, m - 1, Math.min(d, maxDay)));
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  const utc1 = Date.UTC(y1, m1 - 1, d1);
  const utc2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((utc2 - utc1) / 86_400_000);
}

export type RecurringDueStatus = 'overdue' | 'due-today' | 'upcoming' | 'scheduled' | 'paused';

export interface RecurringStatusInfo {
  status: RecurringDueStatus;
  daysUntil: number;
  label: string;
}

export function classifyRecurringStatus(
  rule: RecurringRule,
  todayIso: string = toLocalIsoDate(),
): RecurringStatusInfo {
  if (!rule.active) {
    return { status: 'paused', daysUntil: 0, label: 'Paused' };
  }
  const daysUntil = diffDaysIso(todayIso, rule.nextDueDate);
  if (daysUntil < 0) {
    const overdueDays = Math.abs(daysUntil);
    return {
      status: 'overdue',
      daysUntil,
      label: `Overdue by ${overdueDays} ${overdueDays === 1 ? 'day' : 'days'}`,
    };
  }
  if (daysUntil === 0) {
    return { status: 'due-today', daysUntil: 0, label: 'Due today' };
  }
  if (daysUntil <= Math.max(0, rule.reminderDaysBefore)) {
    return {
      status: 'upcoming',
      daysUntil,
      label: `Due in ${daysUntil} ${daysUntil === 1 ? 'day' : 'days'}`,
    };
  }
  return {
    status: 'scheduled',
    daysUntil,
    label: `In ${daysUntil} days`,
  };
}

export function getDueRecurringRules(
  rules: RecurringRule[],
  todayIso: string = toLocalIsoDate(),
): Array<{ rule: RecurringRule; info: RecurringStatusInfo }> {
  return rules
    .map((rule) => ({ rule, info: classifyRecurringStatus(rule, todayIso) }))
    .filter(({ info }) => info.status === 'overdue' || info.status === 'due-today' || info.status === 'upcoming')
    .sort((a, b) => a.info.daysUntil - b.info.daysUntil || a.rule.title.localeCompare(b.rule.title));
}

/** When a bill comes round after the date it is waiting on now. */
export const nextDueDateAfter = (rule: RecurringRule): string =>
  advanceDueDate(rule.nextDueDate, rule.frequency, rule.dueDay);

/** Goals that follow an account or investment, with what is in it now as their saved amount. */
export function withFollowedAmounts(
  goals: SavingsGoal[],
  balances: Record<string, number>,
  holdings: Record<string, Pick<Holding, 'valueMinor'>>,
): SavingsGoal[] {
  return goals.map((goal) => {
    if (!goal.followsBalance) return goal;
    const minor = goal.investmentId
      ? holdings[goal.investmentId]?.valueMinor
      : balances[goal.accountId ?? ''];
    return { ...goal, savedMinor: Math.max(0, minor ?? 0) };
  });
}

/** Why a goal can't be kept there, because the same money would count for two goals. */
export function goalPlaceProblem(
  goals: SavingsGoal[],
  goal: Pick<SavingsGoal, 'accountId' | 'investmentId' | 'followsBalance'> & { id?: string },
): string {
  const clash = goals.find(
    (other) =>
      other.id !== goal.id &&
      ((goal.accountId && other.accountId === goal.accountId) ||
        (goal.investmentId && other.investmentId === goal.investmentId)) &&
      (goal.followsBalance || other.followsBalance),
  );
  if (!clash) return '';
  return clash.followsBalance
    ? `“${clash.name}” already counts everything in it.`
    : `“${clash.name}” is kept there too, so this goal can’t count everything in it.`;
}

export interface SafeToSpend {
  /** Last day of this month. */
  untilIso: string;
  balanceMinor: number;
  /** Bills due by then that take money out, counted once for every time they come round. */
  billsMinor: number;
  billCount: number;
  /** Entries already written down for later this month that take money out. */
  upcomingMinor: number;
  /** Goal savings that sit in one of the accounts. */
  goalsMinor: number;
  /** Negative when the balance doesn't cover the rest. */
  safeMinor: number;
}

/**
 * What is left of today's balance after everything already spoken for this month. Money still to
 * come in is left out on purpose, because it may be late.
 */
export function computeSafeToSpend(
  balanceMinor: number,
  recurring: RecurringRule[],
  transactions: Transaction[],
  goals: SavingsGoal[],
  todayIso: string,
): SafeToSpend {
  const [y, m] = todayIso.split('-').map(Number);
  const untilIso = toLocalIsoDate(new Date(y, m, 0));

  let billsMinor = 0;
  let billCount = 0;
  for (const rule of recurring) {
    if (!rule.active || rule.type !== 'expense') continue;
    let due = rule.nextDueDate;
    while (due <= untilIso) {
      billsMinor += rule.amountMinor;
      billCount += 1;
      const next = advanceDueDate(due, rule.frequency, rule.dueDay);
      if (next <= due) break;
      due = next;
    }
  }

  let upcomingMinor = 0;
  for (const tx of transactions) {
    if (tx.date <= todayIso || tx.date > untilIso || tx.type === 'transfer') continue;
    if (accountDirection(tx.type) < 0) upcomingMinor += tx.amountMinor;
  }

  const goalsMinor = goals.reduce((sum, g) => sum + (g.accountId ? g.savedMinor : 0), 0);
  return {
    untilIso,
    balanceMinor,
    billsMinor,
    billCount,
    upcomingMinor,
    goalsMinor,
    safeMinor: balanceMinor - billsMinor - upcomingMinor - goalsMinor,
  };
}

export interface GoalProgress {
  goal: SavingsGoal;
  percent: number;
  remainingMinor: number;
  completed: boolean;
  monthsRemaining: number | null;
  monthlyNeededMinor: number | null;
}

export function computeGoalProgress(
  goal: SavingsGoal,
  todayIso: string = toLocalIsoDate(),
): GoalProgress {
  const remainingMinor = Math.max(0, goal.targetMinor - goal.savedMinor);
  const completed = goal.targetMinor > 0 && goal.savedMinor >= goal.targetMinor;
  const percent =
    goal.targetMinor > 0
      ? Math.min(100, Math.round((goal.savedMinor / goal.targetMinor) * 100))
      : 0;

  let monthsRemaining: number | null = null;
  let monthlyNeededMinor: number | null = null;

  if (goal.targetDate && /^\d{4}-\d{2}-\d{2}$/.test(goal.targetDate) && remainingMinor > 0) {
    const days = diffDaysIso(todayIso, goal.targetDate);
    if (days > 0) {
      monthsRemaining = Math.max(1, Math.ceil(days / 30.4375));
      monthlyNeededMinor = Math.ceil(remainingMinor / monthsRemaining);
    } else {
      monthsRemaining = 0;
      monthlyNeededMinor = remainingMinor;
    }
  }

  return {
    goal,
    percent,
    remainingMinor,
    completed,
    monthsRemaining,
    monthlyNeededMinor,
  };
}
