import {
  AlertTriangle,
  Coins,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Tag,
  Trash2,
} from 'lucide-react';
import {
  INVESTMENT_KIND_LABELS,
  tracksUnits,
  type CurrencyCode,
  type Investment,
  type TradeType,
} from '../types';
import { formatDateWithYear } from '../lib/dates';
import { depositInfo, maturityText } from '../lib/fixedDeposits';
import type { Holding } from '../lib/investments';
import { tradeLabels } from '../lib/investmentText';
import { formatMinor } from '../lib/money';
import { GainText, InvestmentBadge } from './InvestmentParts';
import { RowActions, type RowAction } from './RowActions';

export interface InvestmentHandlers {
  onEditInvestment: (investment: Investment) => void;
  onDeleteInvestment: (investment: Investment) => void;
  onTrade: (type: TradeType, investment?: Investment) => void;
  onAddIncome: (investment: Investment) => void;
  onUpdatePrices: (holdings: Holding[]) => void;
  onEndDeposit: (holding: Holding) => void;
  /** Opens its details. */
  onOpenInvestment: (holding: Holding) => void;
}

const line = 'block text-[13px] text-ink-muted leading-snug';

/** When a deposit matures, or the interest that is waiting. */
function DepositLine({ holding }: { holding: Holding }) {
  const info = depositInfo(holding);
  if (info.next?.kind === 'interest' && info.next.isDue) {
    return (
      <span className={`${line} !text-warning font-medium`}>
        Interest from {formatDateWithYear(info.next.date)} to confirm
      </span>
    );
  }
  const needsYou = info.phase === 'soon' || info.phase === 'matured';
  const maturity = maturityText(info);
  return maturity ? (
    <span className={`${line} ${needsYou ? '!text-warning font-medium' : ''}`}>{maturity}</span>
  ) : null;
}

/** One investment in a list: what it is worth. Everything else is a tap away, in its details. */
export function InvestmentRow({
  holding,
  institutionName,
  currency,
  canTrade,
  handlers,
}: {
  holding: Holding;
  institutionName?: string;
  currency: CurrencyCode;
  /** False until there is an account the money can come from. */
  canTrade: boolean;
  handlers: InvestmentHandlers;
}) {
  const { investment, held } = holding;
  const isDeposit = investment.kind === 'fixed_deposit';
  const labels = tradeLabels(investment.kind);
  // A deposit usually makes its money as interest paid out, not as a gain.
  const madeMinor = holding.realizedMinor + holding.incomeMinor;

  const actions: RowAction[] = [];
  if (isDeposit && held && canTrade) {
    actions.push({ label: 'Renew or close', icon: RefreshCw, onSelect: () => handlers.onEndDeposit(holding) });
  }
  if (canTrade) {
    actions.push({
      label: labels.buy === 'Buy' ? 'Buy' : 'Put money in',
      icon: Plus,
      onSelect: () => handlers.onTrade('buy', investment),
    });
    if (held) {
      actions.push({
        label: labels.sell === 'Sell' ? 'Sell' : 'Take money out',
        icon: Minus,
        onSelect: () => handlers.onTrade('sell', investment),
      });
    }
    actions.push({
      label: 'Add dividend or interest',
      icon: Coins,
      onSelect: () => handlers.onAddIncome(investment),
    });
  }
  // A deposit is worth what is in it, so there's nothing to look up.
  if (held && !isDeposit) {
    actions.push({
      label: tracksUnits(investment.kind) ? 'Update price' : 'Update value',
      icon: Tag,
      onSelect: () => handlers.onUpdatePrices([holding]),
    });
  }
  actions.push({ label: 'Edit', icon: Pencil, onSelect: () => handlers.onEditInvestment(investment) });
  if (holding.entryCount === 0) {
    actions.push({
      label: 'Delete',
      icon: Trash2,
      onSelect: () => handlers.onDeleteInvestment(investment),
      danger: true,
    });
  }

  return (
    <li className="flex items-center pr-1">
      <button
        type="button"
        onClick={() => handlers.onOpenInvestment(holding)}
        className="flex-1 min-w-0 pl-4 pr-2 py-3.5 flex items-start gap-3 text-left hover:bg-subtle/60 active:bg-subtle transition-colors"
      >
        <InvestmentBadge kind={investment.kind} />
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="flex flex-col sm:flex-row sm:items-baseline justify-between sm:gap-3">
            <span className="text-[15px] font-semibold text-ink leading-snug break-words">
              {investment.name}
            </span>
            {held && (
              <span className="tabular-amount text-[15px] font-semibold text-ink shrink-0">
                {formatMinor(holding.valueMinor, currency, { hideCurrency: true })}
              </span>
            )}
          </span>
          {held && (!isDeposit || holding.gainMinor !== 0) && (
            <GainText gainMinor={holding.gainMinor} costMinor={holding.costMinor} currency={currency} />
          )}
          <span className={line}>
            {[INVESTMENT_KIND_LABELS[investment.kind], institutionName].filter(Boolean).join(' · ')}
          </span>
          {held && isDeposit && <DepositLine holding={holding} />}
          {!held && madeMinor !== 0 && (
            <span className={line}>
              Made{' '}
              <span className="tabular-nums">{formatMinor(madeMinor, currency, { hideCurrency: true })}</span>{' '}
              in total
            </span>
          )}
          {holding.oversold && (
            <span className="mt-1 flex items-start gap-1.5 text-[13px] font-medium text-warning leading-snug">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
              More units were sold than you had. Check the opening balance, or add the missing purchase.
            </span>
          )}
        </span>
      </button>
      <RowActions subject={investment.name} actions={actions} alwaysMenu />
    </li>
  );
}
