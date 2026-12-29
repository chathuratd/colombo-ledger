import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CircleDollarSign,
  Coins,
  Landmark,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Tag,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import {
  FD_INTEREST_METHOD_LABELS,
  FD_INTEREST_PAYOUT_LABELS,
  FD_RENEWAL_MODE_LABELS,
  INVESTMENT_KIND_LABELS,
  tracksUnits,
  type CurrencyCode,
  type Institution,
  type Investment,
  type TradeType,
} from '../types';
import { formatShortDate, toLocalIsoDate } from '../lib/dates';
import {
  computeFdEstimate,
  formatFdTerm,
  formatRateBps,
  getDueFixedDeposits,
} from '../lib/fixedDeposits';
import { groupByInvestmentInstitution, institutionsOfKind } from '../lib/institutions';
import type { Holding, Portfolio } from '../lib/investments';
import { describeUnits, tradeLabels } from '../lib/investmentText';
import { formatMinor } from '../lib/money';
import { EmptyState } from './FeedbackStates';
import { GainText, InvestmentBadge } from './InvestmentParts';
import { RowActions, type RowAction } from './RowActions';
import {
  btnPrimary,
  btnSecondary,
  btnSoft,
  card,
  PageHeading,
  pageClass,
  ProgressBar,
  SectionBar,
  Segmented,
} from './ui';

type InvestmentsMode = 'all' | 'institution';

const VIEW_MODES = [
  { value: 'all' as InvestmentsMode, label: 'All' },
  { value: 'institution' as InvestmentsMode, label: 'By institution' },
];

export function InvestmentsView({
  portfolio,
  institutions,
  currency,
  canTrade,
  onAdd,
  onEdit,
  onDelete,
  onTrade,
  onAddIncome,
  onUpdatePrices,
  onMatureFd,
  onView,
}: {
  portfolio: Portfolio;
  institutions: Institution[];
  currency: CurrencyCode;
  /** False until there is an account the money can come from. */
  canTrade: boolean;
  onAdd: () => void;
  onEdit: (investment: Investment) => void;
  onDelete: (investment: Investment) => void;
  onTrade: (type: TradeType, investment?: Investment) => void;
  onAddIncome: (investment: Investment) => void;
  onUpdatePrices: (holdings: Holding[]) => void;
  onMatureFd: (holding: Holding) => void;
  /** Opens History with only this investment's entries. */
  onView: (investmentId: string) => void;
}) {
  const [viewMode, setViewMode] = useState<InvestmentsMode>('all');
  const todayIso = toLocalIsoDate();
  const plain = (minor: number) => formatMinor(minor, currency, { hideCurrency: true });
  const { open, closed } = portfolio;
  const institutionMap = Object.fromEntries(institutions.map((i) => [i.id, i]));
  const dueFds = getDueFixedDeposits(open, todayIso);

  const banks = institutionsOfKind(institutions, 'bank');
  const fdBankGroups = banks
    .map((institution) => {
      const items = open.filter(
        (h) => h.investment.kind === 'fixed_deposit' && h.investment.institutionId === institution.id,
      );
      return {
        institution,
        holdings: items,
        valueMinor: items.reduce((sum, h) => sum + h.valueMinor, 0),
        costMinor: items.reduce((sum, h) => sum + h.costMinor, 0),
        gainMinor: items.reduce((sum, h) => sum + h.gainMinor, 0),
      };
    })
    .filter((g) => g.holdings.length > 0)
    .sort((a, b) => b.valueMinor - a.valueMinor || a.institution.name.localeCompare(b.institution.name));

  const { groups: invInstGroups, ungrouped: ungroupedNonFd } = groupByInvestmentInstitution(
    open,
    institutions,
  );
  const bankIds = new Set(banks.map((b) => b.id));
  const ungroupedFds = open.filter(
    (h) =>
      h.investment.kind === 'fixed_deposit' &&
      (!h.investment.institutionId || !bankIds.has(h.investment.institutionId)),
  );
  const hasInstitutionGroups = fdBankGroups.length > 0 || invInstGroups.length > 0;
  const activeView: InvestmentsMode = hasInstitutionGroups ? viewMode : 'all';

  const renderRow = (holding: Holding, showInstitution = true) => {
    const { investment, held } = holding;
    const isFd = investment.kind === 'fixed_deposit';
    const fdEst = isFd ? computeFdEstimate(holding, todayIso) : null;
    const labels = tradeLabels(investment.kind);
    const actions: RowAction[] = [];
    if (isFd && held) {
      actions.push({
        label: 'Renew or close',
        icon: RefreshCw,
        onSelect: () => onMatureFd(holding),
      });
    }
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
    const instName =
      showInstitution && investment.institutionId
        ? institutionMap[investment.institutionId]?.name
        : '';
    const fdMeta = isFd
      ? [
          investment.interestRateBps !== undefined ? formatRateBps(investment.interestRateBps) : '',
          investment.termValue && investment.termUnit
            ? formatFdTerm(investment.termValue, investment.termUnit)
            : '',
          investment.interestPayout ? FD_INTEREST_PAYOUT_LABELS[investment.interestPayout] : '',
          investment.interestMethod ? FD_INTEREST_METHOD_LABELS[investment.interestMethod] : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : '';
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
              {[INVESTMENT_KIND_LABELS[investment.kind], instName].filter(Boolean).join(' · ')}
              {units && (
                <>
                  {' · '}
                  <span className="tabular-nums">{units}</span>
                </>
              )}
            </span>
            {fdMeta && (
              <span className="block text-[13px] text-ink-muted leading-snug">{fdMeta}</span>
            )}
            {held && fdEst && (investment.maturityDate || fdEst.estimatedAccruedInterestMinor !== null) && (
              <span className="block mt-1 space-y-1">
                {investment.maturityDate && (
                  <span className="block text-[13px] text-ink-muted leading-snug">
                    <span
                      className={`font-medium ${
                        fdEst.status === 'matured'
                          ? 'text-expense'
                          : fdEst.status === 'maturing-soon'
                            ? 'text-warning'
                            : 'text-ink-secondary'
                      }`}
                    >
                      {fdEst.statusLabel}
                    </span>
                    {` · ${formatShortDate(investment.maturityDate)}`}
                    {investment.renewalMode && investment.renewalMode !== 'manual'
                      ? ` · ${FD_RENEWAL_MODE_LABELS[investment.renewalMode]}`
                      : ''}
                  </span>
                )}
                {fdEst.progressPercent !== null && (
                  <ProgressBar
                    percent={fdEst.progressPercent}
                    tone={
                      fdEst.status === 'matured'
                        ? 'expense'
                        : fdEst.status === 'maturing-soon'
                          ? 'warning'
                          : 'accent'
                    }
                  />
                )}
                {fdEst.estimatedAccruedInterestMinor !== null && (
                  <span className="block text-[13px] text-ink-muted leading-snug">
                    Est. accrued interest{' '}
                    <span className="tabular-nums font-medium text-ink-secondary">
                      {plain(fdEst.estimatedAccruedInterestMinor)}
                    </span>
                    {fdEst.estimatedTotalInterestMinor !== null && (
                      <>
                        {' of '}
                        <span className="tabular-nums">
                          {plain(fdEst.estimatedTotalInterestMinor)}
                        </span>
                      </>
                    )}
                  </span>
                )}
              </span>
            )}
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

          {dueFds.length > 0 && (
            <section aria-label="Maturing fixed deposits" className={`${card} border-warning/40 p-4 sm:p-5`}>
              <h2 className="text-base font-semibold text-ink inline-flex items-center gap-2">
                <CalendarClock className="w-[18px] h-[18px] text-warning shrink-0" aria-hidden="true" />
                Maturing deposits
              </h2>
              <ul className="divide-y divide-rule mt-1">
                {dueFds.map((est) => (
                  <li key={est.holding.investment.id} className="py-2.5 last:pb-0 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[15px] font-medium text-ink leading-snug line-clamp-2">
                        {est.holding.investment.name}
                      </p>
                      <p className="text-[13px] text-ink-muted">
                        <span
                          className={`font-semibold ${
                            est.status === 'matured' ? 'text-expense' : 'text-warning'
                          }`}
                        >
                          {est.statusLabel}
                        </span>
                        {' · '}
                        <span className="tabular-nums">{plain(est.principalMinor)}</span>
                        {est.holding.investment.interestRateBps !== undefined &&
                          ` · ${formatRateBps(est.holding.investment.interestRateBps)}`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onMatureFd(est.holding)}
                      className={`${btnSoft} shrink-0`}
                    >
                      <RefreshCw className="w-4 h-4" aria-hidden="true" />
                      Renew / Close
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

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
            {hasInstitutionGroups && (
              <div className="mb-3 max-w-xs">
                <Segmented
                  label="Group investments"
                  options={VIEW_MODES}
                  value={activeView}
                  onChange={setViewMode}
                />
              </div>
            )}
            {open.length > 0 ? (
              activeView === 'institution' ? (
                <div className="space-y-4">
                  {[
                    ...invInstGroups.map((g) => ({ ...g, icon: Building2 })),
                    ...fdBankGroups.map((g) => ({ ...g, icon: Landmark })),
                  ].map((group) => (
                    <div key={group.institution.id} className={`${card} overflow-hidden`}>
                      <div className="px-4 py-3 border-b border-rule flex items-center justify-between gap-3 bg-subtle/40">
                        <span className="inline-flex items-center gap-2.5 min-w-0">
                          <span className="size-8 rounded-xl bg-accent-soft text-accent inline-flex items-center justify-center shrink-0">
                            <group.icon className="w-4 h-4" aria-hidden="true" />
                          </span>
                          <span className="min-w-0">
                            <span className="block text-[15px] font-semibold text-ink truncate">
                              {group.institution.name}
                            </span>
                            <span className="block text-xs text-ink-muted">
                              {group.institution.kind === 'bank' ? 'Bank · Fixed deposits' : 'Investment institution'}
                            </span>
                          </span>
                        </span>
                        <span className="text-right shrink-0">
                          <span className="block tabular-amount text-[15px] font-semibold text-ink">
                            {plain(group.valueMinor)}
                          </span>
                          <GainText
                            gainMinor={group.gainMinor}
                            costMinor={group.costMinor}
                            currency={currency}
                            className="text-xs"
                          />
                        </span>
                      </div>
                      <ul className="divide-y divide-rule">
                        {group.holdings.map((h) => renderRow(h, false))}
                      </ul>
                    </div>
                  ))}
                  {ungroupedNonFd.length + ungroupedFds.length > 0 && (
                    <div className={`${card} overflow-hidden`}>
                      <div className="px-4 py-2.5 border-b border-rule bg-subtle/40">
                        <span className="text-[13px] font-semibold text-ink-muted">Other holdings</span>
                      </div>
                      <ul className="divide-y divide-rule">
                        {[...ungroupedNonFd, ...ungroupedFds].map((h) => renderRow(h, false))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <ul className={`${card} divide-y divide-rule overflow-hidden`}>
                  {open.map((h) => renderRow(h))}
                </ul>
              )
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
            {closed.map((h) => renderRow(h))}
          </ul>
        </section>
      )}
    </div>
  );
}
