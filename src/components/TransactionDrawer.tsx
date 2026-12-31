import {
  AlertCircle,
  Layers,
  Mic,
  Repeat2,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  CURRENCIES,
  INVESTMENT_KIND_LABELS,
  isOwedType,
  isTradeType,
  TRANSACTION_TYPE_LABELS,
  tracksUnits,
  type Account,
  type BillType,
  type Category,
  type CategoryKind,
  type CurrencyCode,
  type Investment,
  type InvestmentKind,
  type OwedType,
  type Person,
  type TradeType,
  type TransactionDraft,
  type TransactionType,
} from '../types';
import { accountFieldLabel } from '../lib/accountGroups';
import { shiftIsoDate, toLocalIsoDate } from '../lib/dates';
import {
  accountDirection,
  validateTransactionDraft,
  type TransactionValidationResult,
} from '../lib/ledger';
import { averageCostE4, type Holding } from '../lib/investments';
import { tradeLabels } from '../lib/investmentText';
import { LOAN_TRANSFER_HINT, type PlanInfo } from '../lib/credit';
import { lowBalanceText, spendableMinor, type BalanceFor } from '../lib/lowBalance';
import { formatMinor, minorToInputString, parseMoneyToMinor } from '../lib/money';
import { describeOwedBalance } from '../lib/owedText';
import {
  fillTrade,
  formatUnitPrice,
  formatUnits,
  lastTyped,
  mulDiv,
  parseScaled,
  scaledToInputString,
  type TradeField,
} from '../lib/units';
import { AccountOptions } from './AccountOptions';
import { planText } from './CreditDetailsSheet';
import { useLeaveFor } from './DetailParts';
import { ChipPicker } from './ChipPicker';
import { Sheet } from './Sheet';
import { btnDanger, btnPrimary, btnSecondary, btnSoft, Field, Segmented } from './ui';

type EntryTab = BillType | 'owed' | 'invest';

const TYPE_OPTIONS: Array<{ value: EntryTab; label: string }> = [
  ...(['expense', 'income', 'transfer'] as BillType[]).map((value) => ({
    value,
    label: TRANSACTION_TYPE_LABELS[value],
  })),
  { value: 'owed', label: 'Owed' },
  { value: 'invest', label: 'Invest' },
];

const OWED_OPTIONS = (['gave', 'got'] as OwedType[]).map((value) => ({
  value,
  label: TRANSACTION_TYPE_LABELS[value],
}));

const INVESTMENT_KIND_OPTIONS = (Object.keys(INVESTMENT_KIND_LABELS) as InvestmentKind[]).map(
  (value) => ({ value, label: INVESTMENT_KIND_LABELS[value] }),
);

/**
 * On a new entry the price comes first, so typing the amount works out the units. A saved one keeps
 * its amount and units, and the price is what follows from them.
 */
const firstTradeOrder = (mode: 'create' | 'edit'): TradeField[] =>
  mode === 'create' ? ['price', 'amount', 'units'] : ['amount', 'units', 'price'];

const headerButton =
  'min-h-12 px-3 rounded-full text-sm font-semibold text-accent hover:bg-accent-soft active:bg-accent-soft inline-flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-45';

export function TransactionDrawer({
  isOpen,
  mode,
  initialDraft,
  accounts,
  categories,
  people,
  personBalances,
  investments,
  holdingFor,
  balanceFor,
  recentCategoryIdsByType,
  currency,
  errorMessage,
  banner,
  onClose,
  onUseVoice,
  onAddAccount,
  onAddCategory,
  onAddPerson,
  onAddInvestment,
  onSave,
  onRepeat,
  onDelete,
  planFor,
  onOpenInstallments,
}: {
  isOpen: boolean;
  mode: 'create' | 'edit';
  initialDraft: TransactionDraft;
  /** Archived ones too; they are only offered when this entry already uses them. */
  accounts: Account[];
  categories: Category[];
  /** Whoever has something open comes first. */
  people: Person[];
  /** Above zero: they owe you. */
  personBalances: Record<string, number>;
  /** The one used last comes first. */
  investments: Investment[];
  /** What is held at the end of a day, leaving one entry out of it. */
  holdingFor: (investmentId: string, dateIso: string, exceptId?: string) => Holding | undefined;
  balanceFor: BalanceFor;
  recentCategoryIdsByType: { expense: string[]; income: string[] };
  currency: CurrencyCode;
  /** Shown inside the sheet, because page-level messages sit behind it. */
  errorMessage?: string;
  banner?: ReactNode;
  onClose: () => void;
  onUseVoice: () => void;
  onAddAccount: () => void;
  /** These resolve to the new id, or null when saving failed. */
  onAddCategory: (name: string, kind: CategoryKind) => Promise<string | null>;
  onAddPerson: (name: string) => Promise<string | null>;
  onAddInvestment: (name: string, kind: InvestmentKind) => Promise<string | null>;
  /** Resolves to false when saving failed, so typed values are kept. */
  onSave: (
    payload: {
      id?: string;
      type: TransactionType;
      amountMinor: number;
      accountId: string;
      toAccountId?: string;
      categoryId?: string;
      personId?: string;
      investmentId?: string;
      unitsE4?: number;
      date: string;
      note: string;
    },
    addAnother: boolean,
  ) => Promise<boolean>;
  /** Adds the opened entry again, dated today. */
  onRepeat: (id: string) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
  /** The installments a saved entry belongs to. */
  planFor: (id: string) => PlanInfo | undefined;
  /** Opens them, or the form to convert the entry. */
  onOpenInstallments: (id: string) => void;
}) {
  const { leaveFor, onExited } = useLeaveFor(onClose);
  const [draft, setDraft] = useState<TransactionDraft>(initialDraft);
  const [tradeOrder, setTradeOrder] = useState<TradeField[]>(() => firstTradeOrder(mode));
  const [errors, setErrors] = useState<TransactionValidationResult['errors']>({});
  const [submitting, setSubmitting] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      setDraft(initialDraft);
      setTradeOrder(firstTradeOrder(mode));
      setErrors({});
      setSubmitting(false);
    }
  }, [isOpen, initialDraft, mode]);

  const currencyMeta = CURRENCIES[currency];
  const owedType = isOwedType(draft.type) ? draft.type : null;
  const tradeType = isTradeType(draft.type) ? draft.type : null;
  const investment = investments.find((i) => i.id === draft.investmentId);
  const hasUnits = Boolean(tradeType && investment && tracksUnits(investment.kind));
  const kind: CategoryKind = draft.type === 'income' ? 'income' : 'expense';
  const filteredCategories = categories.filter((c) => c.kind === kind);
  const usableAccounts = accounts.filter(
    (a) => !a.archived || a.id === initialDraft.accountId || a.id === initialDraft.toAccountId,
  );
  // Nothing is spent from a loan, so it only takes part in transfers.
  const offeredAccounts = usableAccounts.filter(
    (a) => a.type !== 'loan' || draft.type === 'transfer' || a.id === initialDraft.accountId,
  );
  const todayIso = toLocalIsoDate();
  const yesterdayIso = shiftIsoDate(todayIso, -1);

  function handleTypeSwitch(tab: EntryTab) {
    const nextType: TransactionType =
      tab === 'owed' ? (owedType ?? 'gave') : tab === 'invest' ? (tradeType ?? 'buy') : tab;
    let { categoryId, toAccountId } = draft;
    if (nextType === 'expense' || nextType === 'income') {
      const options = categories.filter((c) => c.kind === nextType);
      if (!options.some((c) => c.id === categoryId)) {
        const recent = recentCategoryIdsByType[nextType];
        categoryId =
          recent.find((id) => options.some((c) => c.id === id)) ?? options[0]?.id ?? '';
      }
    }
    if (nextType === 'transfer' && (!toAccountId || toAccountId === draft.accountId)) {
      toAccountId = usableAccounts.find((a) => a.id !== draft.accountId)?.id ?? '';
    }
    let { accountId } = draft;
    if (nextType !== 'transfer' && accounts.some((a) => a.id === accountId && a.type === 'loan')) {
      accountId = usableAccounts.find((a) => a.type !== 'loan')?.id ?? '';
    }
    const next = { ...draft, type: nextType, accountId, categoryId, toAccountId };
    if (isTradeType(nextType)) {
      if (!tradeType) chooseInvestment(draft.investmentId || investments[0]?.id || '', next);
    } else {
      // An income entry has one only when it was opened with it, or it's chosen there.
      setDraft({ ...next, investmentId: nextType === 'income' ? initialDraft.investmentId : '' });
    }
    setErrors({});
  }

  /** Takes on the latest price, unless the price already follows from a typed amount and units. */
  function chooseInvestment(investmentId: string, from: TransactionDraft = draft) {
    const next = { ...from, investmentId };
    const priceIsWorkedOut =
      tradeOrder[2] === 'price' && next.amountInput.trim() !== '' && next.unitsInput.trim() !== '';
    const latest = holdingFor(investmentId, todayIso, draft.id);
    if (priceIsWorkedOut || !latest || !tracksUnits(latest.investment.kind)) {
      setDraft(next);
      return;
    }
    const order = lastTyped(tradeOrder, 'price');
    const priceInput = latest.priceE4 ? scaledToInputString(latest.priceE4) : '';
    setTradeOrder(order);
    setDraft(fillTrade({ ...next, priceInput }, order, currency));
  }

  /** Amount, units and price stay in step: the one typed longest ago is worked out. */
  function changeTrade(field: TradeField, value: string) {
    const next = { ...draft, [`${field}Input`]: value };
    if (hasUnits) {
      const order = lastTyped(tradeOrder, field);
      setTradeOrder(order);
      setDraft(fillTrade(next, order, currency));
      setErrors((prev) => ({ ...prev, amount: undefined, units: undefined }));
    } else {
      setDraft(next);
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  }

  // Functional, because a new category or person is chosen after a save has finished.
  const update = (
    patch: Partial<TransactionDraft>,
    clears?: keyof TransactionValidationResult['errors'],
  ) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    if (clears) setErrors((prev) => ({ ...prev, [clears]: undefined }));
  };

  const account = accounts.find((a) => a.id === draft.accountId);
  const isMoneyOut = accountDirection(draft.type) < 0;
  const balanceMinor = isMoneyOut ? balanceFor(draft.accountId, draft.date, draft.id) : undefined;
  const availableMinor =
    account && balanceMinor !== undefined ? spendableMinor(account, balanceMinor) : undefined;
  const lowBalance = (() => {
    const amount = parseMoneyToMinor(draft.amountInput, currency);
    // A saved entry is only checked once something that matters here was changed.
    const isSame =
      mode === 'edit' &&
      (['type', 'amountInput', 'accountId', 'date'] as const).every((key) => draft[key] === initialDraft[key]);
    return isMoneyOut && amount.ok && !isSame
      ? lowBalanceText(account, balanceMinor, amount.minor, currency)
      : '';
  })();

  /** Where this leaves you with the person. Only for new entries: a saved one already counts. */
  const owedOutcome = (() => {
    const person = people.find((p) => p.id === draft.personId);
    if (!owedType || !person || mode === 'edit') return '';
    const before = personBalances[person.id] ?? 0;
    const parsed = parseMoneyToMinor(draft.amountInput, currency);
    if (!parsed.ok || draft.date > todayIso) return `${describeOwedBalance(person.name, before, currency)}.`;
    const after = before - accountDirection(owedType) * parsed.minor;
    return `After this, ${describeOwedBalance(person.name, after, currency).replace(/^You/, 'you')}.`;
  })();

  // As it was on the entry's day for a sale, and as it is today for what is left.
  const heldThen = tradeType ? holdingFor(draft.investmentId, draft.date, draft.id) : undefined;
  const heldNow = tradeType
    ? holdingFor(draft.investmentId, draft.date > todayIso ? draft.date : todayIso, draft.id)
    : undefined;
  const availableUnitsE4 = Math.min(heldThen?.unitsE4 ?? 0, heldNow?.unitsE4 ?? 0);

  /** What can be taken out, to show and to fill in with one tap. */
  const mostToSell = (() => {
    if (tradeType !== 'sell' || !heldNow) return undefined;
    if (hasUnits) {
      return availableUnitsE4 > 0
        ? { field: 'units' as const, input: scaledToInputString(availableUnitsE4), label: formatUnits(availableUnitsE4) }
        : undefined;
    }
    return heldNow.valueMinor > 0
      ? {
          field: 'amount' as const,
          input: minorToInputString(heldNow.valueMinor, currency),
          label: formatMinor(heldNow.valueMinor, currency),
        }
      : undefined;
  })();

  const tradeOutcome = (() => {
    const amount = parseMoneyToMinor(draft.amountInput, currency);
    if (!tradeType || !heldThen || !heldNow || !amount.ok) return '';
    const describeGain = (gainMinor: number) =>
      gainMinor === 0
        ? ''
        : ` That’s a ${gainMinor > 0 ? 'gain' : 'loss'} of ${formatMinor(Math.abs(gainMinor), currency)} on what they cost.`;
    if (!hasUnits) {
      const left = heldNow.valueMinor + (tradeType === 'buy' ? amount.minor : -amount.minor);
      return left >= 0
        ? `After this, it’s worth ${formatMinor(left, currency)}.`
        : `That’s ${formatMinor(-left, currency)} more than its last value, which counts as a gain.`;
    }
    const units = parseScaled(draft.unitsInput, 'units');
    if (!units.ok) return '';
    if (tradeType === 'buy') {
      const after = {
        ...heldNow,
        unitsE4: heldNow.unitsE4 + units.scaled,
        costMinor: heldNow.costMinor + amount.minor,
      };
      const before = averageCostE4(heldNow, currency);
      const average = averageCostE4(after, currency);
      const holds = `After this, you hold ${formatUnits(after.unitsE4)}`;
      // Something sold after that day would have taken part of this cost with it.
      if (!before || !average || draft.date < heldNow.lastDate) return `${holds}.`;
      const change =
        average === before
          ? 'the same average price'
          : `an average price of ${formatUnitPrice(average, currency)}${mode === 'create' ? ` (${formatUnitPrice(before, currency)} now)` : ''}`;
      return `${holds} at ${change}.`;
    }
    if (units.scaled > availableUnitsE4) return '';
    const costMinor = mulDiv(heldThen.costMinor, units.scaled, heldThen.unitsE4);
    return `After this, you hold ${formatUnits(heldNow.unitsE4 - units.scaled)}.${describeGain(amount.minor - costMinor)}`;
  })();

  function handleQuickBump(stepMinor: number) {
    const current =
      draft.amountInput.trim() === ''
        ? { ok: true as const, minor: 0 }
        : parseMoneyToMinor(draft.amountInput, currency, { allowZero: true });
    changeTrade('amount', minorToInputString((current.ok ? current.minor : 0) + stepMinor, currency));
    amountRef.current?.focus();
  }

  async function submitForm(addAnother: boolean) {
    const validAccounts = new Set(usableAccounts.map((a) => a.id));
    const validCategories = new Set(filteredCategories.map((c) => c.id));
    const validPeople = new Set(people.map((p) => p.id));
    const validation = validateTransactionDraft(
      draft,
      currency,
      validAccounts,
      validCategories,
      validPeople,
      { investment, availableUnitsE4 },
    );

    if (Object.keys(validation.errors).length > 0 || validation.amountMinor === undefined) {
      setErrors(validation.errors);
      // Bring the first problem into view once the messages have rendered.
      window.setTimeout(() => {
        if (validation.errors.amount) amountRef.current?.focus();
        else bodyRef.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: 'center' });
      }, 0);
      return;
    }

    setSubmitting(true);
    try {
      const saved = await onSave(
        {
          id: draft.id,
          type: draft.type,
          amountMinor: validation.amountMinor,
          accountId: draft.accountId,
          toAccountId: draft.type === 'transfer' ? draft.toAccountId : undefined,
          categoryId:
            draft.type === 'expense' || draft.type === 'income' ? draft.categoryId : undefined,
          personId: owedType ? draft.personId : undefined,
          investmentId:
            tradeType || draft.type === 'income' ? draft.investmentId || undefined : undefined,
          unitsE4: validation.unitsE4,
          date: draft.date,
          note: draft.note.trim(),
        },
        addAnother,
      );
      if (saved && addAnother) {
        setDraft({
          ...draft,
          id: undefined,
          amountInput: '',
          unitsInput: '',
          note: '',
        });
        setTradeOrder(firstTradeOrder('create'));
        setErrors({});
        amountRef.current?.focus();
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function repeat() {
    setSubmitting(true);
    await onRepeat(draft.id!);
    setSubmitting(false);
  }

  const hasAccounts = offeredAccounts.length > 0;
  const needsSecondAccountForTransfer = draft.type === 'transfer' && usableAccounts.length < 2;

  const saveDisabled = submitting || !hasAccounts || needsSecondAccountForTransfer;
  const isDirty =
    mode === 'edit'
      ? JSON.stringify(draft) !== JSON.stringify(initialDraft)
      : draft.amountInput.trim() !== '' || draft.unitsInput.trim() !== '' || draft.note.trim() !== '';

  const isSavedOnCard =
    mode === 'edit' &&
    initialDraft.type === 'expense' &&
    accounts.some((a) => a.id === initialDraft.accountId && a.type === 'card');
  const plan = isSavedOnCard && draft.id ? planFor(draft.id) : undefined;

  const accountOptions = <AccountOptions accounts={offeredAccounts} />;

  return (
    <Sheet
      open={isOpen}
      onClose={onClose}
      onExited={onExited}
      isDirty={isDirty && !submitting}
      variant="side"
      title={mode === 'edit' ? 'Edit entry' : 'Add entry'}
      closeLabel="Close entry form"
      // When editing, leave the keyboard down so the whole entry stays visible.
      initialFocusRef={mode === 'create' ? amountRef : undefined}
      onSubmit={() => void submitForm(false)}
      headerAction={
        mode === 'create' ? (
          <button type="button" onClick={onUseVoice} className={headerButton}>
            <Mic className="w-[18px] h-[18px]" aria-hidden="true" />
            Speak
          </button>
        ) : (
          // Repeats what is saved, so it steps aside while there are unsaved changes.
          !isDirty && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void repeat()}
              className={headerButton}
            >
              <Repeat2 className="w-[18px] h-[18px]" aria-hidden="true" />
              Repeat today
            </button>
          )
        )
      }
      footer={
        <>
          {mode === 'edit' && draft.id && onDelete ? (
            <button type="button" onClick={() => void onDelete(draft.id!)} className={btnDanger}>
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              Delete
            </button>
          ) : (
            <button
              type="button"
              disabled={saveDisabled}
              onClick={() => void submitForm(true)}
              className={btnSecondary}
            >
              Save + add
            </button>
          )}
          <button type="submit" disabled={saveDisabled} className={`${btnPrimary} flex-1`}>
            {submitting ? 'Saving…' : mode === 'edit' ? 'Save changes' : 'Save entry'}
          </button>
        </>
      }
    >
      <div ref={bodyRef} className="space-y-5">
        {banner}
        {errorMessage && (
          <p
            role="alert"
            className="text-sm font-medium text-expense bg-expense-soft p-3.5 rounded-2xl flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            {errorMessage}
          </p>
        )}
        {!hasAccounts && (
          <div role="alert" className="text-sm font-medium text-warning bg-warning-soft p-3.5 rounded-2xl space-y-3">
            <p>Entries need an account, such as your cash wallet or bank. Add one to get started.</p>
            <button type="button" onClick={onAddAccount} className={`${btnPrimary} w-full`}>
              Add account
            </button>
          </div>
        )}

        <div className="space-y-2">
          <Segmented
            label="Transaction type"
            options={TYPE_OPTIONS}
            value={owedType ? 'owed' : tradeType ? 'invest' : (draft.type as BillType)}
            onChange={handleTypeSwitch}
            fitLabels
          />
          {owedType && (
            <>
              <Segmented
                label="Which way the money went"
                options={OWED_OPTIONS}
                value={owedType}
                onChange={(type) => update({ type })}
              />
              <p className="text-[13px] text-ink-muted leading-snug">
                For lending, borrowing and paying back. It changes your account, but isn’t counted as
                spending or income.
              </p>
            </>
          )}
          {tradeType && (
            <>
              <Segmented
                label="Which way the money went"
                options={(['buy', 'sell'] as TradeType[]).map((value) => ({
                  value,
                  label: tradeLabels(investment?.kind)[value],
                }))}
                value={tradeType}
                onChange={(type) => {
                  update({ type });
                  setErrors({});
                }}
              />
              <p className="text-[13px] text-ink-muted leading-snug">
                {investments.length === 0
                  ? 'For money that goes into an investment now. If you already hold some, add it on the Investments page with its opening balance.'
                  : 'It changes your account and what you hold, but isn’t counted as spending or income.'}
              </p>
            </>
          )}
        </div>

        <div className="space-y-2">
          <Field label={`Amount (${currencyMeta.code})`} error={errors.amount} warning={lowBalance}>
            {({ className, ...control }) => (
              <input
                {...control}
                ref={amountRef}
                type="text"
                inputMode="decimal"
                enterKeyHint="done"
                autoComplete="off"
                value={draft.amountInput}
                onChange={(e) => changeTrade('amount', e.target.value)}
                placeholder={currencyMeta.decimals === 0 ? '0' : '0.00'}
                className={`${className} tabular-amount !min-h-16 !text-[32px] font-medium !placeholder:text-ink-muted/60 ${lowBalance ? '!text-expense' : ''}`}
              />
            )}
          </Field>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Quick amounts">
            {currencyMeta.quickStepsMinor.map((step) => (
              <button
                key={step}
                type="button"
                onClick={() => handleQuickBump(step)}
                className={`${btnSecondary} !px-1 !text-sm tabular-amount`}
              >
                +{formatMinor(step, currency, { hideCurrency: true, omitDecimalsIfWhole: true })}
              </button>
            ))}
          </div>
        </div>

        {(draft.type === 'expense' || draft.type === 'income') && (
          <ChipPicker
            key={kind}
            label="Category"
            noun="category"
            placeholder={kind === 'expense' ? 'e.g. Pet care' : 'e.g. Dividends'}
            items={filteredCategories}
            recentIds={recentCategoryIdsByType[kind]}
            value={draft.categoryId}
            error={errors.category}
            onChange={(categoryId) => update({ categoryId }, 'category')}
            onCreate={(name) => onAddCategory(name, kind)}
          />
        )}

        {owedType && (
          <div className="space-y-2">
            <ChipPicker
              label={owedType === 'gave' ? 'Who did you give it to?' : 'Who gave it to you?'}
              noun="person"
              placeholder="e.g. Nimal"
              items={people}
              recentIds={people.slice(0, 6).map((p) => p.id)}
              value={draft.personId}
              error={errors.person}
              onChange={(personId) => update({ personId }, 'person')}
              onCreate={onAddPerson}
            />
            {owedOutcome && (
              <p role="status" className="text-[13px] text-ink-muted leading-snug">
                {owedOutcome}
              </p>
            )}
          </div>
        )}

        {draft.type === 'income' && investments.length > 0 && (
          <Field label="From an investment (optional)">
            {(control) => (
              <select
                {...control}
                value={draft.investmentId}
                onChange={(e) => update({ investmentId: e.target.value })}
              >
                <option value="">No</option>
                {investments.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}

        {tradeType && (
          <div className="space-y-3">
            <ChipPicker
              label="Investment"
              noun="investment"
              placeholder="e.g. Growth fund"
              typeOptions={INVESTMENT_KIND_OPTIONS}
              items={investments}
              recentIds={investments.slice(0, 6).map((i) => i.id)}
              value={draft.investmentId}
              error={errors.investment}
              onChange={(investmentId) => {
                chooseInvestment(investmentId);
                setErrors((prev) => ({ ...prev, investment: undefined, units: undefined }));
              }}
              onCreate={(name, kind) => onAddInvestment(name, kind as InvestmentKind)}
            />
            {mostToSell && (
              <div className="flex items-center justify-between gap-3">
                <p className="min-w-0 text-[13px] text-ink-muted leading-snug">
                  {hasUnits ? 'You hold' : 'Worth'} {mostToSell.label}
                </p>
                <button
                  type="button"
                  onClick={() => changeTrade(mostToSell.field, mostToSell.input)}
                  className={`${btnSoft} shrink-0 px-4`}
                >
                  {hasUnits ? 'Sell all' : 'Take it all'}
                </button>
              </div>
            )}
            {hasUnits && (
              <div className="grid grid-cols-2 gap-2.5 items-start">
                {(
                  [
                    { field: 'units', label: 'Units', value: draft.unitsInput, placeholder: '0' },
                    {
                      field: 'price',
                      label: 'Price of one unit',
                      value: draft.priceInput,
                      placeholder: '0.00',
                    },
                  ] as const
                ).map(({ field, label, value, placeholder }) => (
                  <Field key={field} label={label} error={field === 'units' ? errors.units : undefined}>
                    {({ className, ...control }) => (
                      <input
                        {...control}
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={value}
                        placeholder={placeholder}
                        onChange={(e) => changeTrade(field, e.target.value)}
                        className={`${className} tabular-amount font-medium`}
                      />
                    )}
                  </Field>
                ))}
              </div>
            )}
            {tradeOutcome && (
              <p role="status" className="text-[13px] text-ink-muted leading-snug">
                {tradeOutcome}
              </p>
            )}
          </div>
        )}

        <Field
          label={draft.type === 'transfer' ? 'From account' : accountFieldLabel(offeredAccounts)}
          error={errors.account}
          hint={
            mode === 'create' && account && availableMinor !== undefined
              ? availableMinor >= 0
                ? `${formatMinor(availableMinor, currency)} available`
                : `${formatMinor(-availableMinor, currency)} ${account.type === 'card' ? 'over its limit' : 'below zero'}`
              : undefined
          }
        >
          {(control) => (
            <select
              {...control}
              value={draft.accountId}
              onChange={(e) => {
                setDraft({ ...draft, accountId: e.target.value });
                if (errors.account) setErrors({ ...errors, account: undefined });
              }}
            >
              {!offeredAccounts.some((a) => a.id === draft.accountId) && (
                <option value="">{hasAccounts ? 'Choose account' : 'No accounts'}</option>
              )}
              {accountOptions}
            </select>
          )}
        </Field>

        {draft.type === 'transfer' && (
          <Field
            label="To account"
            error={errors.toAccount}
            hint={
              accounts.some((a) => a.id === draft.toAccountId && a.type === 'loan')
                ? LOAN_TRANSFER_HINT
                : undefined
            }
          >
            {(control) => (
              <select
                {...control}
                value={draft.toAccountId}
                onChange={(e) => {
                  setDraft({ ...draft, toAccountId: e.target.value });
                  if (errors.toAccount) setErrors({ ...errors, toAccount: undefined });
                }}
              >
                <option value="">Choose account</option>
                {accountOptions}
              </select>
            )}
          </Field>
        )}

        {needsSecondAccountForTransfer && (
          <p role="alert" className="text-sm font-medium text-warning bg-warning-soft p-3.5 rounded-2xl">
            Add a second account to record a transfer.
          </p>
        )}

        <div className="space-y-2">
          <Field label="Date" error={errors.date}>
            {({ className, ...control }) => (
              <div className="flex gap-2">
                {[
                  { label: 'Today', iso: todayIso },
                  { label: 'Yesterday', iso: yesterdayIso },
                ].map(({ label, iso }) => (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={draft.date === iso}
                    onClick={() => {
                      setDraft({ ...draft, date: iso });
                      if (errors.date) setErrors({ ...errors, date: undefined });
                    }}
                    className={`min-h-12 px-3 rounded-2xl border text-sm whitespace-nowrap transition-colors ${
                      draft.date === iso
                        ? 'border-accent bg-accent-soft text-accent font-semibold'
                        : 'border-rule-strong/70 text-ink-secondary font-medium hover:bg-subtle'
                    }`}
                  >
                    {label}
                  </button>
                ))}
                <input
                  {...control}
                  type="date"
                  value={draft.date}
                  onChange={(e) => {
                    setDraft({ ...draft, date: e.target.value });
                    if (errors.date) setErrors({ ...errors, date: undefined });
                  }}
                  className={`${className} flex-1 !px-3`}
                />
              </div>
            )}
          </Field>
        </div>

        <Field label="Note (optional)">
          {(control) => (
            <input
              {...control}
              type="text"
              enterKeyHint="done"
              autoComplete="off"
              value={draft.note}
              onChange={(e) => setDraft({ ...draft, note: e.target.value })}
              placeholder="e.g. Tuk to Fort"
            />
          )}
        </Field>

        {/* Works on what is saved, so it steps aside while there are unsaved changes. */}
        {isSavedOnCard && !isDirty && (
          <button
            type="button"
            onClick={() => leaveFor(() => onOpenInstallments(draft.id!))}
            className={`${btnSecondary} w-full`}
          >
            <Layers className="w-4 h-4" aria-hidden="true" />
            {plan ? `See installments (${planText(plan).toLowerCase()})` : 'Convert to installments'}
          </button>
        )}
      </div>
    </Sheet>
  );
}
