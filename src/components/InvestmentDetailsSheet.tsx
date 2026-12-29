import { AlertTriangle, Coins, Minus, Pencil, Plus, Tag } from 'lucide-react';
import { INVESTMENT_KIND_LABELS, tracksUnits, type Transaction } from '../types';
import { formatDateWithYear } from '../lib/dates';
import { averageCostE4, type Holding } from '../lib/investments';
import { describeEntry, describeOpening, tradeLabels } from '../lib/investmentText';
import { formatMinor } from '../lib/money';
import { formatUnitPrice, formatUnits } from '../lib/units';
import { DetailActions, DetailRow, RecentEntries, useLeaveFor, type DetailAction } from './DetailParts';
import { GainText, InvestmentBadge } from './InvestmentParts';
import type { InvestmentHandlers } from './InvestmentRow';
import type { PlanSheetProps } from './PlanSheets';
import { Sheet } from './Sheet';
import { btnPrimary, btnSecondary } from './ui';

/** Everything about one unit trust, share or other investment. Deposits have their own. */
export function InvestmentDetailsSheet({
  open,
  onClose,
  currency,
  holding,
  bankName,
  entries,
  accountNames,
  canTrade,
  handlers,
  onOpenEntry,
  onViewEntries,
}: Omit<PlanSheetProps, 'errorMessage'> & {
  holding: Holding;
  bankName?: string;
  /** Its entries, newest first. */
  entries: Transaction[];
  accountNames: Record<string, string>;
  /** False until there is an account the money can come from. */
  canTrade: boolean;
  handlers: InvestmentHandlers;
  onOpenEntry: (entry: Transaction) => void;
  onViewEntries: (investmentId: string) => void;
}) {
  const { leaveFor, onExited } = useLeaveFor(onClose);
  const { investment, held } = holding;
  const { kind } = investment;
  const hasUnits = tracksUnits(kind);
  const labels = tradeLabels(kind);
  const averageE4 = averageCostE4(holding, currency);
  const madeMinor = holding.realizedMinor + holding.incomeMinor;
  const hasOpening = investment.openingCostMinor > 0 || investment.openingUnitsE4 > 0;
  const plain = (minor: number) => (
    <span className="tabular-nums">{formatMinor(minor, currency, { hideCurrency: true })}</span>
  );

  const actions: DetailAction[] = [];
  if (canTrade) {
    actions.push({
      label: labels.buy,
      fullLabel: hasUnits ? `Buy more ${investment.name}` : `Put money in ${investment.name}`,
      icon: Plus,
      onSelect: () => leaveFor(() => handlers.onTrade('buy', investment)),
    });
    if (held) {
      actions.push({
        label: labels.sell,
        fullLabel: hasUnits ? `Sell ${investment.name}` : `Take money out of ${investment.name}`,
        icon: Minus,
        onSelect: () => leaveFor(() => handlers.onTrade('sell', investment)),
      });
    }
  }
  if (held) {
    actions.push({
      label: hasUnits ? 'Price' : 'Value',
      fullLabel: hasUnits ? 'Update price' : 'Update value',
      icon: Tag,
      onSelect: () => leaveFor(() => handlers.onUpdatePrices([holding])),
    });
  }
  if (canTrade) {
    actions.push({
      label: 'Dividend',
      fullLabel: 'Add dividend or interest',
      icon: Coins,
      onSelect: () => leaveFor(() => handlers.onAddIncome(investment)),
    });
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      onExited={onExited}
      title={investment.name}
      description={[INVESTMENT_KIND_LABELS[kind], bankName].filter(Boolean).join(' · ')}
      closeLabel="Close investment details"
      footer={
        <>
          <button
            type="button"
            onClick={() => leaveFor(() => handlers.onEditInvestment(investment))}
            className={btnSecondary}
          >
            <Pencil className="w-4 h-4" aria-hidden="true" />
            Edit
          </button>
          <button type="button" onClick={onClose} className={`${btnPrimary} flex-1`}>
            Done
          </button>
        </>
      }
    >
      <div className="flex items-center gap-3">
        <InvestmentBadge kind={kind} className="size-11" />
        <div className="min-w-0">
          <p className="text-[13px] text-ink-muted">{held ? 'Worth now' : 'You don’t hold any now'}</p>
          <p className="font-display text-2xl leading-tight font-medium text-ink tabular-nums break-words">
            {formatMinor(holding.valueMinor, currency)}
          </p>
          {held && (
            <GainText gainMinor={holding.gainMinor} costMinor={holding.costMinor} currency={currency} />
          )}
        </div>
      </div>

      {holding.oversold && (
        <p className="flex items-start gap-2 text-sm font-medium text-warning bg-warning-soft p-3.5 rounded-2xl leading-snug">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          More units were sold than you had. Check the opening balance, or add the missing purchase.
        </p>
      )}

      <DetailActions actions={actions} />

      <div className="space-y-2">
        <dl className="divide-y divide-rule border-y border-rule">
          {hasUnits && held && (
            <DetailRow label="You hold">
              <span className="tabular-nums">{formatUnits(holding.unitsE4)}</span>
            </DetailRow>
          )}
          {averageE4 !== null && (
            <DetailRow label="Average price paid">
              <span className="tabular-nums">{formatUnitPrice(averageE4, currency)}</span>
            </DetailRow>
          )}
          {hasUnits && held && holding.priceE4 !== null && (
            <DetailRow label="Price now">
              <span className="tabular-nums">{formatUnitPrice(holding.priceE4, currency)}</span>
              {holding.valuedOn && (
                <span className="block text-[13px] font-normal text-ink-muted">
                  from {formatDateWithYear(holding.valuedOn)}
                </span>
              )}
            </DetailRow>
          )}
          {held && <DetailRow label="Put in">{plain(holding.costMinor)}</DetailRow>}
          {!hasUnits && held && holding.valuedOn && (
            <DetailRow label="Value from">{formatDateWithYear(holding.valuedOn)}</DetailRow>
          )}
          {holding.realizedMinor !== 0 && (
            <DetailRow label={holding.realizedMinor > 0 ? 'Gain taken out' : 'Loss from selling'}>
              {plain(Math.abs(holding.realizedMinor))}
            </DetailRow>
          )}
          {holding.incomeMinor > 0 && (
            <DetailRow label="Dividends and interest">{plain(holding.incomeMinor)}</DetailRow>
          )}
          {!held && holding.realizedMinor !== 0 && holding.incomeMinor > 0 && (
            <DetailRow label="Made in total">{plain(madeMinor)}</DetailRow>
          )}
          {hasOpening && (
            <DetailRow label="Opening balance">
              <span className="tabular-nums">{describeOpening(investment, currency)}</span>
            </DetailRow>
          )}
          {investment.note && <DetailRow label="Note">{investment.note}</DetailRow>}
        </dl>
        {averageE4 !== null && (
          <p className="text-[13px] text-ink-muted leading-snug">
            The average is everything you paid for the units you hold, divided by those units. Each purchase
            changes it. Selling doesn’t.
          </p>
        )}
      </div>

      <RecentEntries
        entries={entries}
        currency={currency}
        accountNames={accountNames}
        describe={(entry) => describeEntry(entry, currency)}
        onOpen={(entry) => leaveFor(() => onOpenEntry(entry))}
        onViewAll={() => leaveFor(() => onViewEntries(investment.id))}
      />
    </Sheet>
  );
}
