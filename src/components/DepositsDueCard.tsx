import { CalendarClock, Check } from 'lucide-react';
import type { CurrencyCode } from '../types';
import { formatDateWithYear } from '../lib/dates';
import { maturityText, type DepositDue } from '../lib/fixedDeposits';
import type { Holding } from '../lib/investments';
import { formatMinor } from '../lib/money';
import { btnSecondary, btnSoft, card } from './ui';

/** Interest to confirm, and deposits that have matured or soon will. Built like "Upcoming bills". */
export function DepositsDueCard({
  due,
  currency,
  canConfirm,
  limit = Infinity,
  onViewAll,
  onOpen,
  onConfirmInterest,
  onEndDeposit,
}: {
  due: DepositDue[];
  currency: CurrencyCode;
  /** False until there is an account the money can go to. */
  canConfirm: boolean;
  limit?: number;
  onViewAll?: () => void;
  onOpen: (holding: Holding) => void;
  onConfirmInterest: (holding: Holding) => void;
  onEndDeposit: (holding: Holding) => void;
}) {
  if (due.length === 0) return null;
  return (
    <section aria-label="Fixed deposits to check" className={`${card} border-warning/40 p-4 sm:p-5`}>
      <div className="flex items-center justify-between gap-2 -mt-2">
        <h2 className="min-h-12 text-base font-semibold text-ink inline-flex items-center gap-2">
          <CalendarClock className="w-[18px] h-[18px] text-warning shrink-0" aria-hidden="true" />
          Fixed deposits
        </h2>
        {onViewAll && (
          <button
            type="button"
            onClick={onViewAll}
            className="min-h-12 px-3 -mr-2 rounded-full text-[13px] font-semibold text-accent hover:bg-accent-soft transition-colors whitespace-nowrap"
          >
            {due.length > limit ? `All ${due.length}` : 'View all'}
          </button>
        )}
      </div>
      <ul className="divide-y divide-rule">
        {due.slice(0, limit).map(({ holding, info, step }) => {
          const { name } = holding.investment;
          const isInterest = step.kind === 'interest';
          const canAct = step.isDue && canConfirm;
          return (
            <li key={holding.investment.id} className="py-2.5 last:pb-0 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[15px] font-medium text-ink leading-snug line-clamp-2">{name}</p>
                <p className="text-[13px] font-semibold text-warning">
                  {isInterest ? `Interest from ${formatDateWithYear(step.date)}` : maturityText(info)}
                </p>
                {step.interest && step.interest.netMinor > 0 && (
                  <p className="text-[13px] text-ink-muted">
                    About{' '}
                    <span className="tabular-nums">
                      {formatMinor(step.interest.netMinor, currency, { hideCurrency: true })}
                    </span>
                    {!isInterest && ' interest'}
                  </p>
                )}
              </div>
              {canAct ? (
                <button
                  type="button"
                  onClick={() => (isInterest ? onConfirmInterest : onEndDeposit)(holding)}
                  aria-label={isInterest ? `Confirm interest for ${name}` : `Renew or close ${name}`}
                  className={`${btnSoft} shrink-0`}
                >
                  <Check className="w-4 h-4" aria-hidden="true" />
                  Confirm
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpen(holding)}
                  aria-label={`See details of ${name}`}
                  className={`${btnSecondary} shrink-0`}
                >
                  Details
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
