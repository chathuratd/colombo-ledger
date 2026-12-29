import { List, Pencil } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { CURRENCIES, FD_RENEWAL_MODE_LABELS, type Account, type CurrencyCode, type Investment } from '../types';
import { formatDateWithYear, isCalendarDate, shiftIsoDate, toLocalIsoDate } from '../lib/dates';
import {
  bpsToInputString,
  depositInfo,
  formatRateBps,
  interestPlanOf,
  interestUpTo,
  nextMaturity,
  parseRateToBps,
  type DepositInfo,
  type InterestPayment,
  type Renewal,
} from '../lib/fixedDeposits';
import type { Holding } from '../lib/investments';
import { formatMinor, minorToInputString, parseMoneyToMinor } from '../lib/money';
import { InvestmentBadge } from './InvestmentParts';
import { amountPlaceholder, SheetActions, type PlanSheetProps } from './PlanSheets';
import { Sheet } from './Sheet';
import {
  btnPrimary,
  btnSecondary,
  Field,
  FieldError,
  ProgressBar,
  Segmented,
  type FieldControlProps,
} from './ui';

/** ", less 10% tax", or nothing. */
const taxText = (taxBps: number | undefined) => (taxBps ? `, less ${formatRateBps(taxBps)} tax` : '');

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="py-2.5 flex items-baseline justify-between gap-4">
      <dt className="shrink-0 text-[15px] text-ink-secondary">{label}</dt>
      <dd className="min-w-0 text-[15px] font-medium text-ink text-right break-words">{children}</dd>
    </div>
  );
}

/** Everything about one deposit, with its next step. */
export function DepositSheet({
  open,
  onClose,
  currency,
  holding,
  bankName,
  payoutAccountName,
  canConfirm,
  onConfirmInterest,
  onEnd,
  onEdit,
  onViewEntries,
}: Omit<PlanSheetProps, 'errorMessage'> & {
  holding: Holding;
  bankName?: string;
  payoutAccountName?: string;
  /** False until there is an account the money can go to. */
  canConfirm: boolean;
  onConfirmInterest: (holding: Holding) => void;
  onEnd: (holding: Holding) => void;
  onEdit: (investment: Investment) => void;
  onViewEntries: (investmentId: string) => void;
}) {
  const chosenRef = useRef<(() => void) | null>(null);
  // Act after this has gone, so a form it opens can return focus to where the person was.
  const leaveFor = (action: () => void) => {
    chosenRef.current = action;
    onClose();
  };
  const { investment } = holding;
  const info = depositInfo(holding);
  const { next, interestSoFar } = info;
  const plain = (minor: number) => (
    <span className="tabular-nums">{formatMinor(minor, currency, { hideCurrency: true })}</span>
  );
  const isPaidOut = interestPlanOf(investment).method === 'simple';

  return (
    <Sheet
      open={open}
      onClose={onClose}
      onExited={() => chosenRef.current?.()}
      title={investment.name}
      description={['Fixed deposit', bankName].filter(Boolean).join(' · ')}
      closeLabel="Close deposit details"
      footer={
        <>
          <button type="button" onClick={() => leaveFor(() => onEdit(investment))} className={btnSecondary}>
            <Pencil className="w-4 h-4" aria-hidden="true" />
            Edit
          </button>
          {next?.isDue && canConfirm ? (
            <button
              type="button"
              onClick={() =>
                leaveFor(() => (next.kind === 'interest' ? onConfirmInterest : onEnd)(holding))
              }
              className={`${btnPrimary} flex-1`}
            >
              {next.kind === 'interest' ? 'Record interest' : 'Renew or close'}
            </button>
          ) : (
            <button type="button" onClick={onClose} className={`${btnPrimary} flex-1`}>
              Done
            </button>
          )}
        </>
      }
    >
      <div className="flex items-center gap-3">
        <InvestmentBadge kind="fixed_deposit" className="size-11" />
        <div className="min-w-0">
          <p className="text-[13px] text-ink-muted">{holding.held ? 'In the deposit' : 'Closed'}</p>
          <p className="font-display text-2xl leading-tight font-medium text-ink tabular-nums break-words">
            {formatMinor(holding.held ? holding.valueMinor : 0, currency)}
          </p>
        </div>
      </div>

      {info.progressPercent !== null && (
        <div className="space-y-1.5">
          <ProgressBar
            percent={info.progressPercent}
            tone={info.phase === 'soon' || info.phase === 'matured' ? 'warning' : 'accent'}
          />
          <div className="flex justify-between gap-3 text-[13px] text-ink-muted">
            <span>Started {formatDateWithYear(info.startDate)}</span>
            <span className="text-right">
              {info.phase === 'matured' ? 'Matured' : 'Matures'} {formatDateWithYear(info.maturityDate)}
            </span>
          </div>
        </div>
      )}

      <dl className="divide-y divide-rule border-y border-rule">
        {holding.gainMinor !== 0 && (
          <DetailRow label="Interest kept in it">{plain(holding.gainMinor)}</DetailRow>
        )}
        {investment.interestRateBps !== undefined && (
          <DetailRow label="Interest rate">
            {formatRateBps(investment.interestRateBps)}
            {taxText(investment.interestTaxBps)}
          </DetailRow>
        )}
        <DetailRow label="Interest">{interestPlanOf(investment).label}</DetailRow>
        {interestSoFar && interestSoFar.netMinor > 0 && (
          <DetailRow label={isPaidOut && next?.kind === 'interest' ? 'Since last paid' : 'Interest so far'}>
            About {plain(interestSoFar.netMinor)}
          </DetailRow>
        )}
        {next?.interest && !next.isDue && (
          <DetailRow label={next.kind === 'interest' ? 'Next interest' : 'Interest at maturity'}>
            About {plain(next.interest.netMinor)}
            {next.kind === 'interest' && ` on ${formatDateWithYear(next.date)}`}
          </DetailRow>
        )}
        {holding.incomeMinor > 0 && (
          <DetailRow label="Interest received">{plain(holding.incomeMinor)}</DetailRow>
        )}
        {holding.held && (
          <DetailRow label="At maturity">
            {FD_RENEWAL_MODE_LABELS[investment.renewalMode ?? 'manual']}
          </DetailRow>
        )}
        {payoutAccountName && <DetailRow label="Paid into">{payoutAccountName}</DetailRow>}
      </dl>
      {interestSoFar && interestSoFar.netMinor > 0 && (
        <p className="text-[13px] text-ink-muted leading-snug">
          Interest is an estimate, and isn’t in your totals until you record it.
        </p>
      )}
      {holding.entryCount > 0 && (
        <button
          type="button"
          onClick={() => leaveFor(() => onViewEntries(investment.id))}
          className={`${btnSecondary} w-full`}
        >
          <List className="w-4 h-4" aria-hidden="true" />
          See {holding.entryCount === 1 ? 'its entry' : `its ${holding.entryCount} entries`}
        </button>
      )}
    </Sheet>
  );
}

function AmountInput({
  control: { className, ...control },
  value,
  currency,
  onChange,
}: {
  control: FieldControlProps;
  value: string;
  currency: CurrencyCode;
  onChange: (value: string) => void;
}) {
  return (
    <input
      {...control}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={value}
      placeholder={amountPlaceholder(currency)}
      onChange={(e) => onChange(e.target.value)}
      className={`${className} tabular-amount font-medium`}
    />
  );
}

/** Where the money most likely goes: the deposit's own account, or a bank account, its bank's first. */
function payoutAccountId({ investment }: Holding, active: Account[]): string {
  const bankAccounts = active.filter((a) => a.type === 'bank');
  const likely =
    active.find((a) => a.id === investment.maturityAccountId) ??
    bankAccounts.find((a) => a.institutionId && a.institutionId === investment.institutionId) ??
    bankAccounts[0] ??
    active[0];
  return likely?.id ?? '';
}

const blankAsZero = (raw: string, currency: CurrencyCode) =>
  parseMoneyToMinor(raw.trim() || '0', currency, { allowZero: true });

/** Interest paid while the deposit is still running. */
export function RecordInterestSheet({
  open,
  onClose,
  currency,
  errorMessage,
  holding: currentHolding,
  accounts,
  onRecord,
}: PlanSheetProps & {
  holding: Holding;
  accounts: Account[];
  onRecord: (holding: Holding, payment: InterestPayment) => Promise<boolean>;
}) {
  // Kept as it was on opening, so nothing shifts while the sheet closes after saving.
  const [holding] = useState(currentHolding);
  const [today] = useState(toLocalIsoDate);
  const [step] = useState(() => depositInfo(holding, today).next!);
  const active = accounts.filter((a) => !a.archived);
  const [initial] = useState(() => ({
    amount:
      step.recordedMinor === 0 && step.interest?.netMinor
        ? minorToInputString(step.interest.netMinor, currency)
        : '',
    accountId: payoutAccountId(holding, active),
    date: step.date,
  }));
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Partial<Record<'amount' | 'account' | 'date', string>>>({});
  const [saving, setSaving] = useState(false);
  const update = (patch: Partial<typeof form>, clears: keyof typeof errors) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setErrors((prev) => ({ ...prev, [clears]: undefined }));
  };

  const amount = blankAsZero(form.amount, currency);
  const isSkipping = amount.ok && amount.minor === 0;

  async function submit() {
    const next: typeof errors = {};
    if (!amount.ok) next.amount = amount.error;
    if (!isSkipping) {
      if (!form.accountId) next.account = 'Choose an account.';
      if (!isCalendarDate(form.date)) next.date = 'Choose a valid date.';
      else if (form.date > today) next.date = 'Choose today or an earlier day.';
    }
    setErrors(next);
    if (!amount.ok || Object.keys(next).length > 0) return;
    setSaving(true);
    const saved = await onRecord(holding, {
      amountMinor: amount.minor,
      accountId: form.accountId,
      date: form.date,
    });
    setSaving(false);
    if (saved) onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      isDirty={!saving && JSON.stringify(form) !== JSON.stringify(initial)}
      title="Record interest"
      description={holding.investment.name}
      closeLabel="Close interest form"
      onSubmit={() => void submit()}
      footer={
        <SheetActions
          onCancel={onClose}
          saving={saving}
          label={isSkipping ? 'Mark as recorded' : 'Record interest'}
        />
      }
    >
      {errorMessage && <FieldError>{errorMessage}</FieldError>}
      {step.recordedMinor > 0 && (
        <p className="text-sm text-ink bg-subtle p-3.5 rounded-2xl leading-relaxed">
          You already added{' '}
          <span className="tabular-nums font-semibold">{formatMinor(step.recordedMinor, currency)}</span>{' '}
          of interest around this day. If that was this payment, leave the amount blank.
        </p>
      )}
      <Field
        label={`Amount you received (${CURRENCIES[currency].code})`}
        error={errors.amount}
        hint={
          step.interest
            ? `About ${formatMinor(step.interest.netMinor, currency)} for ${formatDateWithYear(step.from)} to ${formatDateWithYear(step.date)}${taxText(holding.investment.interestTaxBps)}. Change it to what the bank paid.`
            : `For ${formatDateWithYear(step.date)}. Add the interest rate to the deposit to get an estimate.`
        }
      >
        {(control) => (
          <AmountInput
            control={control}
            value={form.amount}
            currency={currency}
            onChange={(next) => update({ amount: next }, 'amount')}
          />
        )}
      </Field>
      {!isSkipping && (
        <>
          <AccountSelect
            label="Paid into"
            error={errors.account}
            accounts={active}
            value={form.accountId}
            onChange={(accountId) => update({ accountId }, 'account')}
          />
          <Field label="Date" error={errors.date}>
            {(control) => (
              <input
                {...control}
                type="date"
                max={today}
                value={form.date}
                onChange={(e) => update({ date: e.target.value }, 'date')}
              />
            )}
          </Field>
        </>
      )}
    </Sheet>
  );
}

function AccountSelect({
  label,
  error,
  accounts,
  value,
  onChange,
}: {
  label: string;
  error?: string;
  accounts: Account[];
  value: string;
  onChange: (accountId: string) => void;
}) {
  return (
    <Field label={label} error={error}>
      {(control) => (
        <select {...control} value={value} onChange={(e) => onChange(e.target.value)}>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

const ENDINGS = [
  { value: 'renew' as const, label: 'Renew it' },
  { value: 'close' as const, label: 'Close it' },
];
const INTEREST_PLACES = [
  { value: 'deposit' as const, label: 'Keep in deposit' },
  { value: 'account' as const, label: 'Pay to account' },
];

/** What the interest from the last step up to a day comes to, less what was added by hand. */
function suggestedInterest(holding: Holding, info: DepositInfo, dateIso: string): number {
  const net = isCalendarDate(dateIso) ? (interestUpTo(holding, dateIso)?.netMinor ?? 0) : 0;
  if (!info.next?.recordedMinor) return net;
  return info.next.kind === 'maturity' ? 0 : Math.max(0, net - info.next.recordedMinor);
}

/** The end of a deposit's term: it goes on for another one, or the money comes back. */
export function EndDepositSheet({
  open,
  onClose,
  currency,
  errorMessage,
  holding: currentHolding,
  accounts,
  onRenew,
  onCloseDeposit,
}: PlanSheetProps & {
  holding: Holding;
  accounts: Account[];
  onRenew: (holding: Holding, renewal: Renewal) => Promise<boolean>;
  onCloseDeposit: (holding: Holding, payment: InterestPayment) => Promise<boolean>;
}) {
  const [holding] = useState(currentHolding);
  const { investment } = holding;
  const [today] = useState(toLocalIsoDate);
  const [info] = useState(() => depositInfo(holding, today));
  const active = accounts.filter((a) => !a.archived);
  const suggest = (dateIso: string) => {
    const minor = suggestedInterest(holding, info, dateIso);
    return minor > 0 ? minorToInputString(minor, currency) : '';
  };
  const [initial] = useState(() => {
    const date = info.phase === 'matured' ? info.maturityDate : today;
    return {
      ending: info.phase === 'matured' || info.phase === 'soon' ? ('renew' as const) : ('close' as const),
      date,
      interest: suggest(date),
      place:
        investment.renewalMode === 'auto_principal_interest' ? ('deposit' as const) : ('account' as const),
      accountId: payoutAccountId(holding, active),
      rate: investment.interestRateBps === undefined ? '' : bpsToInputString(investment.interestRateBps),
      maturity: nextMaturity(investment, date),
    };
  });
  const [form, setForm] = useState<{
    ending: 'renew' | 'close';
    date: string;
    interest: string;
    place: 'deposit' | 'account';
    accountId: string;
    rate: string;
    maturity: string;
  }>(initial);
  const [errors, setErrors] = useState<
    Partial<Record<'date' | 'interest' | 'account' | 'rate' | 'maturity', string>>
  >({});
  const [saving, setSaving] = useState(false);
  const update = (patch: Partial<typeof form>, clears?: keyof typeof errors) => {
    setForm((prev) => ({ ...prev, ...patch }));
    if (clears) setErrors((prev) => ({ ...prev, [clears]: undefined }));
  };

  const isRenewing = form.ending === 'renew';
  const interest = blankAsZero(form.interest, currency);
  const interestMinor = interest.ok ? interest.minor : 0;
  const isKept = isRenewing && form.place === 'deposit';
  const needsAccount = !isRenewing || (form.place === 'account' && interestMinor > 0);
  const accountName = active.find((a) => a.id === form.accountId)?.name ?? '';
  const estimate = isCalendarDate(form.date) ? interestUpTo(holding, form.date) : null;

  function changeDate(date: string) {
    // Figures the person typed stay; the ones suggested for the earlier date follow the new one.
    update(
      {
        date,
        ...(form.interest === suggest(form.date) && { interest: suggest(date) }),
        ...(isCalendarDate(date) &&
          form.maturity === nextMaturity(investment, form.date) && {
            maturity: nextMaturity(investment, date),
          }),
      },
      'date',
    );
    setErrors((prev) => ({ ...prev, maturity: undefined }));
  }

  async function submit() {
    const next: typeof errors = {};
    if (!isCalendarDate(form.date)) next.date = 'Choose a valid date.';
    else if (form.date > today) next.date = 'Choose today or an earlier day.';
    else if (info.startDate && form.date <= info.startDate) {
      next.date = `Choose a day after it started, on ${formatDateWithYear(info.startDate)}.`;
    }
    if (!interest.ok) next.interest = interest.error;
    if (needsAccount && !form.accountId) next.account = 'Choose an account.';
    const rate = form.rate.trim() ? parseRateToBps(form.rate) : null;
    if (isRenewing) {
      if (rate && !rate.ok) next.rate = rate.error;
      if (!isCalendarDate(form.maturity)) next.maturity = 'Choose when it matures next.';
      else if (form.maturity <= form.date) next.maturity = 'Choose a day after the renewal.';
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setSaving(true);
    const saved = isRenewing
      ? await onRenew(holding, {
          date: form.date,
          maturityDate: form.maturity,
          rateBps: rate?.ok ? rate.bps : undefined,
          interestMinor,
          accountId: isKept ? undefined : form.accountId,
        })
      : await onCloseDeposit(holding, {
          amountMinor: interestMinor,
          accountId: form.accountId,
          date: form.date,
        });
    setSaving(false);
    if (saved) onClose();
  }

  const result = isRenewing
    ? [
        { label: 'In the deposit', minor: holding.valueMinor + (isKept ? interestMinor : 0) },
        ...(!isKept && interestMinor > 0 ? [{ label: `Paid into ${accountName}`, minor: interestMinor }] : []),
      ]
    : [{ label: `Paid into ${accountName}`, minor: holding.valueMinor + interestMinor }];

  return (
    <Sheet
      open={open}
      onClose={onClose}
      isDirty={!saving && JSON.stringify(form) !== JSON.stringify(initial)}
      title="Renew or close"
      description={investment.name}
      closeLabel="Close renewal form"
      onSubmit={() => void submit()}
      footer={
        <SheetActions
          onCancel={onClose}
          saving={saving}
          label={isRenewing ? 'Renew deposit' : 'Close deposit'}
        />
      }
    >
      {errorMessage && <FieldError>{errorMessage}</FieldError>}
      <Segmented
        label="Renew or close"
        options={ENDINGS}
        value={form.ending}
        onChange={(ending) => {
          update({ ending });
          setErrors({});
        }}
      />
      <Field
        label={isRenewing ? 'Renewed on' : 'Closed on'}
        error={errors.date}
        hint={
          info.phase === 'running' || info.phase === 'soon'
            ? `It’s due to mature on ${formatDateWithYear(info.maturityDate)}. Banks often pay less interest before that.`
            : undefined
        }
      >
        {(control) => (
          <input
            {...control}
            type="date"
            min={info.startDate ? shiftIsoDate(info.startDate, 1) : undefined}
            max={today}
            value={form.date}
            onChange={(e) => changeDate(e.target.value)}
          />
        )}
      </Field>
      <Field
        label={`Interest (${CURRENCIES[currency].code})`}
        error={errors.interest}
        hint={
          info.next?.recordedMinor
            ? `You already added ${formatMinor(info.next.recordedMinor, currency)} of interest around this day. Enter only what is still missing.`
            : estimate
              ? `About ${formatMinor(estimate.netMinor, currency)}${taxText(investment.interestTaxBps)}. Change it to the bank’s figure.`
              : 'Leave it blank if there was none.'
        }
      >
        {(control) => (
          <AmountInput
            control={control}
            value={form.interest}
            currency={currency}
            onChange={(next) => update({ interest: next }, 'interest')}
          />
        )}
      </Field>
      {isRenewing && interestMinor > 0 && (
        <div className="space-y-1.5">
          <p className="text-[13px] font-semibold text-ink-secondary">Where the interest goes</p>
          <Segmented
            label="Where the interest goes"
            options={INTEREST_PLACES}
            value={form.place}
            onChange={(place) => update({ place }, 'account')}
          />
        </div>
      )}
      {needsAccount && (
        <AccountSelect
          label="Paid into"
          error={errors.account}
          accounts={active}
          value={form.accountId}
          onChange={(accountId) => update({ accountId }, 'account')}
        />
      )}
      {isRenewing && (
        <div className="grid grid-cols-[2fr_3fr] gap-3">
          <Field label="New rate (%)" error={errors.rate}>
            {({ className, ...control }) => (
              <input
                {...control}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={form.rate}
                placeholder="e.g. 9.5"
                onChange={(e) => update({ rate: e.target.value }, 'rate')}
                className={`${className} tabular-amount font-medium`}
              />
            )}
          </Field>
          <Field label="Matures next" error={errors.maturity}>
            {(control) => (
              <input
                {...control}
                type="date"
                min={isCalendarDate(form.date) ? shiftIsoDate(form.date, 1) : undefined}
                value={form.maturity}
                onChange={(e) => update({ maturity: e.target.value }, 'maturity')}
              />
            )}
          </Field>
        </div>
      )}
      <dl role="status" className="bg-subtle rounded-2xl px-3.5 py-1 divide-y divide-rule">
        {result.map((line) => (
          <div key={line.label} className="py-2.5 flex items-baseline justify-between gap-3">
            <dt className="min-w-0 text-sm text-ink-secondary break-words">{line.label}</dt>
            <dd className="tabular-amount text-[15px] font-semibold text-ink whitespace-nowrap">
              {formatMinor(line.minor, currency)}
            </dd>
          </div>
        ))}
      </dl>
    </Sheet>
  );
}
