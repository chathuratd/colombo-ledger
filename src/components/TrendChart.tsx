import { useLayoutEffect, useRef, useState } from 'react';
import { CURRENCIES, type CurrencyCode } from '../types';
import { formatMinor } from '../lib/money';
import type { MonthlySeriesPoint } from '../lib/reports';

const HEIGHT = 208;
const PAD_TOP = 12;
const PAD_BOTTOM = 28;
const PAD_LEFT = 44;
const BAR_GAP = 2;
const MAX_BAR = 22;
const LABEL_MIN_WIDTH = 34;

/** Rounds an axis maximum up to 1, 2, 2.5 or 5 times a power of ten. */
function niceCeiling(value: number): number {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((candidate) => value <= candidate * magnitude) ?? 10;
  return step * magnitude;
}

/** A bar with rounded top corners that sits flat on the baseline. */
function barPath(x: number, baseline: number, width: number, height: number): string {
  const r = Math.min(4, width / 2, height);
  const top = baseline - height;
  return `M${x} ${baseline}V${top + r}Q${x} ${top} ${x + r} ${top}H${x + width - r}Q${x + width} ${top} ${x + width} ${top + r}V${baseline}Z`;
}

/**
 * Income and spending bars per month. Drawn at the container's real pixel width, so labels
 * keep their size on a phone instead of shrinking with the picture.
 */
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
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    setWidth(container.clientWidth);
    const observer = new ResizeObserver(() => setWidth(container.clientWidth));
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const factor = 10 ** CURRENCIES[currency].decimals;
  const axisMax = niceCeiling(
    Math.max(...series.map((p) => Math.max(p.incomeMinor, p.expenseMinor))) / factor,
  );
  const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

  const baseline = HEIGHT - PAD_BOTTOM;
  const plotHeight = baseline - PAD_TOP;
  const groupWidth = Math.max(0, (width - PAD_LEFT) / series.length);
  const barWidth = Math.max(4, Math.min(MAX_BAR, (groupWidth - BAR_GAP) * 0.34));
  // Skip labels evenly when they would touch, counting back from the latest month.
  const labelEvery = Math.max(1, Math.ceil(LABEL_MIN_WIDTH / Math.max(1, groupWidth)));

  const barHeight = (minor: number) =>
    minor > 0 ? Math.max(3, (minor / factor / axisMax) * plotHeight) : 0;

  return (
    <div ref={containerRef} style={{ height: HEIGHT }}>
      {width > 0 && (
        <svg
          width={width}
          height={HEIGHT}
          role="group"
          aria-label="Income and spending by month. Choose a month to see its details."
          onMouseLeave={() => onHover(null)}
          className="block"
        >
          {[0, 0.5, 1].map((fraction) => {
            const y = baseline - plotHeight * fraction;
            return (
              <g key={fraction} aria-hidden="true">
                <line
                  x1={PAD_LEFT}
                  x2={width}
                  y1={y}
                  y2={y}
                  stroke={fraction === 0 ? 'var(--border-strong)' : 'var(--border-rule)'}
                />
                <text
                  x={PAD_LEFT - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="12"
                  fill="var(--text-muted)"
                  className="tabular-nums"
                >
                  {compact.format(axisMax * fraction)}
                </text>
              </g>
            );
          })}

          {series.map((point, index) => {
            const left = PAD_LEFT + groupWidth * index;
            const center = left + groupWidth / 2;
            const isSelected = point.monthKey === selectedMonth;
            const showLabel = (series.length - 1 - index) % labelEvery === 0;
            return (
              <g
                key={point.monthKey}
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
                aria-label={`${point.label}: income ${formatMinor(point.incomeMinor, currency)}, spent ${formatMinor(point.expenseMinor, currency)}`}
                className="chart-bar-group cursor-pointer"
                onMouseEnter={() => onHover(point.monthKey)}
                onClick={() => onSelect(point.monthKey)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect(point.monthKey);
                  }
                }}
              >
                {/* The whole column is the touch target, not just the bars. */}
                <rect
                  className="chart-bar-bg"
                  x={left + 1}
                  y={1}
                  width={Math.max(0, groupWidth - 2)}
                  height={HEIGHT - 2}
                  rx="8"
                  fill={point.monthKey === highlightedMonth ? 'var(--bg-subtle)' : 'transparent'}
                />
                {point.incomeMinor > 0 && (
                  <path
                    d={barPath(
                      center - barWidth - BAR_GAP / 2,
                      baseline,
                      barWidth,
                      barHeight(point.incomeMinor),
                    )}
                    fill="var(--chart-in)"
                  />
                )}
                {point.expenseMinor > 0 && (
                  <path
                    d={barPath(center + BAR_GAP / 2, baseline, barWidth, barHeight(point.expenseMinor))}
                    fill="var(--chart-out)"
                  />
                )}
                {showLabel && (
                  <text
                    x={center}
                    y={HEIGHT - 9}
                    textAnchor="middle"
                    fontSize="12"
                    fontWeight={isSelected ? 700 : 500}
                    fill={isSelected ? 'var(--text-primary)' : 'var(--text-muted)'}
                  >
                    {point.shortLabel}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}
