import type { Account, Category, CategoryKind, Transaction } from '../types';
import { formatMonthLabel, shiftMonthKey } from './dates';
import { accountDirection } from './ledger';

export interface CategoryBreakdownItem {
  categoryId: string;
  name: string;
  amountMinor: number;
  sharePercent: number;
  count: number;
}

export function computeCategoryBreakdown(
  transactions: Transaction[],
  categories: Category[],
  monthKey: string,
  kind: CategoryKind,
): CategoryBreakdownItem[] {
  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const buckets = new Map<string, { amountMinor: number; count: number }>();
  let totalMinor = 0;

  for (const tx of transactions) {
    if (tx.type !== kind) continue;
    if (!tx.date.startsWith(monthKey)) continue;
    const key = tx.categoryId ?? 'uncategorized';
    const existing = buckets.get(key) ?? { amountMinor: 0, count: 0 };
    existing.amountMinor += tx.amountMinor;
    existing.count += 1;
    buckets.set(key, existing);
    totalMinor += tx.amountMinor;
  }

  return Array.from(buckets.entries())
    .map(([categoryId, data]) => ({
      categoryId,
      name:
        categoryId === 'uncategorized'
          ? 'Uncategorized'
          : categoryMap.get(categoryId)?.name ?? 'Deleted category',
      amountMinor: data.amountMinor,
      sharePercent: totalMinor > 0 ? Math.round((data.amountMinor / totalMinor) * 100) : 0,
      count: data.count,
    }))
    .sort((a, b) => b.amountMinor - a.amountMinor || a.name.localeCompare(b.name));
}

export interface MonthComparison {
  /** YYYY-MM of the month compared with. */
  previousMonth: string;
  /** While the month is still running, only this many days of each month count. */
  throughDay: number | null;
  totalMinor: number;
  previousTotalMinor: number;
  /** Change since the previous month, by category id. */
  changeByCategory: Map<string, number>;
  /** False when there is nothing in the previous month to compare with. */
  hasPrevious: boolean;
}

/** This month against the one before. A month still running is compared up to the same day. */
export function computeMonthComparison(
  transactions: Transaction[],
  monthKey: string,
  kind: CategoryKind,
  todayIso: string,
): MonthComparison {
  const previousMonth = shiftMonthKey(monthKey, -1);
  const throughDay = todayIso.startsWith(monthKey) ? Number(todayIso.slice(8, 10)) : null;
  const changeByCategory = new Map<string, number>();
  let totalMinor = 0;
  let previousTotalMinor = 0;

  for (const tx of transactions) {
    if (tx.type !== kind) continue;
    const month = tx.date.slice(0, 7);
    if (month !== monthKey && month !== previousMonth) continue;
    if (throughDay !== null && Number(tx.date.slice(8, 10)) > throughDay) continue;
    const signed = month === monthKey ? tx.amountMinor : -tx.amountMinor;
    if (signed > 0) totalMinor += signed;
    else previousTotalMinor -= signed;
    const key = tx.categoryId ?? 'uncategorized';
    changeByCategory.set(key, (changeByCategory.get(key) ?? 0) + signed);
  }

  return {
    previousMonth,
    throughDay,
    totalMinor,
    previousTotalMinor,
    changeByCategory,
    hasPrevious: previousTotalMinor > 0,
  };
}

export interface MonthlySeriesPoint {
  monthKey: string;
  label: string;
  shortLabel: string;
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
  savingsRate: number | null;
}

function formatShortMonth(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  return new Intl.DateTimeFormat('en-US', { month: 'short' }).format(new Date(y, m - 1, 1));
}

export function computeMonthlySeries(
  transactions: Transaction[],
  endMonthKey: string,
  monthCount: number,
): MonthlySeriesPoint[] {
  const safeCount = Math.max(1, Math.min(24, Math.floor(monthCount)));
  const keys: string[] = [];
  for (let offset = safeCount - 1; offset >= 0; offset -= 1) {
    keys.push(shiftMonthKey(endMonthKey, -offset));
  }

  const totals = new Map<string, { incomeMinor: number; expenseMinor: number }>();
  for (const key of keys) {
    totals.set(key, { incomeMinor: 0, expenseMinor: 0 });
  }

  for (const tx of transactions) {
    const key = tx.date.slice(0, 7);
    const bucket = totals.get(key);
    if (!bucket) continue;
    if (tx.type === 'income') bucket.incomeMinor += tx.amountMinor;
    else if (tx.type === 'expense') bucket.expenseMinor += tx.amountMinor;
  }

  return keys.map((monthKey) => {
    const bucket = totals.get(monthKey)!;
    const netMinor = bucket.incomeMinor - bucket.expenseMinor;
    const savingsRate =
      bucket.incomeMinor > 0 ? Math.round((netMinor / bucket.incomeMinor) * 100) : null;
    return {
      monthKey,
      label: formatMonthLabel(monthKey),
      shortLabel: formatShortMonth(monthKey),
      incomeMinor: bucket.incomeMinor,
      expenseMinor: bucket.expenseMinor,
      netMinor,
      savingsRate,
    };
  });
}

export interface PeriodAverages {
  totalIncomeMinor: number;
  totalExpenseMinor: number;
  totalNetMinor: number;
  avgIncomeMinor: number;
  avgExpenseMinor: number;
  savingsRate: number | null;
}

export function computePeriodAverages(series: MonthlySeriesPoint[]): PeriodAverages {
  let totalIncomeMinor = 0;
  let totalExpenseMinor = 0;

  for (const point of series) {
    totalIncomeMinor += point.incomeMinor;
    totalExpenseMinor += point.expenseMinor;
  }

  const activeMonths = series.filter((p) => p.incomeMinor > 0 || p.expenseMinor > 0).length;
  const divisor = activeMonths > 0 ? activeMonths : 1;
  const totalNetMinor = totalIncomeMinor - totalExpenseMinor;

  return {
    totalIncomeMinor,
    totalExpenseMinor,
    totalNetMinor,
    avgIncomeMinor: Math.round(totalIncomeMinor / divisor),
    avgExpenseMinor: Math.round(totalExpenseMinor / divisor),
    savingsRate:
      totalIncomeMinor > 0 ? Math.round((totalNetMinor / totalIncomeMinor) * 100) : null,
  };
}

export interface AccountFlowRow {
  accountId: string;
  accountName: string;
  inflowMinor: number;
  outflowMinor: number;
  netMinor: number;
}

/** Money that went into and came out of investments in a month. */
export function computeTradeFlow(
  transactions: Transaction[],
  monthKey: string,
): { inMinor: number; outMinor: number } {
  const flow = { inMinor: 0, outMinor: 0 };
  for (const tx of transactions) {
    if (!tx.date.startsWith(monthKey)) continue;
    if (tx.type === 'buy') flow.inMinor += tx.amountMinor;
    else if (tx.type === 'sell') flow.outMinor += tx.amountMinor;
  }
  return flow;
}

export function computeAccountFlowSummary(
  transactions: Transaction[],
  accounts: Account[],
  monthKey: string,
): AccountFlowRow[] {
  const flows = new Map<string, { inflowMinor: number; outflowMinor: number }>();
  for (const acc of accounts) {
    flows.set(acc.id, { inflowMinor: 0, outflowMinor: 0 });
  }

  for (const tx of transactions) {
    if (!tx.date.startsWith(monthKey)) continue;
    const flow = flows.get(tx.accountId);
    if (flow) {
      if (accountDirection(tx.type) > 0) flow.inflowMinor += tx.amountMinor;
      else flow.outflowMinor += tx.amountMinor;
    }
    if (tx.type === 'transfer' && tx.toAccountId) {
      const to = flows.get(tx.toAccountId);
      if (to) to.inflowMinor += tx.amountMinor;
    }
  }

  return accounts.map((acc) => {
    const flow = flows.get(acc.id) ?? { inflowMinor: 0, outflowMinor: 0 };
    return {
      accountId: acc.id,
      accountName: acc.name,
      inflowMinor: flow.inflowMinor,
      outflowMinor: flow.outflowMinor,
      netMinor: flow.inflowMinor - flow.outflowMinor,
    };
  });
}
