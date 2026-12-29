import { CURRENCIES, type CurrencyCode } from '../types';
import { formatMinor } from '../lib/money';
import type { MonthlySeriesPoint } from '../lib/reports';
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

const BAR_GAP = 2;
const MAX_BAR = 22;

/** A bar with rounded top corners that sits flat on the baseline. */
function barPath(x: number, baseline: number, width: number, height: number): string {
  const r = Math.min(4, width / 2, height);
  const top = baseline - height;
  return `M${x} ${baseline}V${top + r}Q${x} ${top} ${x + r} ${top}H${x + width - r}Q${x + width} ${top} ${x + width} ${top + r}V${baseline}Z`;
}

/** Income and spending bars per month. */
export function TrendChart({
  series,
  currency,
  selectedMonth,
  highlightedMonth,
  onSelect,
  onHover,
}: {
  series: MonthlySeriesPoint[];
  currency: CurrencyCode;
  selectedMonth: string;
  highlightedMonth: string;
  onSelect: (monthKey: string) => void;
  onHover: (monthKey: string | null) => void;
}) {
  const { ref, width } = useMeasuredWidth();
  const factor = 10 ** CURRENCIES[currency].decimals;
  const axisMax = niceCeiling(
    Math.max(...series.map((p) => Math.max(p.incomeMinor, p.expenseMinor))) / factor,
  );
  const plotHeight = CHART_BASELINE - CHART.padTop;
  const groupWidth = Math.max(0, (width - CHART.padLeft) / series.length);
  const barWidth = Math.max(4, Math.min(MAX_BAR, (groupWidth - BAR_GAP) * 0.34));
  const barHeight = (minor: number) =>
    minor > 0 ? Math.max(3, (minor / factor / axisMax) * plotHeight) : 0;

  return (
    <div ref={ref} style={{ height: CHART.height }}>
      {width > 0 && (
        <svg
          width={width}
          height={CHART.height}
          role="group"
          aria-label="Income and spending by month. Choose a month to see its details."
          onMouseLeave={() => onHover(null)}
          className="block"
        >
          {[0, 0.5, 1].map((fraction) => (
            <GridLine
              key={fraction}
              y={CHART_BASELINE - plotHeight * fraction}
              width={width}
              label={compactNumber.format(axisMax * fraction)}
              strong={fraction === 0}
            />
          ))}

          {series.map((point, index) => {
            const left = CHART.padLeft + groupWidth * index;
            const center = left + groupWidth / 2;
            const isSelected = point.monthKey === selectedMonth;
            return (
              <g
                key={point.monthKey}
                {...monthButtonProps(
                  `${point.label}: income ${formatMinor(point.incomeMinor, currency)}, spent ${formatMinor(point.expenseMinor, currency)}`,
                  isSelected,
                  () => onSelect(point.monthKey),
                  () => onHover(point.monthKey),
                )}
              >
                <ColumnBackground
                  left={left}
                  width={groupWidth}
                  isHighlighted={point.monthKey === highlightedMonth}
                />
                {point.incomeMinor > 0 && (
                  <path
                    d={barPath(
                      center - barWidth - BAR_GAP / 2,
                      CHART_BASELINE,
                      barWidth,
                      barHeight(point.incomeMinor),
                    )}
                    fill="var(--chart-in)"
                  />
                )}
                {point.expenseMinor > 0 && (
                  <path
                    d={barPath(center + BAR_GAP / 2, CHART_BASELINE, barWidth, barHeight(point.expenseMinor))}
                    fill="var(--chart-out)"
                  />
                )}
                {showsLabel(index, series.length, groupWidth) && (
                  <MonthLabel x={center} isSelected={isSelected}>
                    {point.shortLabel}
                  </MonthLabel>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}
