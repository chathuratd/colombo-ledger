import { ArrowDown, ArrowUp, ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import type {
  Account,
  Category,
  CategoryKind,
  CurrencyCode,
  InstallmentPlan,
  Investment,
  InvestmentValue,
  Transaction,
} from '../types';
import {
  formatMonthLabel,
  formatMonthName,
  shiftMonthKey,
  toLocalIsoDate,
  toMonthKey,
} from '../lib/dates';
import { formatMinor } from '../lib/money';
import {
  computeAccountFlowSummary,
  computeCategoryBreakdown,
  computeMonthComparison,
  computeMonthlySeries,
  computePeriodAverages,
  computeTradeFlow,
} from '../lib/reports';
import { computeWorthSeries } from '../lib/worth';
import { EmptyState } from './FeedbackStates';
import { TrendChart } from './TrendChart';
import { WorthSection } from './WorthSection';
import { card, MonthSwitcher, PageHeading, pageClass, ProgressBar, Segmented } from './ui';

type RangeMonths = 3 | 6 | 12;

const netTone = (minor: number) =>
  minor > 0 ? 'text-income' : minor < 0 ? 'text-expense' : 'text-ink';

/** "1,200.00 more", with an arrow. Plain ink, because spending more isn't always bad news. */
function Change({ minor, currency }: { minor: number; currency: CurrencyCode }) {
  if (minor === 0) return <span>No change</span>;
  const Icon = minor > 0 ? ArrowUp : ArrowDown;
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>
        <span className="tabular-nums">
          {formatMinor(Math.abs(minor), currency, { hideCurrency: true })}
        </span>{' '}
        {minor > 0 ? 'more' : 'less'}
      </span>
    </span>
  );
}

export function ReportsView({
  accounts,
  categories,
  transactions,
  investments,
  investmentValues,
  installmentPlans,
  currency,
  selectedMonth,
  onMonthChange,
  onFilterByCategory,
}: {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  investments: Investment[];
  /** Their prices and values over time. */
  investmentValues: InvestmentValue[];
  installmentPlans: InstallmentPlan[];
  currency: CurrencyCode;
  selectedMonth: string;
  onMonthChange: (month: string) => void;
  onFilterByCategory: (categoryId: string, month: string) => void;
}) {
  const [range, setRange] = useState<RangeMonths>(6);
  const [breakdownKind, setBreakdownKind] = useState<CategoryKind>('expense');
  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);
  const [showTable, setShowTable] = useState(false);

  // End at the current month so choosing a bar never slides the chart away from the finger.
  // Months outside that window become the last bar instead.
  const currentMonth = toMonthKey();
  const isInWindow =
    selectedMonth <= currentMonth && selectedMonth > shiftMonthKey(currentMonth, -range);
  const endMonthKey = isInWindow ? currentMonth : selectedMonth;
  const series = computeMonthlySeries(transactions, endMonthKey, range);
  const todayIso = toLocalIsoDate();
  const worth = useMemo(
    () =>
      computeWorthSeries({
        accounts,
        investments,
        values: investmentValues,
        transactions,
        installmentPlans,
        currency,
        endMonthKey,
        monthCount: range,
        todayIso,
      }),
    [accounts, investments, investmentValues, transactions, installmentPlans, currency, endMonthKey, range, todayIso],
  );
  const averages = computePeriodAverages(series);
  const breakdown = computeCategoryBreakdown(transactions, categories, selectedMonth, breakdownKind);
  const comparison = computeMonthComparison(
    transactions,
    selectedMonth,
    breakdownKind,
    todayIso,
  );
  const comparedTo =
    comparison.throughDay === null
      ? formatMonthName(comparison.previousMonth)
      : `the first ${comparison.throughDay} days of ${formatMonthName(comparison.previousMonth)}`;
  const tradeFlow = computeTradeFlow(transactions, selectedMonth);
  const accountFlows = computeAccountFlowSummary(transactions, accounts, selectedMonth);

  const activePoint =
    series.find((p) => p.monthKey === hoveredMonth) ??
    series.find((p) => p.monthKey === selectedMonth) ??
    series[series.length - 1];

  const plain = (minor: number, showSign = false) =>
    formatMinor(minor, currency, { hideCurrency: true, showSign });

  if (transactions.length === 0) {
    return (
      <div className={`${pageClass} max-w-[860px]`}>
        <PageHeading title="Reports" />
        <EmptyState
          title="Nothing to report yet"
          description="Add some expenses or income to see spending by category and month by month."
        />
      </div>
    );
  }

  return (
    <div className={`${pageClass} max-w-[860px]`}>
      <PageHeading
        title="Reports"
        description="Money in and out, what you’re worth, and where it went."
      />

      <section aria-labelledby="trend-heading" className={`${card} p-4 sm:p-5 space-y-4`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 id="trend-heading" className="font-display text-xl font-medium text-ink">
            Money in and out
          </h2>
          <Segmented
            label="Months shown"
            options={([3, 6, 12] as RangeMonths[]).map((months) => ({
              value: months,
              label: `${months} months`,
            }))}
            value={range}
            onChange={setRange}
            className="sm:w-80"
          />
        </div>

        {/* Doubles as the legend: the swatches name the bar colours. */}
        <div aria-live="polite" className="space-y-1.5">
          <p className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-[15px] font-semibold text-ink">{activePoint.label}</span>
            <span className="text-[13px] text-ink-muted">
              Left over{' '}
              <span className={`tabular-nums font-semibold ${netTone(activePoint.netMinor)}`}>
                {plain(activePoint.netMinor, activePoint.netMinor > 0)}
              </span>
            </span>
          </p>
          <dl className="grid grid-cols-2 sm:flex gap-x-4 sm:gap-x-8">
            <div>
              <dt className="text-[13px] text-ink-muted inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-[3px] bg-chart-in" aria-hidden="true" />
                Income
              </dt>
              <dd className="tabular-amount text-[15px] font-semibold text-ink">
                {plain(activePoint.incomeMinor)}
              </dd>
            </div>
            <div>
              <dt className="text-[13px] text-ink-muted inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-[3px] bg-chart-out" aria-hidden="true" />
                Spent
              </dt>
              <dd className="tabular-amount text-[15px] font-semibold text-ink">
                {plain(activePoint.expenseMinor)}
              </dd>
            </div>
          </dl>
        </div>

        {showTable ? (
          <table className="w-full text-[13px]">
            <caption className="sr-only">Income and spending by month, in {currency}</caption>
            <thead className="text-ink-muted">
              <tr className="border-b border-rule">
                <th scope="col" className="py-2 pr-2 text-left font-semibold">
                  Month
                </th>
                <th scope="col" className="py-2 px-2 text-right font-semibold">
                  Income
                </th>
                <th scope="col" className="py-2 pl-2 text-right font-semibold">
                  Spent
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {series.map((point) => (
                <tr key={point.monthKey}>
                  <th scope="row" className="py-2 pr-2 text-left font-medium text-ink whitespace-nowrap">
                    {point.shortLabel} {point.monthKey.slice(0, 4)}
                  </th>
                  <td className="py-2 px-2 text-right tabular-amount text-ink">{plain(point.incomeMinor)}</td>
                  <td className="py-2 pl-2 text-right tabular-amount text-ink">{plain(point.expenseMinor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <TrendChart
            series={series}
            currency={currency}
            selectedMonth={selectedMonth}
            highlightedMonth={activePoint.monthKey}
            onSelect={onMonthChange}
            onHover={setHoveredMonth}
          />
        )}

        <button
          type="button"
          onClick={() => setShowTable((shown) => !shown)}
          className="min-h-11 -my-2 -ml-3 px-3 rounded-full text-[13px] font-semibold text-accent hover:bg-accent-soft transition-colors"
        >
          {showTable ? 'Show chart' : 'Show as table'}
        </button>
      </section>

      <section aria-labelledby="averages-heading" className={`${card} p-4 sm:p-5 space-y-3`}>
        <h2 id="averages-heading" className="text-base font-semibold text-ink">
          Over these {range} months
        </h2>
        <dl className="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-3.5">
          {[
            { label: 'Average income', value: plain(averages.avgIncomeMinor), tone: 'text-ink' },
            { label: 'Average spent', value: plain(averages.avgExpenseMinor), tone: 'text-ink' },
            {
              label: 'Total left over',
              value: plain(averages.totalNetMinor, averages.totalNetMinor > 0),
              tone: netTone(averages.totalNetMinor),
            },
            {
              label: 'Savings rate',
              value: averages.savingsRate === null ? 'No income' : `${averages.savingsRate}%`,
              tone: 'text-ink',
            },
          ].map((item) => (
            <div key={item.label} className="min-w-0">
              <dt className="text-[13px] text-ink-muted">{item.label}</dt>
              <dd className={`tabular-amount text-[17px] font-semibold break-words ${item.tone}`}>
                {item.value}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {worth.length > 0 && (
        <WorthSection
          series={worth}
          hasInvestments={investments.length > 0}
          currency={currency}
          selectedMonth={selectedMonth}
          onSelect={onMonthChange}
        />
      )}

      <section aria-label="Month details" className={`${card} overflow-hidden`}>
        <div className="p-4 sm:p-5 pb-3 space-y-2">
          <div className="-mt-2">
            <MonthSwitcher month={selectedMonth} onChange={onMonthChange} />
          </div>
          <Segmented
            label="Category breakdown"
            options={[
              { value: 'expense' as CategoryKind, label: 'Spending' },
              { value: 'income' as CategoryKind, label: 'Income' },
            ]}
            value={breakdownKind}
            onChange={setBreakdownKind}
            className="sm:max-w-xs"
          />
          {comparison.hasPrevious ? (
            <p className="pt-1 text-sm text-ink-secondary flex flex-wrap items-baseline gap-x-1.5">
              <span className="font-semibold text-ink">
                <Change
                  minor={comparison.totalMinor - comparison.previousTotalMinor}
                  currency={currency}
                />
              </span>
              <span>
                {comparison.totalMinor === comparison.previousTotalMinor ? 'from' : 'than'}{' '}
                {comparedTo}
              </span>
            </p>
          ) : (
            <p className="pt-1 text-[13px] text-ink-muted">
              No {breakdownKind === 'expense' ? 'spending' : 'income'} in {comparedTo} to compare with.
            </p>
          )}
        </div>

        {breakdown.length === 0 ? (
          <p className="px-4 sm:px-5 pb-5 text-sm text-ink-muted">
            No {breakdownKind === 'expense' ? 'spending' : 'income'} in {formatMonthLabel(selectedMonth)}.
          </p>
        ) : (
          <ul className="divide-y divide-rule border-t border-rule">
            {breakdown.map((item) => {
              const canFilter = item.categoryId !== 'uncategorized';
              const content = (
                <>
                  <span className="min-w-0 flex-1 space-y-1.5">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="text-[15px] font-medium text-ink">{item.name}</span>
                      <span className="tabular-amount text-[15px] font-semibold text-ink">
                        {plain(item.amountMinor)}
                      </span>
                    </span>
                    <ProgressBar percent={Math.max(2, item.sharePercent)} />
                    <span className="flex flex-wrap justify-between gap-x-3 text-[13px] text-ink-muted">
                      <span>
                        {item.sharePercent}% · {item.count} {item.count === 1 ? 'entry' : 'entries'}
                      </span>
                      {comparison.hasPrevious && (
                        <Change
                          minor={comparison.changeByCategory.get(item.categoryId) ?? 0}
                          currency={currency}
                        />
                      )}
                    </span>
                  </span>
                  {canFilter && (
                    <ChevronRight className="w-[18px] h-[18px] shrink-0 text-ink-muted" aria-hidden="true" />
                  )}
                </>
              );
              const rowClass = 'w-full px-4 sm:px-5 py-3 flex items-center gap-3 text-left';
              return (
                <li key={item.categoryId}>
                  {canFilter ? (
                    <button
                      type="button"
                      onClick={() => onFilterByCategory(item.categoryId, selectedMonth)}
                      className={`${rowClass} hover:bg-subtle/60 active:bg-subtle transition-colors`}
                    >
                      {content}
                    </button>
                  ) : (
                    <div className={rowClass}>{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {tradeFlow.inMinor + tradeFlow.outMinor > 0 && (
        <section aria-labelledby="trade-flow-heading">
          <h2 id="trade-flow-heading" className="font-display text-xl font-medium text-ink pl-1">
            Investments
          </h2>
          <p className="pl-1 mb-2.5 text-[13px] text-ink-muted">
            {formatMonthLabel(selectedMonth)}, not counted as spending or income
          </p>
          <dl className={`${card} px-4 sm:px-5 py-3 grid grid-cols-2 gap-4`}>
            {[
              { label: 'Put in', value: tradeFlow.inMinor },
              { label: 'Taken out', value: tradeFlow.outMinor },
            ].map((item) => (
              <div key={item.label} className="min-w-0">
                <dt className="text-[13px] text-ink-muted">{item.label}</dt>
                <dd className="tabular-amount text-[15px] font-semibold text-ink break-words">
                  {plain(item.value)}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {accountFlows.length > 0 && (
        <section aria-labelledby="account-flow-heading">
          <h2 id="account-flow-heading" className="font-display text-xl font-medium text-ink pl-1">
            By account
          </h2>
          <p className="pl-1 mb-2.5 text-[13px] text-ink-muted">
            {formatMonthLabel(selectedMonth)}, including transfers and investments
          </p>
          <ul className={`${card} divide-y divide-rule`}>
            {accountFlows.map((flow) => (
              <li key={flow.accountId} className="px-4 sm:px-5 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="text-[15px] font-medium text-ink">{flow.accountName}</span>
                  <span className={`tabular-amount text-[15px] font-semibold ${netTone(flow.netMinor)}`}>
                    {plain(flow.netMinor, flow.netMinor > 0)}
                  </span>
                </div>
                <p className="text-[13px] text-ink-muted flex flex-wrap gap-x-4">
                  <span>
                    In <span className="tabular-nums">{plain(flow.inflowMinor)}</span>
                  </span>
                  <span>
                    Out <span className="tabular-nums">{plain(flow.outflowMinor)}</span>
                  </span>
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
