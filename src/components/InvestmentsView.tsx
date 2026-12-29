import { AlertTriangle, CircleDollarSign, Coins, Minus, Pencil, Plus, Tag, Trash2 } from 'lucide-react';
import { INVESTMENT_KIND_LABELS, tracksUnits, type CurrencyCode, type Investment, type TradeType } from '../types';
import { formatShortDate } from '../lib/dates';
import type { Holding, Portfolio } from '../lib/investments';
import { describeUnits, tradeLabels } from '../lib/investmentText';
import { formatMinor } from '../lib/money';
import { EmptyState } from './FeedbackStates';
import { GainText, InvestmentBadge } from './InvestmentParts';
import { RowActions, type RowAction } from './RowActions';
import { btnPrimary, btnSecondary, btnSoft, card, PageHeading, pageClass, SectionBar } from './ui';

export function InvestmentsView({
  portfolio,
  currency,
  canTrade,
  onAdd,
  onEdit,
  onDelete,
  onTrade,
  onAddIncome,
  onUpdatePrices,
  onView,
}: {
  portfolio: Portfolio;
  currency: CurrencyCode;
  /** False until there is an account the money can come from. */
  canTrade: boolean;
  onAdd: () => void;
  onEdit: (investment: Investment) => void;
  onDelete: (investment: Investment) => void;
  onTrade: (type: TradeType, investment?: Investment) => void;
  onAddIncome: (investment: Investment) => void;
  onUpdatePrices: (holdings: Holding[]) => void;
  /** Opens History with only this investment's entries. */
  onView: (investmentId: string) => void;
}) {
  const plain = (minor: number) => formatMinor(minor, currency, { hideCurrency: true });
  const { open, closed } = portfolio;

  const renderRow = (holding: Holding) => {
    const { investment, held } = holding;
    const labels = tradeLabels(investment.kind);
    const actions: RowAction[] = [];
    if (canTrade) {
      actions.push({
        label: labels.buy === 'Buy' ? 'Buy' : 'Put money in',
        icon: Plus,
        onSelect: () => onTrade('buy', investment),
      });
      if (held) {
        actions.push({
          label: labels.sell === 'Sell' ? 'Sell' : 'Take money out',
          icon: Minus,
          onSelect: () => onTrade('sell', investment),
        });
      }
      actions.push({
        label: 'Add dividend or interest',
        icon: Coins,
        onSelect: () => onAddIncome(investment),
      });
    }
    if (open.includes(holding)) {
      actions.push({
        label: tracksUnits(investment.kind) ? 'Update price' : 'Update value',
        icon: Tag,
        onSelect: () => onUpdatePrices([holding]),
      });
    }
    actions.push({ label: 'Edit', icon: Pencil, onSelect: () => onEdit(investment) });
    // Entries need the investment they are about, so only one without any can go.
    if (holding.entryCount === 0) {
      actions.push({ label: 'Delete', icon: Trash2, danger: true, onSelect: () => onDelete(investment) });
    }

    const units = describeUnits(holding, currency);
    return (
      <li key={investment.id} className="flex items-center pr-1">
        <button
          type="button"
          onClick={() => (holding.entryCount > 0 ? onView(investment.id) : onEdit(investment))}
          className="flex-1 min-w-0 pl-4 pr-2 py-3.5 flex items-start gap-3 text-left hover:bg-subtle/60 active:bg-subtle transition-colors"
        >
          <InvestmentBadge kind={investment.kind} />
          <span className="min-w-0 flex-1">
            <span className="flex flex-col sm:flex-row sm:items-baseline justify-between sm:gap-3">
              <span className="min-w-0 text-[15px] font-semibold text-ink leading-snug break-words">
                {investment.name}
              </span>
              {held && (
                <span className="shrink-0 tabular-amount text-[15px] font-semibold text-ink">
                  {plain(holding.valueMinor)}
                </span>
              )}
            </span>
            {held && (
              <GainText gainMinor={holding.gainMinor} costMinor={holding.costMinor} currency={currency} />
            )}
            <span className="block text-[13px] text-ink-muted leading-snug">
              {INVESTMENT_KIND_LABELS[investment.kind]}
              {units && (
                <>
                  {' · '}
                  <span className="tabular-nums">{units}</span>
                </>
              )}
            </span>
            {held && (
              <span className="block text-[13px] text-ink-muted leading-snug">
                Put in <span className="tabular-nums">{plain(holding.costMinor)}</span>
                {holding.valuedOn &&
                  ` · ${tracksUnits(investment.kind) ? 'price' : 'value'} from ${formatShortDate(holding.valuedOn)}`}
              </span>
            )}
            {!held && holding.realizedMinor !== 0 && (
              <span className="block text-[13px] text-ink-muted leading-snug">
                Made <span className="tabular-nums">{plain(holding.realizedMinor)}</span> in total
              </span>
            )}
            {investment.note && (
              <span className="block text-[13px] text-ink-muted leading-snug break-words">
                {investment.note}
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
  };

  const extras = [
    { label: 'Gain taken out', value: portfolio.realizedMinor },
    { label: 'Dividends and interest', value: portfolio.incomeMinor },
  ].filter((item) => item.value !== 0);

  return (
    <div className={`${pageClass} max-w-[860px]`}>
      <PageHeading
        title="Investments"
        description="Unit trusts, shares, and fixed deposits, and what they’re worth now."
      />

      {open.length + closed.length === 0 ? (
        <EmptyState
          title="No investments yet"
          description="Add your unit trusts, shares, or fixed deposits with what you already hold, then follow what they’re worth."
          action={
            <button type="button" onClick={onAdd} className={btnPrimary}>
              Add first investment
            </button>
          }
        />
      ) : (
        <>
          <section aria-label="Portfolio summary" className={`${card} p-4 sm:p-5`}>
            <p className="text-[13px] text-ink-muted">Worth now</p>
            <p
              data-testid="portfolio-value"
              className="font-display text-[clamp(1.75rem,8vw,2.25rem)] leading-tight font-medium text-ink tabular-nums break-words"
            >
              {formatMinor(portfolio.valueMinor, currency)}
            </p>
            {portfolio.valueMinor + portfolio.costMinor > 0 && (
              <GainText
                gainMinor={portfolio.gainMinor}
                costMinor={portfolio.costMinor}
                currency={currency}
                className="text-[15px]"
              />
            )}
            <dl className="mt-3 pt-3 border-t border-rule grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3">
              {[{ label: 'Put in', value: portfolio.costMinor }, ...extras].map((item) => (
                <div key={item.label} className="min-w-0">
                  <dt className="text-[13px] text-ink-muted">{item.label}</dt>
                  <dd className="tabular-amount text-[15px] font-semibold text-ink break-words">
                    {plain(item.value)}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 pt-3 border-t border-rule text-[13px] text-ink-muted leading-snug">
              Counted with the latest prices you entered, and kept apart from your net balance.
            </p>
            {open.length > 0 && (
              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:max-w-md">
                {canTrade && (
                  <button type="button" onClick={() => onTrade('buy')} className={`${btnPrimary} !px-2`}>
                    <CircleDollarSign className="w-4 h-4 shrink-0 max-[359px]:hidden" aria-hidden="true" />
                    Buy or sell
                  </button>
                )}
                <button type="button" onClick={() => onUpdatePrices(open)} className={`${btnSecondary} !px-2`}>
                  <Tag className="w-4 h-4 shrink-0 max-[359px]:hidden" aria-hidden="true" />
                  Update prices
                </button>
              </div>
            )}
          </section>

          <section aria-labelledby="investment-list-heading">
            <SectionBar
              id="investment-list-heading"
              title="What you hold"
              action={
                <button type="button" onClick={onAdd} className={btnSoft}>
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Add
                  <span className="sr-only sm:not-sr-only">investment</span>
                </button>
              }
            />
            {open.length > 0 ? (
              <ul className={`${card} divide-y divide-rule overflow-hidden`}>{open.map(renderRow)}</ul>
            ) : (
              <p className={`${card} p-4 text-sm text-ink-muted`}>You don’t hold anything at the moment.</p>
            )}
          </section>
        </>
      )}

      {closed.length > 0 && (
        <section aria-labelledby="closed-heading">
          <h2 id="closed-heading" className="font-display text-xl font-medium text-ink pl-1">
            No longer held
          </h2>
          <p className="pl-1 mb-2.5 text-[13px] text-ink-muted">Sold or paid back, and kept for their history.</p>
          <ul className={`${card} divide-y divide-rule overflow-hidden`}>{closed.map(renderRow)}</ul>
        </section>
      )}
    </div>
  );
}
