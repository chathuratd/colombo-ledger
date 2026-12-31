import { CreditCard } from 'lucide-react';
import type { Account, CurrencyCode } from '../types';
import { dueText, type CreditDue } from '../lib/credit';
import { formatDateWithYear } from '../lib/dates';
import { formatMinor } from '../lib/money';
import { btnSoft, card, cardLink } from './ui';

const SHOWN = 3;

/** Card statements and loan payments to make. Built like "Upcoming bills". */
export function CreditDueCard({
  due,
  currency,
  canPay,
  onViewAll,
  onOpen,
  onPay,
}: {
  due: CreditDue[];
  currency: CurrencyCode;
  /** False until there is an account the money can come from. */
  canPay: boolean;
  onViewAll: () => void;
  onOpen: (account: Account) => void;
  onPay: (account: Account) => void;
}) {
  if (due.length === 0) return null;
  return (
    <section aria-label="Cards and loans to pay" className={`${card} border-warning/40 p-4 sm:p-5`}>
      <div className="flex items-center justify-between gap-2 -mt-2">
        <h2 className="min-h-12 text-base font-semibold text-ink inline-flex items-center gap-2">
          <CreditCard className="w-[18px] h-[18px] text-warning shrink-0" aria-hidden="true" />
          Cards and loans
        </h2>
        <button type="button" onClick={onViewAll} className={cardLink}>
          {due.length > SHOWN ? `All ${due.length}` : 'View all'}
        </button>
      </div>
      <ul className="divide-y divide-rule">
        {due.slice(0, SHOWN).map(({ account, amountMinor, daysUntilDue, dueDate }) => (
          <li key={account.id} className="py-2.5 last:pb-0 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => onOpen(account)}
              className="-m-1.5 p-1.5 min-w-0 flex-1 rounded-xl text-left hover:bg-subtle/60 active:bg-subtle transition-colors"
            >
              <span className="block text-[15px] font-medium text-ink leading-snug line-clamp-2">
                {account.name}
              </span>
              <span className="block text-[13px] text-ink-muted">
                <span className={`font-semibold ${daysUntilDue < 0 ? 'text-expense' : 'text-warning'}`}>
                  {dueText(daysUntilDue)}
                </span>
                {daysUntilDue !== 0 && ` · ${formatDateWithYear(dueDate)}`}
              </span>
              {amountMinor > 0 && (
                <span className="block tabular-amount text-[13px] font-medium text-ink">
                  {formatMinor(amountMinor, currency, { hideCurrency: true })}
                </span>
              )}
            </button>
            {canPay && (
              <button
                type="button"
                onClick={() => onPay(account)}
                aria-label={`Pay ${account.name}`}
                className={`${btnSoft} shrink-0`}
              >
                Pay
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
