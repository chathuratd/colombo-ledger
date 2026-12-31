import { useState } from 'react';
import { CURRENCIES, type CurrencyCode } from '../types';
import { formatMonthName, toMonthKey } from '../lib/dates';
import { formatMinor } from '../lib/money';
import type { WorthPoint } from '../lib/worth';
import {
  CHART,
  CHART_BASELINE,
  ColumnBackground,
  compactNumber,
  GridLine,
  monthButtonProps,
  MonthLabel,
  niceCeiling,
  showsLabel,
  useMeasuredWidth,
} from './chartParts';
import { card } from './ui';

interface Line {
  label: string;
  color: string;
  width: number;
  valueOf: (point: WorthPoint) => number;
}

/** The same figure as on Home, so what is owed on cards now is already off it. */
const ACCOUNTS: Line = { label: 'Net balance', color: 'var(--chart-accounts)', width: 2, valueOf: (p) => p.accountsMinor };
const INVESTMENTS: Line = {
  label: 'Investments',
  color: 'var(--chart-investments)',
  width: 2,
  valueOf: (p) => p.investmentsMinor,
};
/** Everything that is paid back over months or years. */
const LATER: Line = {
  label: 'Loans',
  color: 'var(--chart-loans)',
  width: 2,
  valueOf: (p) => p.loansMinor + p.installmentsMinor,
};
const TOTAL: Line = { label: 'Total', color: 'var(--text-primary)', width: 2.5, valueOf: (p) => p.totalMinor };

/** Round steps that cover every value. Starts at zero unless everything is far above it. */
function axisSteps(values: number[]): number[] {
  const max = Math.max(...values, 0);
  const min = Math.min(...values);
  const from = min > max * 0.6 ? min : Math.min(0, min);
  const step = niceCeiling((max - from) / 3 || Math.abs(max) / 10);
  const first = Math.floor(from / step);
  const last = Math.max(first + 1, Math.ceil(max / step));
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
}

function WorthChart({
  series,
  lines,
  currency,
  selectedMonth,
  highlightedMonth,
  onSelect,
  onHover,
}: {
  series: WorthPoint[];
  lines: Line[];
  currency: CurrencyCode;
  selectedMonth: string;
  highlightedMonth: string;
  onSelect: (monthKey: string) => void;
  onHover: (monthKey: string | null) => void;
}) {
  const { ref, width } = useMeasuredWidth();
  const factor = 10 ** CURRENCIES[currency].decimals;
  const steps = axisSteps(series.flatMap((p) => lines.map((line) => line.valueOf(p) / factor)));
  const [low, high] = [steps[0], steps[steps.length - 1]];
  const columnWidth = Math.max(0, (width - CHART.padLeft) / series.length);
  const xOf = (index: number) => CHART.padLeft + columnWidth * (index + 0.5);
  const yOf = (value: number) =>
    CHART_BASELINE - ((value - low) / (high - low)) * (CHART_BASELINE - CHART.padTop);
  const highlighted = series.findIndex((p) => p.monthKey === highlightedMonth);

  return (
    <div ref={ref} style={{ height: CHART.height }}>
      {width > 0 && (
        <svg
          width={width}
          height={CHART.height}
          role="group"
          aria-label="Total worth by month. Choose a month to see its details."
          onMouseLeave={() => onHover(null)}
          className="block"
        >
          {steps.map((step) => (
            <GridLine
              key={step}
              y={yOf(step)}
              width={width}
              label={compactNumber.format(step)}
              strong={step === 0 || (step === low && low > 0)}
            />
          ))}
          {series.map((point, index) => {
            const isSelected = point.monthKey === selectedMonth;
            return (
              <g
                key={point.monthKey}
                {...monthButtonProps(
                  `${point.label}: ${lines.map((l) => `${l.label.toLowerCase()} ${formatMinor(l.valueOf(point), currency)}`).join(', ')}`,
                  isSelected,
                  () => onSelect(point.monthKey),
                  () => onHover(point.monthKey),
                )}
              >
                <ColumnBackground
                  left={CHART.padLeft + columnWidth * index}
                  width={columnWidth}
                  isHighlighted={index === highlighted}
                />
                {showsLabel(index, series.length, columnWidth) && (
                  <MonthLabel x={xOf(index)} isSelected={isSelected}>
                    {point.shortLabel}
                  </MonthLabel>
                )}
              </g>
            );
          })}
          <g aria-hidden="true" className="pointer-events-none">
            {lines.map((line) => (
              <polyline
                key={line.label}
                points={series.map((p, i) => `${xOf(i)},${yOf(line.valueOf(p) / factor)}`).join(' ')}
                fill="none"
                stroke={line.color}
                strokeWidth={line.width}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
            {highlighted >= 0 &&
              lines.map((line) => (
                <circle
                  key={line.label}
                  cx={xOf(highlighted)}
                  cy={yOf(line.valueOf(series[highlighted]) / factor)}
                  r="4.5"
                  fill={line.color}
                  stroke="var(--bg-sheet)"
                  strokeWidth="2"
                />
              ))}
          </g>
        </svg>
      )}
    </div>
  );
}

/** What accounts, investments and loans came to together, month by month, and why it changed. */
export function WorthSection({
  series,
  hasInvestments,
  currency,
  selectedMonth,
  onSelect,
}: {
  /** At least one month. */
  series: WorthPoint[];
  hasInvestments: boolean;
  currency: CurrencyCode;
  selectedMonth: string;
  onSelect: (monthKey: string) => void;
}) {
  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);
  const [showTable, setShowTable] = useState(false);
  const active =
    series.find((p) => p.monthKey === hoveredMonth) ??
    series.find((p) => p.monthKey === selectedMonth) ??
    series[series.length - 1];
  const { change } = active;
  const isRunning = active.monthKey === toMonthKey();
  const hasLoans = series.some((p) => p.loansMinor !== 0);
  const hasInstallments = series.some((p) => p.installmentsMinor !== 0);
  const later = {
    ...LATER,
    label: !hasInstallments ? 'Loans' : hasLoans ? 'Loans and installments' : 'Later installments',
  };
  const parts = [
    ACCOUNTS,
    ...(hasInvestments ? [INVESTMENTS] : []),
    ...(hasLoans || hasInstallments ? [later] : []),
  ];
  // With accounts alone, the total would be the same line. It comes last, to be drawn on top.
  const lines = parts.length > 1 ? [...parts, TOTAL] : [TOTAL];
  const factor = 10 ** CURRENCIES[currency].decimals;

  const plain = (minor: number, showSign = false) =>
    formatMinor(minor, currency, { hideCurrency: true, showSign });
  const rounded = (minor: number) =>
    formatMinor(Math.round(minor / factor) * factor, currency, { hideCurrency: true, omitDecimalsIfWhole: true });
  const tone = (minor: number) => (minor > 0 ? 'text-income' : minor < 0 ? 'text-expense' : 'text-ink');

  const reasons = [
    { label: 'Income less spending', minor: change.leftOverMinor, isShown: true },
    { label: 'Lent, borrowed or paid back', minor: change.owedMinor, isShown: change.owedMinor !== 0 },
    { label: 'Investments going up or down', minor: change.investmentsMinor, isShown: hasInvestments },
  ].filter((reason) => reason.isShown);

  return (
    <section aria-labelledby="worth-heading" className={`${card} p-4 sm:p-5 space-y-4`}>
      <h2 id="worth-heading" className="font-display text-xl font-medium text-ink">
        Total worth
      </h2>

      {/* Doubles as the legend: the swatches name the lines. */}
      <div aria-live="polite" className="space-y-1.5">
        <p className="text-[15px] font-semibold text-ink">
          {isRunning ? `${active.label}, so far` : `End of ${active.label}`}
        </p>
        <dl className="grid grid-cols-2 sm:flex gap-x-4 gap-y-1.5 sm:gap-x-8">
          {[TOTAL, ...lines.slice(0, -1)].map((line) => (
            <div key={line.label} className="min-w-0 max-sm:first:col-span-2 max-sm:last:even:col-span-2">
              <dt className="text-[13px] text-ink-muted inline-flex items-center gap-1.5">
                <span
                  className="w-3.5 h-[3px] rounded-full"
                  style={{ backgroundColor: line.color }}
                  aria-hidden="true"
                />
                {line.label}
              </dt>
              <dd className="tabular-amount text-[15px] font-semibold text-ink break-words">
                {plain(line.valueOf(active))}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      {series.length < 2 ? (
        <p className="text-sm text-ink bg-subtle p-3.5 rounded-2xl leading-relaxed">
          The chart starts next month, when there are two months to compare.
        </p>
      ) : showTable ? (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <caption className="sr-only">Total worth by month, in {currency}, rounded</caption>
            <thead className="text-ink-muted">
              <tr className="border-b border-rule">
                <th scope="col" className="py-2 pr-1.5 text-left font-semibold">
                  Month
                </th>
                {lines.map((line) => (
                  <th key={line.label} scope="col" className="py-2 pl-1.5 text-right font-semibold">
                    {line.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {series.map((point) => (
                <tr key={point.monthKey}>
                  <th scope="row" className="py-2 pr-1.5 text-left font-medium text-ink whitespace-nowrap">
                    {point.shortLabel} {point.monthKey.slice(0, 4)}
                  </th>
                  {lines.map((line) => (
                    <td key={line.label} className="py-2 pl-1.5 text-right tabular-amount text-ink">
                      {rounded(line.valueOf(point))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <WorthChart
          series={series}
          lines={lines}
          currency={currency}
          selectedMonth={selectedMonth}
          highlightedMonth={active.monthKey}
          onSelect={onSelect}
          onHover={setHoveredMonth}
        />
      )}

      {series.length > 1 && (
        <button
          type="button"
          onClick={() => setShowTable((shown) => !shown)}
          className="min-h-11 -my-2 -ml-3 px-3 rounded-full text-[13px] font-semibold text-accent hover:bg-accent-soft transition-colors"
        >
          {showTable ? 'Show chart' : 'Show as table'}
        </button>
      )}

      <div className="pt-3 border-t border-rule">
        <h3 className="flex flex-wrap items-baseline justify-between gap-x-3 text-[15px] font-semibold text-ink">
          <span>
            {change.totalMinor === 0 ? 'No change' : change.totalMinor > 0 ? 'Up' : 'Down'} in{' '}
            {formatMonthName(active.monthKey)}
            {isRunning ? ' so far' : ''}
          </span>
          <span className={`tabular-amount ${tone(change.totalMinor)}`}>
            {plain(change.totalMinor, change.totalMinor > 0)}
          </span>
        </h3>
        <dl className="mt-1 space-y-1">
          {reasons.map((reason) => (
            <div key={reason.label} className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13px]">
              <dt className="text-ink-muted">{reason.label}</dt>
              <dd className="tabular-amount font-medium text-ink ml-auto">
                {plain(reason.minor, reason.minor > 0)}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      {hasInvestments && (
        <p className="text-[13px] text-ink-muted leading-snug">
          Investments are counted at the latest price or value you had entered by then.
        </p>
      )}
    </section>
  );
}
