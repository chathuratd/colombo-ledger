import { ChevronRight, FlaskConical, Sprout, Upload, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { startLedger, type LedgerSnapshot } from '../lib/db';
import { prepareForUpload, type LedgerData } from '../lib/ledgerRows';
import { markLocalLedgerImported, readLocalLedger, type LocalLedger } from '../lib/localLedger';
import { createSeedData } from '../lib/seed';
import { DEFAULT_CURRENCY, type CurrencyCode } from '../types';
import { AuthPage } from './SignInView';
import { btnSecondary, FieldError } from './ui';

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** A new user's first screen: bring over this browser's old ledger, start fresh, or try samples. */
export function WelcomeView({
  email,
  onReady,
  onSignOut,
}: {
  email: string;
  onReady: (snapshot: LedgerSnapshot) => void;
  onSignOut: () => Promise<string>;
}) {
  // undefined while looking for an old ledger in this browser.
  const [local, setLocal] = useState<LocalLedger | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void readLocalLedger().then(setLocal);
  }, []);

  async function start(data: LedgerData, currency: CurrencyCode, isLocal = false) {
    setBusy(true);
    setError('');
    try {
      const { snapshot, created } = await startLedger(data, currency);
      if (isLocal && created) markLocalLedgerImported();
      onReady(snapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That didn’t work. Please try again.');
      setBusy(false);
    }
  }

  const upload = local ? prepareForUpload(local.data) : null;
  const seed = createSeedData();
  const empty = { institutions: [], accounts: [], transactions: [], budgets: [], recurring: [], goals: [], people: [], investments: [], investmentValues: [], installmentPlans: [] };

  return (
    <AuthPage title="How do you want to start?" description={`Signed in as ${email}`}>
      {local === undefined ? (
        <div className="h-40 rounded-2xl bg-subtle animate-pulse" aria-busy="true" aria-label="Loading" />
      ) : (
        <div className="space-y-2.5">
          {local && upload && (
            <>
              <Choice
                icon={Upload}
                title="Bring over this browser’s ledger"
                description={`${plural(upload.data.transactions.length, 'entry', 'entries')} and ${plural(
                  upload.data.accounts.length,
                  'account',
                  'accounts',
                )} saved here before you signed in`}
                disabled={busy}
                onClick={() => void start(local.data, local.currency, true)}
              />
              <SkippedList items={upload.skipped} />
            </>
          )}
          <Choice
            icon={Sprout}
            title="Start fresh"
            description="Common categories, and nothing else"
            disabled={busy}
            onClick={() => void start({ ...empty, categories: seed.categories }, DEFAULT_CURRENCY)}
          />
          <Choice
            icon={FlaskConical}
            title="Look around with sample data"
            description="You can delete it later in Settings"
            disabled={busy}
            onClick={() => void start(seed, DEFAULT_CURRENCY)}
          />
        </div>
      )}
      {busy && (
        <p role="status" className="text-sm text-ink-muted">
          Setting up your ledger…
        </p>
      )}
      {error && <FieldError>{error}</FieldError>}
      <button
        type="button"
        disabled={busy}
        onClick={() => void onSignOut().then(setError)}
        className={`${btnSecondary} w-full`}
      >
        Sign out
      </button>
    </AuthPage>
  );
}

/** What can't come along, shown before the person agrees to it. */
export function SkippedList({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="bg-warning-soft text-warning rounded-2xl p-3.5 text-[13px] space-y-1">
      <p className="font-semibold">Left out, because they can’t be saved:</p>
      <ul className="space-y-1 max-h-40 overflow-y-auto">
        {items.map((item, i) => (
          <li key={i} className="break-words">
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Choice({
  icon: Icon,
  title,
  description,
  disabled,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="w-full min-h-18 px-3.5 py-3 flex items-center gap-3 text-left rounded-2xl border border-rule-strong/70 hover:bg-subtle active:bg-hover transition-colors disabled:opacity-45"
    >
      <span className="size-10 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
        <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold text-ink leading-snug">{title}</span>
        <span className="block text-[13px] text-ink-muted leading-snug">{description}</span>
      </span>
      <ChevronRight className="w-[18px] h-[18px] text-ink-muted shrink-0" aria-hidden="true" />
    </button>
  );
}
