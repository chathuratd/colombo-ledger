import { CircleDollarSign, Plus, Tag } from 'lucide-react';
import type { CurrencyCode, Institution } from '../types';
import { depositsDue } from '../lib/fixedDeposits';
import type { Holding, Portfolio } from '../lib/investments';
import { formatMinor } from '../lib/money';
import { DepositsDueCard } from './DepositsDueCard';
import { EmptyState } from './FeedbackStates';
import { GainText } from './InvestmentParts';
import { InvestmentRow, type InvestmentHandlers } from './InvestmentRow';
import { btnPrimary, btnSecondary, btnSoft, card, PageHeading, pageClass, SectionBar } from './ui';

export function InvestmentsView({
  portfolio,
  institutions,
  currency,
  canTrade,
  handlers,
  onAdd,
  onConfirmInterest,
}: {
  portfolio: Portfolio;
  institutions: Institution[];
  currency: CurrencyCode;
  /** False until there is an account the money can come from. */
  canTrade: boolean;
  handlers: InvestmentHandlers;
  onAdd: () => void;
  onConfirmInterest: (holding: Holding) => void;
}) {
  const plain = (minor: number) => formatMinor(minor, currency, { hideCurrency: true });
  const { open, closed } = portfolio;
  const institutionNames = Object.fromEntries(institutions.map((i) => [i.id, i.name]));
  // A deposit is worth what is in it, so it has no price to look up.
  const priced = open.filter((h) => h.investment.kind !== 'fixed_deposit');

  const renderRow = (holding: Holding) => (
    <InvestmentRow
      key={holding.investment.id}
      holding={holding}
      institutionName={institutionNames[holding.investment.institutionId ?? '']}
      currency={currency}
      canTrade={canTrade}
      handlers={handlers}
    />
  );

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
            {(priced.length > 0 || (canTrade && open.length > 0)) && (
              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:max-w-md">
                {canTrade && (
                  <button type="button" onClick={() => handlers.onTrade('buy')} className={`${btnPrimary} !px-2`}>
                    <CircleDollarSign className="w-4 h-4 shrink-0 max-[359px]:hidden" aria-hidden="true" />
                    Buy or sell
                  </button>
                )}
                {priced.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handlers.onUpdatePrices(priced)}
                    className={`${btnSecondary} !px-2`}
                  >
                    <Tag className="w-4 h-4 shrink-0 max-[359px]:hidden" aria-hidden="true" />
                    Update prices
                  </button>
                )}
              </div>
            )}
          </section>

          <DepositsDueCard
            due={depositsDue(open)}
            currency={currency}
            canConfirm={canTrade}
            onOpen={handlers.onOpenInvestment}
            onConfirmInterest={onConfirmInterest}
            onEndDeposit={handlers.onEndDeposit}
          />

          <section aria-labelledby="investment-list-heading">
            <SectionBar
              id="investment-list-heading"
              title="What you hold"
              action={
                <button type="button" onClick={onAdd} className={btnSoft}>
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>
                    Add<span className="sr-only sm:not-sr-only"> investment</span>
                  </span>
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
          <ul className={`${card} divide-y divide-rule overflow-hidden`}>
            {closed.map(renderRow)}
          </ul>
        </section>
      )}
    </div>
  );
}
