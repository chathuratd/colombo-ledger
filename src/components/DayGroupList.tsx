import { formatDayHeading, toLocalIsoDate } from '../lib/dates';
import type { LedgerDayGroup } from '../lib/ledger';
import { formatMinor } from '../lib/money';
import type { Account, Category, CurrencyCode, Investment, Person, Transaction } from '../types';
import { TransactionRow } from './TransactionRow';
import { card } from './ui';

export function DayGroupList({
  groups,
  currency,
  accountMap,
  categoryMap,
  personMap,
  investmentMap,
  headingLevel: Heading,
  stickyHeadings = false,
  onEdit,
  onRepeat,
  onDelete,
}: {
  groups: LedgerDayGroup[];
  currency: CurrencyCode;
  accountMap: Record<string, Account>;
  categoryMap: Record<string, Category>;
  personMap: Record<string, Person>;
  investmentMap: Record<string, Investment>;
  headingLevel: 'h2' | 'h3';
  /** Keeps the day visible under the app bar while scrolling a long list. */
  stickyHeadings?: boolean;
  onEdit: (tx: Transaction) => void;
  onRepeat: (tx: Transaction) => void;
  onDelete: (tx: Transaction) => void;
}) {
  const todayIso = toLocalIsoDate();
  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <section key={group.date}>
          <div
            className={`flex items-baseline justify-between gap-3 px-1 py-2 text-[13px] ${
              stickyHeadings
                ? 'sticky z-10 bg-canvas top-[calc(var(--app-bar-height)+env(safe-area-inset-top,0px))] md:top-0'
                : ''
            }`}
          >
            <Heading className="font-semibold text-ink-secondary">
              {formatDayHeading(group.date, todayIso)}
              {group.date > todayIso && (
                <span className="font-medium text-ink-muted"> · Not in your balance yet</span>
              )}
            </Heading>
            {group.netMinor !== 0 && (
              <span className="tabular-amount text-ink-muted">
                <span className="sr-only">Day total </span>
                {formatMinor(group.netMinor, currency, {
                  showSign: group.netMinor > 0,
                  hideCurrency: true,
                })}
              </span>
            )}
          </div>
          <div className={`${card} overflow-hidden divide-y divide-rule`}>
            {group.items.map((tx) => (
              <TransactionRow
                key={tx.id}
                transaction={tx}
                currency={currency}
                accountMap={accountMap}
                categoryMap={categoryMap}
                personMap={personMap}
                investmentMap={investmentMap}
                onEdit={onEdit}
                onRepeat={onRepeat}
                onDelete={onDelete}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
