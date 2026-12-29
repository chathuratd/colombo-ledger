import {
  ChartCandlestick,
  ChartPie,
  Gem,
  TrendingDown,
  TrendingUp,
  Vault,
  type LucideIcon,
} from 'lucide-react';
import type { CurrencyCode, InvestmentKind } from '../types';
import { gainPercent } from '../lib/investments';
import { formatMinor } from '../lib/money';

const KIND_ICONS: Record<InvestmentKind, LucideIcon> = {
  unit_trust: ChartPie,
  stock: ChartCandlestick,
  fixed_deposit: Vault,
  other: Gem,
};

export function InvestmentBadge({ kind, className = 'size-10' }: { kind: InvestmentKind; className?: string }) {
  const Icon = KIND_ICONS[kind];
  return (
    <span
      className={`rounded-xl shrink-0 inline-flex items-center justify-center bg-accent-soft text-accent ${className}`}
    >
      <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
    </span>
  );
}

/** "+4,800.00 (4.8%)" with an arrow, so color is never the only sign of which way it went. */
export function GainText({
  gainMinor,
  costMinor,
  currency,
  className = 'text-[13px]',
}: {
  gainMinor: number;
  costMinor: number;
  currency: CurrencyCode;
  className?: string;
}) {
  if (gainMinor === 0) return <span className={`text-ink-muted ${className}`}>No gain or loss</span>;
  const isGain = gainMinor > 0;
  const Icon = isGain ? TrendingUp : TrendingDown;
  const percent = gainPercent(gainMinor, costMinor);
  return (
    <span
      className={`inline-flex items-center gap-1 font-medium ${isGain ? 'text-income' : 'text-expense'} ${className}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span className="sr-only">{isGain ? 'Gain' : 'Loss'} </span>
      <span className="tabular-nums">
        {formatMinor(gainMinor, currency, { showSign: true, hideCurrency: true })}
        {percent !== null && ` (${Math.abs(percent)}%)`}
      </span>
    </span>
  );
}
