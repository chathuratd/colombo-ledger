import { Landmark } from 'lucide-react';
import type { CurrencyCode } from '../types';
import type { InstitutionOverview } from '../lib/institutions';
import { formatMinor } from '../lib/money';
import { BankBadge } from './BankParts';
import { btnSoft, card } from './ui';

const LIMIT = 4;

/** Home's way in to the Banks page: what is kept at each one, as small tiles. */
export function BanksCard({
  overview,
  currency,
  onOpen,
  onOpenAll,
}: {
  overview: InstitutionOverview;
  currency: CurrencyCode;
  onOpen: (institutionId: string) => void;
  onOpenAll: () => void;
}) {
  const { groups, unlinkedAccounts, unlinkedHoldings } = overview;
  if (groups.length === 0) {
    // With only cash there is nothing that could be at a bank.
    if (unlinkedAccounts.length + unlinkedHoldings.length === 0) return null;
    return (
      <section aria-label="Banks" className={`${card} p-4 sm:px-5 flex items-center gap-3`}>
        <span className="size-10 rounded-xl shrink-0 inline-flex items-center justify-center bg-accent-soft text-accent">
          <Landmark className="w-[18px] h-[18px]" aria-hidden="true" />
        </span>
        <p className="min-w-0 flex-1 text-sm text-ink-secondary leading-snug">
          See everything you have at each bank in one place.
        </p>
        <button type="button" onClick={onOpenAll} className={`${btnSoft} shrink-0`}>
          Set up
        </button>
      </section>
    );
  }

  const shown = groups.slice(0, LIMIT);
  return (
    <section aria-labelledby="banks-card-heading" className={`${card} p-4 sm:p-5`}>
      <div className="flex items-center justify-between gap-2 -mt-2">
        <h2 id="banks-card-heading" className="text-base font-semibold text-ink">
          Banks
        </h2>
        <button
          type="button"
          onClick={onOpenAll}
          className="min-h-12 px-3 -mr-2 rounded-full text-[13px] font-semibold text-accent hover:bg-accent-soft transition-colors whitespace-nowrap"
        >
          {groups.length > LIMIT ? `All ${groups.length}` : 'View all'}
        </button>
      </div>
      <ul className="grid min-[350px]:grid-cols-2 gap-2.5">
        {shown.map(({ institution, totalMinor }, index) => {
          const isWide = shown.length % 2 === 1 && index === shown.length - 1;
          const amount = formatMinor(totalMinor, currency, { hideCurrency: true });
          return (
            <li key={institution.id} className={isWide ? 'min-[350px]:col-span-2' : ''}>
              <button
                type="button"
                onClick={() => onOpen(institution.id)}
                className={`w-full h-full min-h-14 p-3 rounded-2xl bg-subtle/60 hover:bg-subtle active:bg-hover transition-colors text-left flex items-center gap-3 ${
                  isWide
                    ? ''
                    : 'min-[350px]:flex-col min-[350px]:items-start min-[350px]:justify-between min-[350px]:gap-2'
                }`}
              >
                <BankBadge institution={institution} className="size-8 !text-xs !bg-sheet" />
                <span className="min-w-0 max-w-full">
                  <span className="text-sm font-medium text-ink leading-snug line-clamp-2 break-words">
                    {institution.name}
                  </span>
                  <span
                    className={`mt-0.5 block tabular-amount font-semibold break-words ${
                      amount.length > 13 ? 'text-[13px]' : 'text-[15px]'
                    } ${totalMinor < 0 ? 'text-expense' : 'text-ink'}`}
                  >
                    {amount}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
