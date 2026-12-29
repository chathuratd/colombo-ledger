import { useLayoutEffect, useRef, useState } from 'react';

/** Shared by the month-by-month charts, so they line up when one is under the other. */
export const CHART = { height: 208, padTop: 12, padBottom: 28, padLeft: 44 };
export const CHART_BASELINE = CHART.height - CHART.padBottom;

const LABEL_MIN_WIDTH = 34;

/** 1, 2, 2.5 or 5 times a power of ten, and at least `value`. */
export function niceCeiling(value: number): number {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((candidate) => value <= candidate * magnitude) ?? 10;
  return step * magnitude;
}

export const compactNumber = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

/**
 * The container's real pixel width. Charts are drawn at that size, so labels keep theirs on a phone
 * instead of shrinking with the picture.
 */
export function useMeasuredWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const container = ref.current;
    if (!container) return;
    setWidth(container.clientWidth);
    const observer = new ResizeObserver(() => setWidth(container.clientWidth));
    observer.observe(container);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

export function GridLine({ y, width, label, strong }: { y: number; width: number; label: string; strong: boolean }) {
  return (
    <g aria-hidden="true">
      <line
        x1={CHART.padLeft}
        x2={width}
        y1={y}
        y2={y}
        stroke={strong ? 'var(--border-strong)' : 'var(--border-rule)'}
      />
      <text
        x={CHART.padLeft - 8}
        y={y + 4}
        textAnchor="end"
        fontSize="12"
        fill="var(--text-muted)"
        className="tabular-nums"
      >
        {label}
      </text>
    </g>
  );
}

/** Month names under the columns, evenly skipped when they would touch, counting back from the last. */
export const showsLabel = (index: number, count: number, columnWidth: number) =>
  (count - 1 - index) % Math.max(1, Math.ceil(LABEL_MIN_WIDTH / Math.max(1, columnWidth))) === 0;

export function MonthLabel({ x, isSelected, children }: { x: number; isSelected: boolean; children: string }) {
  return (
    <text
      x={x}
      y={CHART.height - 9}
      textAnchor="middle"
      fontSize="12"
      fontWeight={isSelected ? 700 : 500}
      fill={isSelected ? 'var(--text-primary)' : 'var(--text-muted)'}
    >
      {children}
    </text>
  );
}

/** What makes a month's whole column a button. The marks go inside it. */
export const monthButtonProps = (label: string, isSelected: boolean, onSelect: () => void, onHover: () => void) => ({
  role: 'button',
  tabIndex: 0,
  'aria-pressed': isSelected,
  'aria-label': label,
  className: 'chart-bar-group cursor-pointer',
  onMouseEnter: onHover,
  onClick: onSelect,
  onKeyDown: (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect();
    }
  },
});

/** The touch target, and the shading behind the highlighted month. */
export function ColumnBackground({ left, width, isHighlighted }: { left: number; width: number; isHighlighted: boolean }) {
  return (
    <rect
      className="chart-bar-bg"
      x={left + 1}
      y={1}
      width={Math.max(0, width - 2)}
      height={CHART.height - 2}
      rx="8"
      fill={isHighlighted ? 'var(--bg-subtle)' : 'transparent'}
    />
  );
}
