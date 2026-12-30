import { useRef, useState } from 'react';
import {
  CURRENCIES,
  FD_RENEWAL_MODE_LABELS,
  INVESTMENT_KIND_LABELS,
  tracksUnits,
  type Account,
  type FdRenewalMode,
  type Institution,
  type Investment,
  type InvestmentKind,
} from '../types';
import { formatShortDate, isCalendarDate, shiftIsoDate, toLocalIsoDate } from '../lib/dates';
import {
  addTerm,
  bpsToInputString,
  DEFAULT_REMINDER_DAYS,
  estimateInterest,
  INTEREST_PLANS,
  interestPlanOf,
  parseRateToBps,
  termBetween,
  type Term,
} from '../lib/fixedDeposits';
import { withNewValue, type Holding } from '../lib/investments';
import { priceDateProblem } from '../lib/investmentText';
import { formatMinor, minorToInputString, parseMoneyToMinor } from '../lib/money';
import { diffDaysIso } from '../lib/planning';
import {
  formatUnitPrice,
  formatUnits,
  parseScaled,
  scaledToInputString,
  valueOfUnits,
} from '../lib/units';
import { ChipPicker } from './ChipPicker';
import { GainText } from './InvestmentParts';
import { amountPlaceholder, SheetActions, type PlanSheetProps } from './PlanSheets';
import { Sheet } from './Sheet';
import { Field, FieldError, Segmented, type FieldControlProps } from './ui';

export type InvestmentPayload = Pick<
  Investment,
  | 'name'
  | 'kind'
  | 'openingUnitsE4'
  | 'openingCostMinor'
  | 'unitPriceE4'
  | 'gainMinor'
  | 'valuedOn'
  | 'note'
  | 'institutionId'
  | 'interestRateBps'
  | 'termValue'
  | 'termUnit'
  | 'startDate'
  | 'maturityDate'
  | 'interestMethod'
  | 'interestPayout'
  | 'interestTaxBps'
  | 'interestPaidTo'
  | 'reminderDaysBefore'
  | 'renewalMode'
  | 'maturityAccountId'
> & { id?: string };

const KINDS = Object.keys(INVESTMENT_KIND_LABELS) as InvestmentKind[];
const RENEWAL_MODES = Object.keys(FD_RENEWAL_MODE_LABELS) as FdRenewalMode[];

/** The usual terms, one tap away. Any other is set by its last day. */
const TERMS: Array<{ value: string; label: string; term: Term }> = [
  { value: '3 months', label: '3 months', term: { value: 3, unit: 'months' } },
  { value: '6 months', label: '6 months', term: { value: 6, unit: 'months' } },
  { value: '12 months', label: '1 year', term: { value: 12, unit: 'months' } },
  { value: '24 months', label: '2 years', term: { value: 24, unit: 'months' } },
];

const NAME_EXAMPLES: Record<InvestmentKind, string> = {
  unit_trust: 'e.g. Growth fund',
  stock: 'e.g. Company shares',
  fixed_deposit: 'e.g. One-year deposit',
  other: 'e.g. Gold',
};

function NumberInput({
  control: { className, ...control },
  value,
  placeholder,
  onChange,
}: {
  control: FieldControlProps;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <input
      {...control}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className={`${className} tabular-amount font-medium`}
    />
  );
}

/** Adds an investment with what is already held, or changes one. */
export function InvestmentSheet({
  open,
  onClose,
  currency,
  errorMessage,
  investment,
  institutionId = '',
  investments,
  institutions,
  accounts,
  hasEntries,
  onAddInstitution,
  onSave,
}: PlanSheetProps & {
  investment?: Investment;
  /** The bank or company a new one starts with. */
  institutionId?: string;
  investments: Investment[];
  institutions: Institution[];
  accounts: Account[];
  /** Its entries have units or not, so it can't change between kinds with and without them. */
  hasEntries: boolean;
  onAddInstitution: (name: string) => Promise<string | null>;
  onSave: (payload: InvestmentPayload) => Promise<boolean>;
}) {
  const nameRef = useRef<HTMLInputElement>(null);
  const today = toLocalIsoDate();
  // One archived later still shows while it is the one chosen.
  const payoutAccounts = accounts.filter(
    (a) => (!a.archived && a.type !== 'loan') || a.id === investment?.maturityAccountId,
  );
  const [initial] = useState(() => ({
    name: investment?.name ?? '',
    kind: investment?.kind ?? ('unit_trust' as InvestmentKind),
    institutionId: investment ? (investment.institutionId ?? '') : institutionId,
    unitsInput: investment?.openingUnitsE4 ? scaledToInputString(investment.openingUnitsE4) : '',
    costInput:
      investment && (investment.openingCostMinor > 0 || investment.openingUnitsE4 > 0)
        ? minorToInputString(investment.openingCostMinor, currency)
        : '',
    nowInput: '',
    note: investment?.note ?? '',
    // Fixed deposits only
    keptInput:
      investment?.kind === 'fixed_deposit' && investment.gainMinor > 0
        ? minorToInputString(investment.gainMinor, currency)
        : '',
    rateInput:
      investment?.interestRateBps === undefined ? '' : bpsToInputString(investment.interestRateBps),
    taxInput:
      investment?.interestTaxBps === undefined ? '' : bpsToInputString(investment.interestTaxBps),
    plan: interestPlanOf(investment ?? {}).id,
    startDate: investment?.startDate ?? '',
    maturityDate: investment?.maturityDate ?? '',
    renewalMode: investment?.renewalMode ?? ('manual' as FdRenewalMode),
    reminderDays: String(investment?.reminderDaysBefore ?? DEFAULT_REMINDER_DAYS),
    maturityAccountId: investment?.maturityAccountId ?? '',
  }));
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<
    Partial<
      Record<
        'name' | 'units' | 'cost' | 'now' | 'kept' | 'rate' | 'tax' | 'start' | 'maturity' | 'reminder',
        string
      >
    >
  >({});
  const [saving, setSaving] = useState(false);

  const hasUnits = tracksUnits(form.kind);
  const isFd = form.kind === 'fixed_deposit';
  const code = CURRENCIES[currency].code;
  const update = (patch: Partial<typeof form>, clears?: keyof typeof errors) => {
    setForm((prev) => ({ ...prev, ...patch }));
    if (clears) setErrors((prev) => ({ ...prev, [clears]: undefined }));
  };

  const term = termBetween(form.startDate, form.maturityDate);
  const chosenTerm = term?.unit === 'months' ? `${term.value} months` : '';
  // Moving the start keeps a usual term as long as it was.
  const changeStart = (startDate: string) => {
    const usual = TERMS.find((t) => t.value === chosenTerm);
    const maturityDate = usual && addTerm(startDate, usual.term);
    update({ startDate, ...(maturityDate && { maturityDate }) }, 'start');
    setErrors((prev) => ({ ...prev, maturity: undefined }));
  };
  const chooseTerm = (value: string) => {
    const startDate = isCalendarDate(form.startDate) ? form.startDate : today;
    update({ startDate, maturityDate: addTerm(startDate, TERMS.find((t) => t.value === value)!.term) });
    setErrors((prev) => ({ ...prev, start: undefined, maturity: undefined }));
  };

  // Every figure is optional, so a blank one reads as "not given".
  const units = hasUnits && form.unitsInput.trim() ? parseScaled(form.unitsInput, 'the units') : null;
  const cost = form.costInput.trim() ? parseMoneyToMinor(form.costInput, currency, { allowZero: true }) : null;
  const price =
    hasUnits && form.nowInput.trim() ? parseScaled(form.nowInput, 'the price', { allowZero: true }) : null;
  const value =
    !hasUnits && !isFd && form.nowInput.trim()
      ? parseMoneyToMinor(form.nowInput, currency, { allowZero: true })
      : null;
  const worthMinor = hasUnits
    ? units?.ok && price?.ok
      ? valueOfUnits(units.scaled, price.scaled, currency)
      : null
    : value?.ok
      ? value.minor
      : null;
  // Without a cost, what they are worth now is the best starting point there is.
  const costMinor = cost?.ok ? cost.minor : cost === null ? worthMinor : null;

  const plan = INTEREST_PLANS.find((p) => p.id === form.plan)!;
  const rate = isFd && form.rateInput.trim() ? parseRateToBps(form.rateInput) : null;
  const tax = isFd && form.taxInput.trim() ? parseRateToBps(form.taxInput, 100) : null;
  const kept =
    isFd && form.keptInput.trim()
      ? parseMoneyToMinor(form.keptInput, currency, { allowZero: true })
      : null;
  const termInterest =
    term && rate?.ok && costMinor && tax?.ok !== false
      ? estimateInterest(
          costMinor + (kept?.ok ? kept.minor : 0),
          rate.bps,
          diffDaysIso(form.startDate, form.maturityDate),
          plan,
          tax?.bps,
        ).netMinor
      : 0;

  async function submit() {
    const name = form.name.trim();
    const taken = investments.some(
      (i) => i.id !== investment?.id && i.name.toLowerCase() === name.toLowerCase(),
    );
    const next: typeof errors = {};
    if (!name) next.name = 'Enter a name.';
    else if (taken) next.name = `You already have an investment called “${name}”.`;
    if (units && !units.ok) next.units = units.error;
    else if (hasUnits && !units && cost) next.units = 'Enter how many units you hold.';
    if (cost && !cost.ok) next.cost = cost.error;
    else if (units?.ok && costMinor === null) {
      next.cost = investment
        ? 'Enter what they cost in total.'
        : 'Enter what they cost in total, or the price now.';
    }
    if (price && !price.ok) next.now = price.error;
    if (value && !value.ok) next.now = value.error;

    const reminder = Number(form.reminderDays.trim() || '0');
    if (isFd) {
      if (kept && !kept.ok) next.kept = kept.error;
      if (rate && !rate.ok) next.rate = rate.error;
      if (tax && !tax.ok) next.tax = tax.error;
      if (form.startDate && !isCalendarDate(form.startDate)) next.start = 'Choose a valid date.';
      if (form.maturityDate && !isCalendarDate(form.maturityDate)) next.maturity = 'Choose a valid date.';
      else if (form.maturityDate && form.startDate && form.maturityDate <= form.startDate) {
        next.maturity = 'Choose a day after it started.';
      }
      if (!Number.isInteger(reminder) || reminder < 0 || reminder > 366) {
        next.reminder = 'Use 0 to 366 days.';
      }
    }

    if (Object.values(next).some(Boolean)) {
      setErrors(next);
      return;
    }

    const openingCostMinor = costMinor ?? 0;
    const isValued = (hasUnits ? price : value) !== null;
    setSaving(true);
    const saved = await onSave({
      id: investment?.id,
      name,
      kind: form.kind,
      institutionId: form.institutionId || undefined,
      openingUnitsE4: units?.ok ? units.scaled : 0,
      openingCostMinor,
      unitPriceE4: hasUnits ? (price?.ok ? price.scaled : investment?.unitPriceE4) : undefined,
      gainMinor: hasUnits
        ? 0
        : isFd
          ? kept?.ok
            ? kept.minor
            : 0
          : value?.ok
            ? value.minor - openingCostMinor
            : (investment?.gainMinor ?? 0),
      valuedOn: isValued ? toLocalIsoDate() : investment?.valuedOn,
      note: form.note.trim() || undefined,
      ...(isFd && {
        interestRateBps: rate?.ok ? rate.bps : undefined,
        interestTaxBps: tax?.ok ? tax.bps : undefined,
        interestMethod: plan.method,
        interestPayout: plan.payout,
        interestPaidTo: investment?.interestPaidTo,
        termValue: term?.value,
        termUnit: term?.unit,
        startDate: form.startDate || undefined,
        maturityDate: form.maturityDate || undefined,
        reminderDaysBefore: reminder,
        renewalMode: form.renewalMode,
        maturityAccountId: form.maturityAccountId || undefined,
      }),
    });
    setSaving(false);
    if (saved) onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      isDirty={!saving && JSON.stringify(form) !== JSON.stringify(initial)}
      title={investment ? 'Edit investment' : 'Add investment'}
      closeLabel="Close investment form"
      initialFocusRef={investment ? undefined : nameRef}
      onSubmit={() => void submit()}
      footer={
        <SheetActions
          onCancel={onClose}
          saving={saving}
          label={investment ? 'Save investment' : 'Add investment'}
        />
      }
    >
      {errorMessage && <FieldError>{errorMessage}</FieldError>}
      <Field label="Name" error={errors.name}>
        {(control) => (
          <input
            {...control}
            ref={nameRef}
            type="text"
            autoComplete="off"
            maxLength={80}
            value={form.name}
            onChange={(e) => update({ name: e.target.value }, 'name')}
            placeholder={NAME_EXAMPLES[form.kind]}
          />
        )}
      </Field>
      <Field
        label="Type"
        hint={
          hasEntries
            ? hasUnits
              ? 'It has entries with units, so it can only be a unit trust or shares.'
              : 'Its entries have no units, so it can’t become a unit trust or shares.'
            : undefined
        }
      >
        {(control) => (
          <select
            {...control}
            value={form.kind}
            onChange={(e) => {
              update({ kind: e.target.value as InvestmentKind });
              setErrors({});
            }}
          >
            {KINDS.filter((kind) => !hasEntries || tracksUnits(kind) === hasUnits).map((kind) => (
              <option key={kind} value={kind}>
                {INVESTMENT_KIND_LABELS[kind]}
              </option>
            ))}
          </select>
        )}
      </Field>

      <ChipPicker
        label={isFd ? 'Bank (optional)' : 'Bank or company (optional)'}
        noun={isFd ? 'bank' : 'company'}
        placeholder={isFd ? 'e.g. HNB' : 'e.g. NDB Wealth'}
        optional
        items={institutions}
        recentIds={[]}
        value={form.institutionId}
        onChange={(institutionId) => update({ institutionId })}
        onCreate={onAddInstitution}
      />

      <fieldset className="space-y-3">
        <legend className="text-[15px] font-semibold text-ink">Opening balance (optional)</legend>
        <p className="!mt-1 text-[13px] text-ink-muted leading-snug">
          What you already had before you started here. It doesn’t change your accounts.
        </p>
        {hasUnits && (
          <Field label="Units you hold" error={errors.units}>
            {(control) => (
              <NumberInput
                control={control}
                value={form.unitsInput}
                placeholder="0"
                onChange={(unitsInput) => {
                  update({ unitsInput }, 'units');
                  setErrors((prev) => ({ ...prev, cost: undefined }));
                }}
              />
            )}
          </Field>
        )}
        <Field
          label={hasUnits ? `What they cost in total (${code})` : `Money put in (${code})`}
          error={errors.cost}
          hint={
            cost === null && costMinor !== null
              ? `Left blank, so ${formatMinor(costMinor, currency)} is used, with no gain or loss yet.`
              : undefined
          }
        >
          {(control) => (
            <NumberInput
              control={control}
              value={form.costInput}
              placeholder={amountPlaceholder(currency)}
              onChange={(costInput) => {
                update({ costInput }, 'cost');
                setErrors((prev) => ({ ...prev, units: undefined }));
              }}
            />
          )}
        </Field>
        {/* A saved one has "Update price", which also keeps the date. A deposit is worth what is in it. */}
        {!investment && !isFd && (
          <Field
            label={hasUnits ? `Price of one unit now (${code})` : `Worth now (${code})`}
            error={errors.now}
          >
            {(control) => (
              <NumberInput
                control={control}
                value={form.nowInput}
                placeholder={hasUnits ? 'e.g. 25.3045' : amountPlaceholder(currency)}
                onChange={(nowInput) => {
                  update({ nowInput }, 'now');
                  setErrors((prev) => ({ ...prev, cost: undefined }));
                }}
              />
            )}
          </Field>
        )}
        {worthMinor !== null && costMinor !== null && (
          <p role="status" className="text-sm text-ink bg-subtle p-3.5 rounded-2xl flex flex-wrap items-baseline gap-x-2">
            <span>
              Worth <span className="tabular-nums font-semibold">{formatMinor(worthMinor, currency)}</span> now
            </span>
            <GainText gainMinor={worthMinor - costMinor} costMinor={costMinor} currency={currency} />
          </p>
        )}
      </fieldset>

      {isFd && (
        <>
          <fieldset className="space-y-3">
            <legend className="text-[15px] font-semibold text-ink">Interest and term (optional)</legend>
            <p className="!mt-1 text-[13px] text-ink-muted leading-snug">
              Used to work out the interest and tell you when it’s due. You confirm every amount.
            </p>
            {investment && investment.gainMinor !== 0 && (
              <Field
                label={`Interest kept in it (${code})`}
                error={errors.kept}
                hint="From earlier terms that renewed with their interest. It earns interest too."
              >
                {(control) => (
                  <NumberInput
                    control={control}
                    value={form.keptInput}
                    placeholder={amountPlaceholder(currency)}
                    onChange={(keptInput) => update({ keptInput }, 'kept')}
                  />
                )}
              </Field>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Rate a year (%)" error={errors.rate}>
                {(control) => (
                  <NumberInput
                    control={control}
                    value={form.rateInput}
                    placeholder="e.g. 9.5"
                    onChange={(rateInput) => update({ rateInput }, 'rate')}
                  />
                )}
              </Field>
              <Field label="Tax on interest (%)" error={errors.tax}>
                {(control) => (
                  <NumberInput
                    control={control}
                    value={form.taxInput}
                    placeholder="None"
                    onChange={(taxInput) => update({ taxInput }, 'tax')}
                  />
                )}
              </Field>
            </div>
            <Field
              label="Interest is"
              hint={
                plan.method === 'compound'
                  ? 'It stays in the deposit and earns interest too, until maturity.'
                  : undefined
              }
            >
              {(control) => (
                <select {...control} value={form.plan} onChange={(e) => update({ plan: e.target.value })}>
                  {INTEREST_PLANS.map(({ id, label }) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <div className="space-y-1.5">
              <p className="text-[13px] font-semibold text-ink-secondary">Term</p>
              <Segmented fitLabels label="Term" options={TERMS} value={chosenTerm} onChange={chooseTerm} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Started" error={errors.start}>
                {(control) => (
                  <input
                    {...control}
                    type="date"
                    value={form.startDate}
                    onChange={(e) => changeStart(e.target.value)}
                  />
                )}
              </Field>
              <Field label="Matures" error={errors.maturity}>
                {(control) => (
                  <input
                    {...control}
                    type="date"
                    min={isCalendarDate(form.startDate) ? shiftIsoDate(form.startDate, 1) : undefined}
                    value={form.maturityDate}
                    onChange={(e) => update({ maturityDate: e.target.value }, 'maturity')}
                  />
                )}
              </Field>
            </div>
            {termInterest > 0 && (
              <p role="status" className="text-sm text-ink bg-subtle p-3.5 rounded-2xl leading-relaxed">
                About <span className="tabular-nums font-semibold">{formatMinor(termInterest, currency)}</span>{' '}
                of interest over the term{tax?.ok && tax.bps > 0 ? ', after tax' : ''}.
              </p>
            )}
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="text-[15px] font-semibold text-ink">At maturity (optional)</legend>
            <Field label="What the bank does">
              {(control) => (
                <select
                  {...control}
                  value={form.renewalMode}
                  onChange={(e) => update({ renewalMode: e.target.value as FdRenewalMode })}
                >
                  {RENEWAL_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {FD_RENEWAL_MODE_LABELS[mode]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <div className="grid grid-cols-2 gap-3 items-end">
              <Field label="Money goes to">
                {(control) => (
                  <select
                    {...control}
                    value={form.maturityAccountId}
                    onChange={(e) => update({ maturityAccountId: e.target.value })}
                  >
                    <option value="">Ask me</option>
                    {payoutAccounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Remind days before" error={errors.reminder}>
                {({ className, ...control }) => (
                  <input
                    {...control}
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={form.reminderDays}
                    onChange={(e) => update({ reminderDays: e.target.value }, 'reminder')}
                    className={`${className} tabular-amount`}
                  />
                )}
              </Field>
            </div>
          </fieldset>
        </>
      )}

      <Field label="Note (optional)">
        {(control) => (
          <input
            {...control}
            type="text"
            autoComplete="off"
            value={form.note}
            onChange={(e) => update({ note: e.target.value })}
          />
        )}
      </Field>
    </Sheet>
  );
}

/** New prices for one investment or all of them, from the same day. */
export function PricesSheet({
  open,
  onClose,
  currency,
  errorMessage,
  holdings: currentHoldings,
  onSave,
}: PlanSheetProps & {
  holdings: Holding[];
  onSave: (updated: Investment[]) => Promise<boolean>;
}) {
  // Kept as they were on opening, so nothing shifts while the sheet closes after saving.
  const [holdings] = useState(currentHoldings);
  const [today] = useState(toLocalIsoDate);
  const [date, setDate] = useState(today);
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const isSingle = holdings.length === 1;
  const singleHasUnits = isSingle && tracksUnits(holdings[0].investment.kind);
  const title = !isSingle ? 'Update prices' : singleHasUnits ? 'Update price' : 'Update value';
  const code = CURRENCIES[currency].code;

  const read = (holding: Holding) => {
    const raw = inputs[holding.investment.id] ?? '';
    if (!raw.trim()) return null;
    if (tracksUnits(holding.investment.kind)) {
      const parsed = parseScaled(raw, 'the price', { allowZero: true });
      return parsed.ok
        ? {
            ok: true as const,
            value: { priceE4: parsed.scaled },
            worthMinor: valueOfUnits(holding.unitsE4, parsed.scaled, currency),
          }
        : parsed;
    }
    const parsed = parseMoneyToMinor(raw, currency, { allowZero: true });
    return parsed.ok
      ? { ok: true as const, value: { valueMinor: parsed.minor }, worthMinor: parsed.minor }
      : parsed;
  };

  async function submit() {
    const nextErrors: Record<string, string> = {};
    const updated: Investment[] = [];
    const now = new Date().toISOString();
    for (const holding of holdings) {
      const entered = read(holding);
      if (!entered) continue;
      const problem = entered.ok ? priceDateProblem(holding, date, today) : entered.error;
      if (problem) nextErrors[holding.investment.id] = problem;
      else if (entered.ok) updated.push(withNewValue(holding, entered.value, date, now));
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    if (updated.length === 0) {
      setFormError(
        isSingle ? `Enter the new ${singleHasUnits ? 'price' : 'value'}.` : 'Enter at least one new price or value.',
      );
      return;
    }
    setSaving(true);
    const saved = await onSave(updated);
    setSaving(false);
    if (saved) onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      isDirty={!saving && Object.values(inputs).some((raw) => raw.trim() !== '')}
      title={title}
      description={isSingle ? holdings[0].investment.name : 'Leave blank what hasn’t changed'}
      closeLabel="Close price form"
      onSubmit={() => void submit()}
      footer={<SheetActions onCancel={onClose} saving={saving} label={title} />}
    >
      {errorMessage && <FieldError>{errorMessage}</FieldError>}
      <Field
        label="Date"
        hint={
          isSingle && !singleHasUnits
            ? 'The day your statement or bank shows this value.'
            : 'The day these prices are from.'
        }
      >
        {(control) => (
          <input
            {...control}
            type="date"
            max={today}
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setErrors({});
            }}
          />
        )}
      </Field>
      <div className="space-y-5">
        {holdings.map((holding) => {
          const { investment } = holding;
          const hasUnits = tracksUnits(investment.kind);
          const entered = read(holding);
          const costMinor = hasUnits ? holding.costMinor : Math.max(0, holding.netInMinor);
          const before = hasUnits
            ? holding.priceE4 === null
              ? ''
              : formatUnitPrice(holding.priceE4, currency)
            : formatMinor(holding.valueMinor, currency, { hideCurrency: true });
          return (
            <Field
              key={investment.id}
              label={
                isSingle
                  ? hasUnits
                    ? `Price of one unit (${code})`
                    : `Worth now (${code})`
                  : `${investment.name}: ${hasUnits ? 'price of one unit' : 'worth now'} (${code})`
              }
              error={errors[investment.id]}
              hint={
                entered?.ok ? (
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span>
                      {hasUnits && `${formatUnits(holding.unitsE4)}, `}worth{' '}
                      <span className="tabular-nums font-semibold text-ink">
                        {formatMinor(entered.worthMinor, currency)}
                      </span>
                    </span>
                    <GainText
                      gainMinor={entered.worthMinor - costMinor}
                      costMinor={costMinor}
                      currency={currency}
                    />
                  </span>
                ) : before ? (
                  <>
                    Was <span className="tabular-nums">{before}</span>
                    {holding.valuedOn && ` on ${formatShortDate(holding.valuedOn)}`}
                  </>
                ) : undefined
              }
            >
              {(control) => (
                <NumberInput
                  control={control}
                  value={inputs[investment.id] ?? ''}
                  placeholder={before || '0'}
                  onChange={(raw) => {
                    setInputs((prev) => ({ ...prev, [investment.id]: raw }));
                    setErrors((prev) => ({ ...prev, [investment.id]: '' }));
                    setFormError('');
                  }}
                />
              )}
            </Field>
          );
        })}
      </div>
      {formError && <FieldError>{formError}</FieldError>}
    </Sheet>
  );
}
