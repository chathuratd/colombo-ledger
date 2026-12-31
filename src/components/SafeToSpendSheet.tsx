import type { CurrencyCode, SavingsGoal } from '../types';
import { formatShortDate } from '../lib/dates';
import { formatMinor } from '../lib/money';
import type { SafeToSpend } from '../lib/safeToSpend';
import { Sheet } from './Sheet';
import { btnPrimary, btnSecondary } from './ui';

/** Shows how "safe to spend" is worked out, so the figure can be trusted. */
export function SafeToSpendSheet({
  open,
  onClose,
  safe,
  goals,
  currency,
  onOpenBills,
}: {
  open: boolean;
  onClose: () => void;
  safe: SafeToSpend;
  goals: SavingsGoal[];
  currency: CurrencyCode;
  onOpenBills: () => void;
}) {
  const unplaced = goals.filter((g) => !g.accountId && !g.investmentId && g.savedMinor > 0).length;
  const lines = [
    {
      label: safe.hasCardDates ? 'Money in your accounts' : 'Net balance today',
      minor: safe.balanceMinor,
    },
    ...(safe.hasCardDates ? [{ label: 'Due on cards', minor: -safe.cardsDueMinor }] : []),
    ...(safe.cardsOwedMinor > 0
      ? [{ label: 'Owed on cards without a due date', minor: -safe.cardsOwedMinor }]
      : []),
    ...(safe.installmentsMinor > 0
      ? [{ label: 'Installments still coming up', minor: -safe.installmentsMinor }]
      : []),
    ...(safe.loansMinor > 0 ? [{ label: 'Loan payments', minor: -safe.loansMinor }] : []),
    {
      label:
        safe.billCount === 0
          ? 'Bills still due'
          : `${safe.billCount} ${safe.billCount === 1 ? 'bill' : 'bills'} still due`,
      minor: -safe.billsMinor,
    },
    ...(safe.upcomingMinor > 0
      ? [{ label: 'Entries dated later this month', minor: -safe.upcomingMinor }]
      : []),
    { label: 'Goal savings in your accounts', minor: -safe.goalsMinor },
  ];

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Safe to spend"
      description={`Until ${formatShortDate(safe.untilIso)}`}
      footer={
        <>
          <button type="button" onClick={onOpenBills} className={btnSecondary}>
            See bills
          </button>
          <button type="button" onClick={onClose} className={`${btnPrimary} flex-1`}>
            Done
          </button>
        </>
      }
    >
      <dl className="divide-y divide-rule">
        {lines.map((line) => (
          <div key={line.label} className="py-2.5 first:pt-0 flex items-baseline justify-between gap-3">
            <dt className="min-w-0 text-[15px] text-ink-secondary">{line.label}</dt>
            <dd className="tabular-amount text-[15px] font-medium text-ink whitespace-nowrap">
              {formatMinor(line.minor || 0, currency, { hideCurrency: true })}
            </dd>
          </div>
        ))}
        <div className="pt-3 flex items-baseline justify-between gap-3">
          <dt className="min-w-0 text-[15px] font-semibold text-ink">
            {safe.safeMinor < 0 ? 'Short by' : 'Safe to spend'}
          </dt>
          <dd
            className={`tabular-amount text-[17px] font-semibold whitespace-nowrap ${
              safe.safeMinor < 0 ? 'text-expense' : 'text-ink'
            }`}
          >
            {formatMinor(Math.abs(safe.safeMinor), currency)}
          </dd>
        </div>
      </dl>
      <p className="text-[13px] text-ink-muted leading-snug">
        Income you’re still waiting for isn’t counted, because it can come late.
        {safe.hasCardDates && ' Newer card spending and later installments aren’t taken off yet.'}
        {unplaced > 0 &&
          ` ${unplaced === 1 ? '1 goal isn’t' : `${unplaced} goals aren’t`} taken off, because ${
            unplaced === 1 ? 'it doesn’t' : 'they don’t'
          } say which account the savings are in. You can set that by editing the goal.`}
      </p>
    </Sheet>
  );
}
