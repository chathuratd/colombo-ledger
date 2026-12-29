import { useRef, useState } from 'react';
import {
  CURRENCIES,
  FD_INTEREST_METHOD_LABELS,
  FD_INTEREST_PAYOUT_LABELS,
  FD_RENEWAL_MODE_LABELS,
  FD_TERM_UNIT_LABELS,
  institutionKindForInvestment,
  INVESTMENT_KIND_LABELS,
  tracksUnits,
  type Account,
  type FdInterestMethod,
  type FdInterestPayout,
  type FdRenewalMode,
  type FdTermUnit,
  type Institution,
  type InstitutionKind,
  type Investment,
  type InvestmentKind,
} from '../types';
import { formatShortDate, isCalendarDate, toLocalIsoDate } from '../lib/dates';
import {
  bpsToInputString,
  calculateInterestMinor,
  computeFdEstimate,
  computeMaturityDate,
  DEFAULT_FD_REMINDER_DAYS,
  nextFdMaturityDate,
  parseRateToBps,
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
import { InstitutionPicker } from './InstitutionPicker';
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
  | 'reminderDaysBefore'
  | 'renewalMode'
  | 'maturityAccountId'
> & { id?: string };

const KINDS = Object.keys(INVESTMENT_KIND_LABELS) as InvestmentKind[];
const FD_TERM_UNITS = Object.keys(FD_TERM_UNIT_LABELS) as FdTermUnit[];
const FD_PAYOUTS = Object.keys(FD_INTEREST_PAYOUT_LABELS) as FdInterestPayout[];
const FD_RENEWALS = Object.keys(FD_RENEWAL_MODE_LABELS) as FdRenewalMode[];
const FD_METHODS = [
  { value: 'simple' as FdInterestMethod, label: 'Simple' },
  { value: 'compound' as FdInterestMethod, label: 'Compound' },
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
  investments,
  institutions,
  accounts,
  hasEntries,
  onAddInstitution,
  onSave,
}: PlanSheetProps & {
  investment?: Investment;
  investments: Investment[];
  institutions: Institution[];
  accounts: Account[];
  /** Its entries have units or not, so it can't change between kinds with and without them. */
  hasEntries: boolean;
  onAddInstitution: (name: string, kind: InstitutionKind) => Promise<string | null>;
  onSave: (payload: InvestmentPayload) => Promise<boolean>;
}) {
  const nameRef = useRef<HTMLInputElement>(null);
  const activeAccounts = accounts.filter((a) => !a.archived);
  const [initial] = useState(() => ({
    name: investment?.name ?? '',
    kind: investment?.kind ?? ('unit_trust' as InvestmentKind),
    institutionId: investment?.institutionId ?? '',
    unitsInput: investment?.openingUnitsE4 ? scaledToInputString(investment.openingUnitsE4) : '',
    costInput:
      investment && (investment.openingCostMinor > 0 || investment.openingUnitsE4 > 0)
        ? minorToInputString(investment.openingCostMinor, currency)
        : '',
    nowInput: '',
    note: investment?.note ?? '',
    // Fixed deposit details
    rateInput:
      investment?.interestRateBps !== undefined ? bpsToInputString(investment.interestRateBps) : '',
    termValueInput: investment?.termValue !== undefined ? String(investment.termValue) : '',
    termUnit: investment?.termUnit ?? ('months' as FdTermUnit),
    startDate: investment?.startDate ?? '',
    maturityDate: investment?.maturityDate ?? '',
    interestMethod: investment?.interestMethod ?? ('simple' as FdInterestMethod),
    interestPayout: investment?.interestPayout ?? ('at_maturity' as FdInterestPayout),
    renewalMode: investment?.renewalMode ?? ('manual' as FdRenewalMode),
    reminderDaysInput:
      investment?.reminderDaysBefore !== undefined
        ? String(investment.reminderDaysBefore)
        : String(DEFAULT_FD_REMINDER_DAYS),
    maturityAccountId: investment?.maturityAccountId ?? '',
  }));
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<
    Partial<
      Record<'name' | 'units' | 'cost' | 'now' | 'rate' | 'term' | 'dates' | 'reminder', string>
    >
  >({});
  const [saving, setSaving] = useState(false);

  const hasUnits = tracksUnits(form.kind);
  const isFd = form.kind === 'fixed_deposit';
  const instKind = institutionKindForInvestment(form.kind);
  const code = CURRENCIES[currency].code;
  const update = (patch: Partial<typeof form>, clears?: keyof typeof errors) => {
    setForm((prev) => ({ ...prev, ...patch }));
    if (clears) setErrors((prev) => ({ ...prev, [clears]: undefined }));
  };

  const updateTermOrStart = (
    nextStart: string,
    nextTermVal: string,
    nextTermUnit: FdTermUnit,
  ) => {
    const parsedTerm = Number.parseInt(nextTermVal, 10);
    const autoMaturity =
      isCalendarDate(nextStart) &&
      Number.isInteger(parsedTerm) &&
      parsedTerm >= 1 &&
      parsedTerm <= 36500
        ? computeMaturityDate(nextStart, parsedTerm, nextTermUnit)
        : form.maturityDate;
    setForm((prev) => ({
      ...prev,
      startDate: nextStart,
      termValueInput: nextTermVal,
      termUnit: nextTermUnit,
      maturityDate: autoMaturity,
    }));
    setErrors((prev) => ({ ...prev, term: undefined, dates: undefined }));
  };

  // Every figure is optional, so a blank one reads as "not given".
  const units = hasUnits && form.unitsInput.trim() ? parseScaled(form.unitsInput, 'the units') : null;
  const cost = form.costInput.trim() ? parseMoneyToMinor(form.costInput, currency, { allowZero: true }) : null;
  const price =
    hasUnits && form.nowInput.trim() ? parseScaled(form.nowInput, 'the price', { allowZero: true }) : null;
  const value =
    !hasUnits && form.nowInput.trim()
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

  const rate = isFd && form.rateInput.trim() ? parseRateToBps(form.rateInput) : null;
  const fdPreviewInterest =
    isFd &&
    rate?.ok &&
    costMinor !== null &&
    costMinor > 0 &&
    isCalendarDate(form.startDate) &&
    isCalendarDate(form.maturityDate) &&
    form.maturityDate > form.startDate
      ? calculateInterestMinor(
          costMinor,
          rate.bps,
          diffDaysIso(form.startDate, form.maturityDate),
          form.interestMethod,
          form.interestPayout,
        )
      : null;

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

    let termValue: number | undefined;
    let termUnit: FdTermUnit | undefined;
    let startDate: string | undefined;
    let maturityDate: string | undefined;
    let reminderDaysBefore: number | undefined;

    if (isFd) {
      if (rate && !rate.ok) next.rate = rate.error;
      if (form.termValueInput.trim()) {
        const parsedTerm = Number.parseInt(form.termValueInput.trim(), 10);
        if (
          !/^\d+$/.test(form.termValueInput.trim()) ||
          !Number.isInteger(parsedTerm) ||
          parsedTerm < 1 ||
          parsedTerm > 36500
        ) {
          next.term = 'Enter a whole number between 1 and 36,500.';
        } else {
          termValue = parsedTerm;
          termUnit = form.termUnit;
        }
      }
      if (form.startDate && !isCalendarDate(form.startDate)) {
        next.dates = 'Choose a valid start date.';
      } else {
        startDate = form.startDate || undefined;
      }
      if (form.maturityDate && !isCalendarDate(form.maturityDate)) {
        next.dates = 'Choose a valid maturity date.';
      } else {
        maturityDate = form.maturityDate || undefined;
      }
      if (startDate && maturityDate && maturityDate < startDate) {
        next.dates = 'Maturity date must be on or after the start date.';
      }
      if (form.reminderDaysInput.trim()) {
        const days = Number.parseInt(form.reminderDaysInput.trim(), 10);
        if (!/^\d+$/.test(form.reminderDaysInput.trim()) || days < 0 || days > 366) {
          next.reminder = 'Enter days between 0 and 366.';
        } else {
          reminderDaysBefore = days;
        }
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
      gainMinor: hasUnits ? 0 : value?.ok ? value.minor - openingCostMinor : (investment?.gainMinor ?? 0),
      valuedOn: isValued ? toLocalIsoDate() : investment?.valuedOn,
      note: form.note.trim() || undefined,
      interestRateBps: isFd ? (rate?.ok ? rate.bps : undefined) : undefined,
      termValue: isFd ? termValue : undefined,
      termUnit: isFd ? termUnit : undefined,
      startDate: isFd ? startDate : undefined,
      maturityDate: isFd ? maturityDate : undefined,
      interestMethod: isFd ? form.interestMethod : undefined,
      interestPayout: isFd ? form.interestPayout : undefined,
      reminderDaysBefore: isFd ? reminderDaysBefore : undefined,
      renewalMode: isFd ? form.renewalMode : undefined,
      maturityAccountId: isFd ? form.maturityAccountId || undefined : undefined,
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
              const nextKind = e.target.value as InvestmentKind;
              const prevInstKind = institutionKindForInvestment(form.kind);
              const nextInstKind = institutionKindForInvestment(nextKind);
              update({
                kind: nextKind,
                institutionId: prevInstKind === nextInstKind ? form.institutionId : '',
              });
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

      <InstitutionPicker
        kind={instKind}
        label={isFd ? 'Bank (optional)' : 'Institution (optional)'}
        hint={
          isFd
            ? 'Groups this deposit with your accounts and cards at the same bank.'
            : 'Groups investments from the same provider (e.g. CAL, NDB Wealth).'
        }
        institutions={institutions}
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
        {/* A saved one has "Update price", which also keeps the date. */}
        {!investment && (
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
        <fieldset className="space-y-3 pt-1">
          <legend className="text-[15px] font-semibold text-ink">Fixed deposit details (optional)</legend>
          <p className="!mt-1 text-[13px] text-ink-muted leading-snug">
            Used to estimate accrued interest and remind you before maturity.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Interest rate (%)" error={errors.rate}>
              {(control) => (
                <NumberInput
                  control={control}
                  value={form.rateInput}
                  placeholder="e.g. 9.5"
                  onChange={(rateInput) => update({ rateInput }, 'rate')}
                />
              )}
            </Field>
            <Field label="Remind before (days)" error={errors.reminder}>
              {(control) => (
                <NumberInput
                  control={control}
                  value={form.reminderDaysInput}
                  placeholder="7"
                  onChange={(reminderDaysInput) => update({ reminderDaysInput }, 'reminder')}
                />
              )}
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Term" error={errors.term}>
              {(control) => (
                <input
                  {...control}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={form.termValueInput}
                  placeholder="e.g. 12"
                  onChange={(e) =>
                    updateTermOrStart(form.startDate, e.target.value, form.termUnit)
                  }
                  className={`${control.className} tabular-amount font-medium`}
                />
              )}
            </Field>
            <Field label="Unit">
              {(control) => (
                <select
                  {...control}
                  value={form.termUnit}
                  onChange={(e) =>
                    updateTermOrStart(
                      form.startDate,
                      form.termValueInput,
                      e.target.value as FdTermUnit,
                    )
                  }
                >
                  {FD_TERM_UNITS.map((unit) => (
                    <option key={unit} value={unit}>
                      {FD_TERM_UNIT_LABELS[unit]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Start date">
              {(control) => (
                <input
                  {...control}
                  type="date"
                  value={form.startDate}
                  onChange={(e) =>
                    updateTermOrStart(e.target.value, form.termValueInput, form.termUnit)
                  }
                />
              )}
            </Field>
            <Field label="Maturity date" error={errors.dates}>
              {(control) => (
                <input
                  {...control}
                  type="date"
                  value={form.maturityDate}
                  onChange={(e) => update({ maturityDate: e.target.value }, 'dates')}
                />
              )}
            </Field>
          </div>
          <div className="space-y-1.5">
            <p className="text-[13px] font-semibold text-ink-secondary">Interest calculation</p>
            <Segmented
              label="Interest calculation"
              options={FD_METHODS}
              value={form.interestMethod}
              onChange={(interestMethod) => update({ interestMethod })}
            />
          </div>
          <Field label="Interest payout">
            {(control) => (
              <select
                {...control}
                value={form.interestPayout}
                onChange={(e) =>
                  update({ interestPayout: e.target.value as FdInterestPayout })
                }
              >
                {FD_PAYOUTS.map((payout) => (
                  <option key={payout} value={payout}>
                    {FD_INTEREST_PAYOUT_LABELS[payout]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field
            label="On maturity"
            hint={
              form.renewalMode === 'manual'
                ? 'Shows a reminder banner so you can renew or withdraw manually.'
                : form.renewalMode === 'auto_principal'
                  ? 'Rolls over the principal for the next term when maturity arrives.'
                  : 'Rolls over principal plus estimated interest when maturity arrives.'
            }
          >
            {(control) => (
              <select
                {...control}
                value={form.renewalMode}
                onChange={(e) =>
                  update({ renewalMode: e.target.value as FdRenewalMode })
                }
              >
                {FD_RENEWALS.map((mode) => (
                  <option key={mode} value={mode}>
                    {FD_RENEWAL_MODE_LABELS[mode]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {activeAccounts.length > 0 && (
            <Field
              label="Payout account (optional)"
              hint="Used by default when recording interest or closing this deposit."
            >
              {(control) => (
                <select
                  {...control}
                  value={form.maturityAccountId}
                  onChange={(e) => update({ maturityAccountId: e.target.value })}
                >
                  <option value="">None</option>
                  {activeAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
          {fdPreviewInterest !== null && costMinor !== null && (
            <p role="status" className="text-sm text-ink bg-subtle p-3.5 rounded-2xl leading-relaxed">
              Est. full-term interest:{' '}
              <span className="tabular-nums font-semibold">
                {formatMinor(fdPreviewInterest, currency)}
              </span>
              {form.interestPayout === 'at_maturity' && (
                <>
                  {' · '}At maturity:{' '}
                  <span className="tabular-nums font-semibold">
                    {formatMinor(costMinor + fdPreviewInterest, currency)}
                  </span>
                </>
              )}
              <span className="block text-xs text-ink-muted mt-0.5">
                {FD_INTEREST_METHOD_LABELS[form.interestMethod]}. Before any withholding tax.
              </span>
            </p>
          )}
        </fieldset>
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

export type FdActionMode = 'renew_principal' | 'renew_compound' | 'mature_close';

export interface FdMaturityPayload {
  mode: FdActionMode;
  date: string;
  accountId: string;
  interestMinor: number;
  newMaturityDate: string;
}

const FD_ACTION_OPTIONS: Array<{ value: FdActionMode; label: string }> = [
  { value: 'renew_principal', label: 'Renew principal' },
  { value: 'renew_compound', label: 'Renew + interest' },
  { value: 'mature_close', label: 'Close' },
];

/** Handles renewing or closing a maturing/matured fixed deposit. */
export function FdMaturitySheet({
  open,
  onClose,
  currency,
  errorMessage,
  holding,
  accounts,
  onConfirm,
}: PlanSheetProps & {
  holding: Holding;
  accounts: Account[];
  onConfirm: (holding: Holding, payload: FdMaturityPayload) => Promise<boolean>;
}) {
  const { investment } = holding;
  const activeAccounts = accounts.filter((a) => !a.archived);
  const [today] = useState(toLocalIsoDate);
  const estimate = computeFdEstimate(holding, today);
  const defaultInterest =
    estimate.estimatedTotalInterestMinor ?? Math.max(0, holding.gainMinor);
  const defaultNewMaturity =
    nextFdMaturityDate(investment) || computeMaturityDate(today, 12, 'months');
  const defaultAccount =
    activeAccounts.find((a) => a.id === investment.maturityAccountId)?.id ??
    activeAccounts[0]?.id ??
    '';

  const [mode, setMode] = useState<FdActionMode>(
    investment.renewalMode === 'auto_principal_interest' ? 'renew_compound' : 'renew_principal',
  );
  const [date, setDate] = useState(
    investment.maturityDate && investment.maturityDate <= today ? investment.maturityDate : today,
  );
  const [newMaturityDate, setNewMaturityDate] = useState(defaultNewMaturity);
  const [accountId, setAccountId] = useState(defaultAccount);
  const [interestInput, setInterestInput] = useState(
    defaultInterest > 0 ? minorToInputString(defaultInterest, currency) : '0',
  );
  const [errors, setErrors] = useState<Partial<Record<'interest' | 'account' | 'maturity', string>>>({});
  const [saving, setSaving] = useState(false);

  const code = CURRENCIES[currency].code;
  const needsAccount = mode === 'mature_close';
  const parsedInterest = parseMoneyToMinor(interestInput.trim() || '0', currency, {
    allowZero: true,
  });

  async function submit() {
    const next: typeof errors = {};
    if (!parsedInterest.ok) next.interest = parsedInterest.error;
    if (needsAccount && (!accountId || !activeAccounts.some((a) => a.id === accountId))) {
      next.account = 'Choose an account to receive the payout.';
    }
    if (mode !== 'mature_close' && !newMaturityDate) {
      next.maturity = 'Choose the next maturity date.';
    }
    if (Object.values(next).some(Boolean)) {
      setErrors(next);
      return;
    }
    setSaving(true);
    const saved = await onConfirm(holding, {
      mode,
      date,
      accountId,
      interestMinor: parsedInterest.ok ? parsedInterest.minor : 0,
      newMaturityDate,
    });
    setSaving(false);
    if (saved) onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Renew or close deposit"
      description={investment.name}
      closeLabel="Close maturity form"
      onSubmit={() => void submit()}
      footer={
        <SheetActions
          onCancel={onClose}
          saving={saving}
          label={mode === 'mature_close' ? 'Close deposit' : 'Renew deposit'}
        />
      }
    >
      {errorMessage && <FieldError>{errorMessage}</FieldError>}
      <div className="bg-subtle rounded-2xl p-3.5 text-sm text-ink space-y-1">
        <p className="flex justify-between gap-3">
          <span className="text-ink-muted">Principal</span>
          <span className="tabular-nums font-semibold">
            {formatMinor(estimate.principalMinor, currency)}
          </span>
        </p>
        {parsedInterest.ok && parsedInterest.minor > 0 && (
          <p className="flex justify-between gap-3">
            <span className="text-ink-muted">
              {mode === 'renew_principal' ? 'Interest to account' : 'Total with interest'}
            </span>
            <span className="tabular-nums font-semibold">
              {formatMinor(
                mode === 'renew_principal'
                  ? parsedInterest.minor
                  : estimate.principalMinor + parsedInterest.minor,
                currency,
              )}
            </span>
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <p className="text-[13px] font-semibold text-ink-secondary">Action</p>
        <Segmented
          label="Maturity action"
          options={FD_ACTION_OPTIONS}
          value={mode}
          onChange={(next) => {
            setMode(next);
            setErrors({});
          }}
        />
      </div>

      <Field label="Date">
        {(control) => (
          <input
            {...control}
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        )}
      </Field>

      {mode !== 'mature_close' && (
        <Field label="Next maturity date" error={errors.maturity}>
          {(control) => (
            <input
              {...control}
              type="date"
              value={newMaturityDate}
              onChange={(e) => {
                setNewMaturityDate(e.target.value);
                setErrors((prev) => ({ ...prev, maturity: undefined }));
              }}
            />
          )}
        </Field>
      )}

      <Field
        label={`Interest earned (${code})`}
        error={errors.interest}
        hint={
          mode === 'renew_principal'
            ? 'Leave as 0 if interest was already paid monthly/quarterly, or choose an account to log it as income.'
            : mode === 'renew_compound'
              ? 'Added into the deposit’s value as rolled-over interest.'
              : 'Logged as income when positive; principal is returned as a deposit withdrawal.'
        }
      >
        {(control) => (
          <NumberInput
            control={control}
            value={interestInput}
            placeholder="0"
            onChange={(raw) => {
              setInterestInput(raw);
              setErrors((prev) => ({ ...prev, interest: undefined }));
            }}
          />
        )}
      </Field>

      {(needsAccount || (mode === 'renew_principal' && parsedInterest.ok && parsedInterest.minor > 0)) && (
        <Field
          label={
            mode === 'mature_close'
              ? 'Pay out to account'
              : 'Record interest in account (optional)'
          }
          error={errors.account}
        >
          {(control) => (
            <select
              {...control}
              value={accountId}
              onChange={(e) => {
                setAccountId(e.target.value);
                setErrors((prev) => ({ ...prev, account: undefined }));
              }}
            >
              {mode === 'renew_principal' && <option value="">Don’t record now</option>}
              {activeAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
    </Sheet>
  );
}
