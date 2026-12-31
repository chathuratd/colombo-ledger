import { List, type LucideIcon } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import type { CurrencyCode, Transaction } from '../types';
import { formatDateWithYear } from '../lib/dates';
import { formatMinor } from '../lib/money';
import { btnSecondary } from './ui';

/** Shared by the sheets that show everything about one investment, deposit or person. */

/** Runs an action once the sheet has gone, so a form it opens can return focus to where the person was. */
export function useLeaveFor(onClose: () => void) {
  const chosenRef = useRef<(() => void) | null>(null);
  return {
    leaveFor: (action: () => void) => {
      chosenRef.current = action;
      onClose();
    },
    onExited: () => {
      const chosen = chosenRef.current;
      chosenRef.current = null;
      chosen?.();
    },
  };
}

export function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="py-2.5 flex items-baseline justify-between gap-4">
      <dt className="shrink-0 text-[15px] text-ink-secondary">{label}</dt>
      <dd className="min-w-0 text-[15px] font-medium text-ink text-right break-words">{children}</dd>
    </div>
  );
}

export interface DetailAction {
  label: string;
  /** Says it in full where the label is short. */
  fullLabel: string;
  icon: LucideIcon;
  onSelect: () => void;
}

/** Things to do next, in the same shape as the buttons on Home. */
export function DetailActions({ actions }: { actions: DetailAction[] }) {
  if (actions.length === 0) return null;
  return (
    <div
      role="group"
      aria-label="Actions"
      className="grid gap-1.5 sm:gap-2"
      style={{ gridTemplateColumns: `repeat(${actions.length}, minmax(0, 1fr))` }}
    >
      {actions.map(({ label, fullLabel, icon: Icon, onSelect }) => (
        <button
          key={label}
          type="button"
          onClick={onSelect}
          aria-label={fullLabel}
          className={`${btnSecondary} flex-col !px-0.5 py-2 !gap-1 !text-[13px]`}
        >
          <Icon className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );
}

const SHOWN = 3;

/** The latest few entries, and a way to see the rest in History. */
export function RecentEntries({
  entries,
  currency,
  accountNames,
  describe,
  onOpen,
  onViewAll,
}: {
  /** Newest first. */
  entries: Transaction[];
  currency: CurrencyCode;
  accountNames: Record<string, string>;
  describe: (entry: Transaction) => string;
  onOpen: (entry: Transaction) => void;
  onViewAll: () => void;
}) {
  if (entries.length === 0) return null;
  return (
    <section aria-label="Entries">
      <h3 className="text-base font-semibold text-ink">{entries.length > SHOWN ? 'Latest entries' : 'Entries'}</h3>
      <ul className="mt-1 divide-y divide-rule">
        {entries.slice(0, SHOWN).map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              onClick={() => onOpen(entry)}
              className="-mx-2 w-[calc(100%+1rem)] min-h-14 px-2 py-2.5 rounded-xl flex items-start justify-between gap-3 text-left hover:bg-subtle/60 active:bg-subtle transition-colors"
            >
              <span className="min-w-0">
                <span className="block text-[15px] font-medium text-ink leading-snug break-words">
                  {describe(entry)}
                </span>
                <span className="block text-[13px] text-ink-muted leading-snug break-words">
                  {[formatDateWithYear(entry.date), accountNames[entry.accountId]].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span className="shrink-0 tabular-amount text-[15px] font-semibold text-ink">
                {formatMinor(entry.amountMinor, currency, { hideCurrency: true })}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {entries.length > SHOWN && (
        <button type="button" onClick={onViewAll} className={`${btnSecondary} w-full mt-1.5`}>
          <List className="w-4 h-4" aria-hidden="true" />
          See all {entries.length} entries
        </button>
      )}
    </section>
  );
}
