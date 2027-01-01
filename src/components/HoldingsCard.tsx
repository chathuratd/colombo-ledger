import {
  ChevronRight,
  CreditCard,
  HandCoins,
  KeyRound,
  Landmark,
  Sprout,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { CurrencyCode } from '../types';
import type { SummaryKind, SummaryRow } from '../lib/homeSummary';
import { formatMinor } from '../lib/money';
import { btnSecondary, card, NameAmount } from './ui';

const ICONS: Record<SummaryKind, LucideIcon> = {
  accounts: Wallet,
  cards: CreditCard,
  loans: KeyRound,
  investments: Sprout,
  owed: HandCoins,
  banks: Landmark,
};

/** Home's way in to everything someone has and owes: one line for each kind, with its total. */
export function HoldingsCard({
  rows,
  currency,
  onOpen,
}: {
  rows: SummaryRow[];
  currency: CurrencyCode;
  onOpen: (kind: SummaryKind) => void;
}) {
  const hasAccounts = rows.some((row) => row.kind === 'accounts' || row.kind === 'cards');
  return (
    <section aria-labelledby="holdings-heading" className={`${card} overflow-hidden`}>
      <h2 id="holdings-heading" className="px-4 sm:px-5 pt-4 pb-1.5 text-base font-semibold text-ink">
        What you have and owe
      </h2>
      {!hasAccounts && (
        <div className="px-4 sm:px-5 pb-3 space-y-3">
          <p className="text-sm text-ink-muted">
            Add a cash wallet, bank account, card, or digital wallet to track balances.
          </p>
          <button type="button" onClick={() => onOpen('accounts')} className={`${btnSecondary} w-full`}>
            Create account
          </button>
        </div>
      )}
      <ul className="pb-1.5">
        {rows.map(({ kind, label, note, minor }) => {
          const Icon = ICONS[kind];
          return (
            <li key={kind}>
              <button
                type="button"
                onClick={() => onOpen(kind)}
                className="w-full min-h-14 px-4 sm:px-5 py-2 flex items-center gap-3 text-left hover:bg-subtle/60 active:bg-subtle transition-colors"
              >
                <span className="size-9 rounded-xl shrink-0 inline-flex items-center justify-center bg-accent-soft text-accent">
                  <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <NameAmount
                    name={label}
                    amount={minor === undefined ? undefined : formatMinor(minor, currency, { hideCurrency: true })}
                    tone={minor !== undefined && minor < 0 ? 'text-expense' : undefined}
                  />
                  <span className="block text-[13px] text-ink-muted leading-snug break-words">{note}</span>
                </span>
                <ChevronRight className="w-4 h-4 shrink-0 text-ink-muted" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
