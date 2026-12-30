import { useRef, useState } from 'react';
import {
  CURRENCIES,
  TRANSACTION_TYPE_LABELS,
  type Account,
  type BillType,
  type Budget,
  type Category,
  type CurrencyCode,
  type Person,
  type RecurringFrequency,
  type RecurringRule,
  type SavingsGoal,
} from '../types';
import {
  formatMonthLabel,
  formatMonthName,
  formatShortDate,
  isCalendarDate,
  shiftIsoDate,
  shiftMonthKey,
  toLocalIsoDate,
} from '../lib/dates';
import type { Holding } from '../lib/investments';
import { lowBalanceText, type BalanceFor } from '../lib/lowBalance';
import { formatMinor, minorToInputString, parseMoneyToMinor } from '../lib/money';
import {
  budgetsInForce,
  classifyRecurringStatus,
  dueDayOf,
  goalPlaceProblem,
  nextBudgetChange,
  nextDueDateAfter,
} from '../lib/planning';
import { Sheet } from './Sheet';
import { btnPrimary, btnSecondary, Field, FieldError, Segmented } from './ui';

export interface BudgetPayload {
  categoryId: string;
  month: string;
  limitMinor: number;
  onlyThisMonth: boolean;
}

export interface RecurringPayload {
  id?: string;
  title: string;
  type: BillType;
  amountMinor: number;
  accountId: string;
  toAccountId?: string;
  categoryId?: string;
  frequency: RecurringFrequency;
  nextDueDate: string;
  dueDay?: number;
  reminderDaysBefore: number;
}

export interface BillRecord {
  amountMinor: number;
  accountId: string;
  date: string;
}

export interface PersonPayload {
  id?: string;
  name: string;
  openingBalanceMinor: number;
  note?: string;
}

export interface GoalPayload {
  id?: string;
  name: string;
  targetMinor: number;
  savedMinor: number;
  targetDate?: string;
  accountId?: string;
  investmentId?: string;
  followsBalance: boolean;
  note?: string;
}

/**
 * Each sheet reads its starting values once, so give it a new `key` every time it opens.
 * `onSave` resolves to false when saving failed; the sheet then stays open with the input.
 */
export interface PlanSheetProps {
  open: boolean;
  onClose: () => void;
  currency: CurrencyCode;
  errorMessage?: string;
}

export const POSITIVE = { allowNegative: false, allowZero: false };

export const amountPlaceholder = (currency: CurrencyCode) =>
  CURRENCIES[currency].decimals === 0 ? '0' : '0.00';

export function SheetActions({
  onCancel,
  saving,
  label,
}: {
  onCancel: () => void;
  saving: boolean;
  label: string;
}) {
  return (
    <>
      <button type="button" onClick={onCancel} className={btnSecondary}>
        Cancel
      </button>
      <button type="submit" disabled={saving} className={`${btnPrimary} flex-1`}>
        {saving ? 'Saving…' : label}
      </button>
    </>
  );
}

/* ---------- Budget ---------- */

export function BudgetSheet({
  open,
  onClose,
  currency,
  errorMessage,
  budget,
  budgets,
  month,
  expenseCategories,
  onSave,
}: PlanSheetProps & {
  /** The one being edited. It may have been set in an earlier month. */
  budget?: Budget;
  budgets: Budget[];
  month: string;
  expenseCategories: Category[];
  onSave: (payload: BudgetPayload) => Promise<boolean>;
}) {
  const inForce = budgetsInForce(budgets, month);
  const [categoryId, setCategoryId] = useState(
    () =>
      budget?.categoryId ??
      expenseCategories.find((c) => !inForce.some((b) => b.categoryId === c.id))?.id ??
      expenseCategories[0]?.id ??
      '',
  );
  const [initialLimit] = useState(() =>
    budget ? minorToInputString(budget.limitMinor, currency) : '',
  );
  const [limitInput, setLimitInput] = useState(initialLimit);
  const [scope, setScope] = useState<'onward' | 'month'>('onward');
  const [errors, setErrors] = useState<{ category?: string; limit?: string }>({});
  const [saving, setSaving] = useState(false);

  const current = inForce.find((b) => b.categoryId === categoryId);
  const monthName = formatMonthName(month);
  const nextChange = nextBudgetChange(budgets, categoryId, month);
  const scopeHint =
    scope === 'month'
      ? nextChange?.month === shiftMonthKey(month, 1)
        ? `Other months keep the limits they have.`
        : current
          ? `Later months stay at ${formatMinor(current.limitMinor, currency)}.`
          : 'Later months have no budget for this category.'
      : nextChange
        ? `Lasts until ${formatMonthLabel(nextChange.month)}, ${
            nextChange.limitMinor > 0 ? 'which has its own limit' : 'when this budget ends'
          }.`
        : 'Carries over every month until you change it.';

  async function submit() {
    const parsed = parseMoneyToMinor(limitInput, currency, POSITIVE);
    if (!categoryId || !parsed.ok) {
      setErrors({
        category: categoryId ? undefined : 'Choose an expense category.',
        limit: parsed.ok ? undefined : parsed.error,
      });
      return;
    }
    setSaving(true);
    const saved = await onSave({
      categoryId,
      month,
      limitMinor: parsed.minor,
      onlyThisMonth: scope === 'month',
    });
    setSaving(false);
    if (saved) onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      isDirty={!saving && limitInput !== initialLimit}
      title={budget ? 'Edit budget' : 'Add budget'}
      description={formatMonthLabel(month)}
      closeLabel="Close budget form"
      onSubmit={() => void submit()}
      footer={<SheetActions onCancel={onClose} saving={saving} label="Save budget" />}
    >
      {errorMessage && <FieldError>{errorMessage}</FieldError>}
      <Field
        label="Category"
        error={errors.category}
        hint={
          !budget && current
            ? 'This category already has a budget. Saving replaces its limit.'
            : undefined
        }
      >
        {(control) => (
          <select
            {...control}
            value={categoryId}
            disabled={Boolean(budget)}
            onChange={(e) => {
              setCategoryId(e.target.value);
              setErrors({ ...errors, category: undefined });
            }}
          >
            {expenseCategories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label={`Monthly limit (${CURRENCIES[currency].code})`} error={errors.limit}>
        {({ className, ...control }) => (
          <input
            {...control}
            type="text"
            inputMode="decimal"
            enterKeyHint="done"
            autoComplete="off"
            value={limitInput}
            onChange={(e) => {
              setLimitInput(e.target.value);
              setErrors({ ...errors, limit: undefined });
            }}
            placeholder={amountPlaceholder(currency)}
            className={`${className} tabular-amount !min-h-14 !text-2xl font-medium`}
          />
        )}
      </Field>
      <div className="space-y-1.5">
        <Segmented
          label="Which months this limit is for"
          options={[
            { value: 'onward' as const, label: `From ${monthName} on` },
            { value: 'month' as const, label: `Only ${monthName}` },
          ]}
          value={scope}
          onChange={setScope}
        />
        <p role="status" className="text-[13px] text-ink-muted leading-snug">
          {scopeHint}
        </p>
      </div>
    </Sheet>
  );
}

/* ---------- Bills and recurring entries ---------- */

const TYPE_OPTIONS = (['expense', 'income', 'transfer'] as BillType[]).map((value) => ({
  value,
  label: TRANSACTION_TYPE_LABELS[value],
}));

type RecurringErrors = Partial<
  Record<'title' | 'amount' | 'account' | 'toAccount' | 'category' | 'date' | 'reminder', string>
>;

export function RecurringSheet({
  open,
  onClose,
  currency,
  errorMessage,
  rule,
  accounts,
  categories,
  onSave,
}: PlanSheetProps & {
  rule?: RecurringRule;
  accounts: Account[];
  categories: Category[];
  onSave: (payload: RecurringPayload) => Promise<boolean>;
}) {
  const categoriesFor = (type: BillType) =>
    type === 'transfer' ? [] : categories.filter((c) => c.kind === type);

  const [initial] = useState(() => ({
    title: rule?.title ?? '',
    type: rule?.type ?? ('expense' as BillType),
    amountInput: rule ? minorToInputString(rule.amountMinor, currency) : '',
    accountId: rule?.accountId ?? accounts[0]?.id ?? '',
    toAccountId: rule ? rule.toAccountId ?? '' : accounts[1]?.id ?? '',
    categoryId: rule ? rule.categoryId ?? '' : categoriesFor('expense')[0]?.id ?? '',
    frequency: rule?.frequency ?? ('monthly' as RecurringFrequency),
    dueDate: rule?.nextDueDate ?? toLocalIsoDate(),
    monthEnd: rule ? dueDayOf(rule) === 31 : false,
    reminderDays: String(rule?.reminderDaysBefore ?? 3),
  }));
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<RecurringErrors>({});
  const [saving, setSaving] = useState(false);

  const update = (patch: Partial<typeof form>, clears?: keyof RecurringErrors) => {
    setForm({ ...form, ...patch });
    if (clears) setErrors({ ...errors, [clears]: undefined });
  };

  const isTransfer = form.type === 'transfer';

  // The date alone can't say "the 31st" in a shorter month, so remember the day it stands for.
  const pickedDay = Number(form.dueDate.slice(8, 10));
  const isMonthEnd =
    isCalendarDate(form.dueDate) && shiftIsoDate(form.dueDate, 1).slice(8, 10) === '01';
  const asksMonthEnd = form.frequency === 'monthly' && isMonthEnd && pickedDay < 31;
  const keptDay = rule && form.dueDate === initial.dueDate ? dueDayOf(rule) : undefined;
  const dueDay =
    form.frequency === 'weekly'
      ? undefined
      : asksMonthEnd && form.monthEnd
        ? 31
        : keptDay && !(asksMonthEnd && keptDay === 31)
          ? keptDay
          : pickedDay;

  async function submit() {
    const next: RecurringErrors = {};
    const title = form.title.trim();
    const parsed = parseMoneyToMinor(form.amountInput, currency, POSITIVE);
    const reminder = Number(form.reminderDays.trim() || '0');
    if (!title) next.title = 'Enter a name, like “Water bill”.';
    if (!parsed.ok) next.amount = parsed.error;
    if (!form.accountId) next.account = 'Choose an account.';
    if (isTransfer && (!form.toAccountId || form.toAccountId === form.accountId)) {
      next.toAccount = 'Choose a different destination account.';
    }
    if (!isTransfer && !form.categoryId) next.category = 'Choose a category.';
    if (!isCalendarDate(form.dueDate)) next.date = 'Choose a valid date.';
    if (!Number.isInteger(reminder) || reminder < 0 || reminder > 30) {
      next.reminder = 'Enter 0 to 30 days.';
    }
    if (!parsed.ok || Object.keys(next).length > 0) {
      setErrors(next);
      return;
    }

    setSaving(true);
    const saved = await onSave({
      id: rule?.id,
      title,
      type: form.type,
      amountMinor: parsed.minor,
      accountId: form.accountId,
      toAccountId: isTransfer ? form.toAccountId : undefined,
      categoryId: isTransfer ? undefined : form.categoryId,
      frequency: form.frequency,
      nextDueDate: form.dueDate,
      dueDay,
      reminderDaysBefore: reminder,
    });
    setSaving(false);
    if (saved) onClose();
  }

  const accountOptions = accounts.map((acc) => (
    <option key={acc.id} value={acc.id}>
      {acc.name}
    </option>
  ));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      isDirty={!saving && JSON.stringify(form) !== JSON.stringify(initial)}
      widthClass="md:max-w-[520px]"
      title={rule ? 'Edit recurring entry' : 'Add bill or income'}
      closeLabel="Close recurring form"
      onSubmit={() => void submit()}
      footer={<SheetActions onCancel={onClose} saving={saving} label="Save" />}
    >
      {errorMessage && <FieldError>{errorMessage}</FieldError>}
      <Segmented
        label="Type"
        options={TYPE_OPTIONS}
        value={form.type}
        onChange={(type) => update({ type, categoryId: categoriesFor(type)[0]?.id ?? '' }, 'category')}
      />
      <Field label="Name" error={errors.title}>
        {(control) => (
          <input
            {...control}
            type="text"
            autoComplete="off"
            value={form.title}
            onChange={(e) => update({ title: e.target.value }, 'title')}
            placeholder="e.g. Water bill"
          />
        )}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={`Amount (${CURRENCIES[currency].code})`} error={errors.amount}>
          {({ className, ...control }) => (
            <input
              {...control}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={form.amountInput}
              onChange={(e) => update({ amountInput: e.target.value }, 'amount')}
              placeholder={amountPlaceholder(currency)}
              className={`${className} tabular-amount font-medium`}
            />
          )}
        </Field>
        <Field label="Repeats">
          {(control) => (
            <select
              {...control}
              value={form.frequency}
              onChange={(e) => update({ frequency: e.target.value as RecurringFrequency })}
            >
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
          )}
        </Field>
      </div>
      <Field label={isTransfer ? 'From account' : 'Account'} error={errors.account}>
        {(control) => (
          <select
            {...control}
            value={form.accountId}
            onChange={(e) => update({ accountId: e.target.value }, 'account')}
          >
            {accountOptions}
          </select>
        )}
      </Field>
      {isTransfer ? (
        <Field label="To account" error={errors.toAccount}>
          {(control) => (
            <select
              {...control}
              value={form.toAccountId}
              onChange={(e) => update({ toAccountId: e.target.value }, 'toAccount')}
            >
              <option value="">Choose account</option>
              {accountOptions}
            </select>
          )}
        </Field>
      ) : (
        <Field label="Category" error={errors.category}>
          {(control) => (
            <select
              {...control}
              value={form.categoryId}
              onChange={(e) => update({ categoryId: e.target.value }, 'category')}
            >
              {!form.categoryId && <option value="">Choose category</option>}
              {categoriesFor(form.type).map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Next due" error={errors.date}>
          {(control) => (
            <input
              {...control}
              type="date"
              value={form.dueDate}
              onChange={(e) => update({ dueDate: e.target.value }, 'date')}
            />
          )}
        </Field>
        <Field label="Remind days before" error={errors.reminder}>
          {(control) => (
            <input
              {...control}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={form.reminderDays}
              onChange={(e) => update({ reminderDays: e.target.value }, 'reminder')}
            />
          )}
        </Field>
      </div>
      {asksMonthEnd && (
        <label className="-mt-2 min-h-12 flex items-center gap-3 text-[15px] text-ink cursor-pointer">
          <input
            type="checkbox"
            checked={form.monthEnd}
            onChange={(e) => update({ monthEnd: e.target.checked })}
            className="size-5 shrink-0 accent-accent"
          />
          Always due on the last day of the month
        </label>
      )}
      {form.frequency === 'monthly' && !asksMonthEnd && (dueDay ?? 0) > 28 && (
        <p className="-mt-2 text-[13px] text-ink-muted leading-snug">
          Due on day {dueDay}. Shorter months use their last day.
        </p>
      )}
    </Sheet>
  );
}

/* ---------- Savings goal ---------- */

export function GoalSheet({
  open,
  onClose,
  currency,
  errorMessage,
  goal,
  goals,
  accounts,
  balances,
  holdings,
  onSave,
}: PlanSheetProps & {
  goal?: SavingsGoal;
  goals: SavingsGoal[];
  accounts: Account[];
  balances: Record<string, number>;
  /** Investments a goal can be kept in. */
  holdings: Holding[];
  onSave: (payload: GoalPayload) => Promise<boolean>;
}) {
  const [initial] = useState(() => ({
    name: goal?.name ?? '',
    targetInput: goal ? minorToInputString(goal.targetMinor, currency) : '',
    savedInput: goal ? minorToInputString(goal.savedMinor, currency) : '',
    targetDate: goal?.targetDate ?? '',
    /** An account's id, or an investment's with "inv " in front. */
    place: goal?.investmentId ? `inv ${goal.investmentId}` : (goal?.accountId ?? ''),
    countsAll: Boolean(goal?.accountId && goal.followsBalance),
    note: goal?.note ?? '',
  }));
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<
    Partial<Record<'name' | 'target' | 'saved' | 'place', string>>
  >({});
  const [saving, setSaving] = useState(false);

  const account = accounts.find((a) => a.id === form.place);
  const holding = holdings.find((h) => `inv ${h.investment.id}` === form.place);
  // An investment can't be split between goals, so a goal kept in one always follows it.
  const follows = Boolean(holding || (account && form.countsAll));
  const followedMinor = holding?.valueMinor ?? Math.max(0, balances[form.place] ?? 0);

  async function submit() {
    const name = form.name.trim();
    const target = parseMoneyToMinor(form.targetInput, currency, POSITIVE);
    const saved = follows
      ? { ok: true as const, minor: followedMinor }
      : parseMoneyToMinor(form.savedInput.trim() || '0', currency, {
          allowNegative: false,
          allowZero: true,
        });
    const place = {
      accountId: account?.id,
      investmentId: holding?.investment.id,
      followsBalance: follows,
    };
    const placeProblem = goalPlaceProblem(goals, { id: goal?.id, ...place });
    if (!name || !target.ok || !saved.ok || placeProblem) {
      setErrors({
        name: name ? undefined : 'Enter a name for this goal.',
        target: target.ok ? undefined : target.error,
        saved: saved.ok ? undefined : saved.error,
        place: placeProblem || undefined,
      });
      return;
    }
    setSaving(true);
    const stored = await onSave({
      id: goal?.id,
      name,
      targetMinor: target.minor,
      savedMinor: saved.minor,
      targetDate: form.targetDate || undefined,
      ...place,
      note: form.note.trim() || undefined,
    });
    setSaving(false);
    if (stored) onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      isDirty={!saving && JSON.stringify(form) !== JSON.stringify(initial)}
      widthClass="md:max-w-[500px]"
      title={goal ? 'Edit goal' : 'Add goal'}
      closeLabel="Close goal form"
      onSubmit={() => void submit()}
      footer={<SheetActions onCancel={onClose} saving={saving} label="Save goal" />}
    >
      {errorMessage && <FieldError>{errorMessage}</FieldError>}
      <Field label="Goal name" error={errors.name}>
        {(control) => (
          <input
            {...control}
            type="text"
            autoComplete="off"
            value={form.name}
            onChange={(e) => {
              setForm({ ...form, name: e.target.value });
              setErrors({ ...errors, name: undefined });
            }}
            placeholder="e.g. Emergency fund"
          />
        )}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={`Target (${CURRENCIES[currency].code})`} error={errors.target}>
          {({ className, ...control }) => (
            <input
              {...control}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={form.targetInput}
              onChange={(e) => {
                setForm({ ...form, targetInput: e.target.value });
                setErrors({ ...errors, target: undefined });
              }}
              placeholder={amountPlaceholder(currency)}
              className={`${className} tabular-amount font-medium`}
            />
          )}
        </Field>
        <Field label="Saved so far" error={errors.saved}>
          {({ className, ...control }) => (
            <input
              {...control}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              disabled={follows}
              value={follows ? minorToInputString(followedMinor, currency) : form.savedInput}
              onChange={(e) => {
                setForm({ ...form, savedInput: e.target.value });
                setErrors({ ...errors, saved: undefined });
              }}
              placeholder={amountPlaceholder(currency)}
              className={`${className} tabular-amount font-medium`}
            />
          )}
        </Field>
      </div>
      <Field
        label="Kept in"
        error={errors.place}
        hint={
          follows
            ? `The goal always matches ${
                holding ? `what ${holding.investment.name} is worth` : `the balance of ${account!.name}`
              }, so there’s nothing to update.`
            : 'Savings in one of your accounts are left out of “safe to spend”.'
        }
      >
        {(control) => (
          <select
            {...control}
            value={form.place}
            onChange={(e) => {
              setForm({ ...form, place: e.target.value });
              setErrors({ ...errors, place: undefined, saved: undefined });
            }}
          >
            <option value="">Somewhere else</option>
            {accounts.length > 0 && (
              <optgroup label="Accounts">
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </optgroup>
            )}
            {holdings.length > 0 && (
              <optgroup label="Investments">
                {holdings.map(({ investment }) => (
                  <option key={investment.id} value={`inv ${investment.id}`}>
                    {investment.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        )}
      </Field>
      {account && (
        <label className="-mt-2 min-h-12 flex items-center gap-3 text-[15px] text-ink cursor-pointer">
          <input
            type="checkbox"
            checked={form.countsAll}
            onChange={(e) => {
              setForm({ ...form, countsAll: e.target.checked });
              setErrors({ ...errors, place: undefined, saved: undefined });
            }}
            className="size-5 shrink-0 accent-accent"
          />
          Count everything in this account
        </label>
      )}
      <Field
        label="Target date (optional)"
        hint="With a date, the plan shows how much to save each month."
      >
        {(control) => (
          <input
            {...control}
            type="date"
            value={form.targetDate}
            onChange={(e) => setForm({ ...form, targetDate: e.target.value })}
          />
        )}
      </Field>
      <Field label="Note (optional)">
        {(control) => (
          <input
            {...control}
            type="text"
            autoComplete="off"
            value={form.note}
            onChange={(e) => setForm({ ...form, note: e.target.value })}
          />
        )}
      </Field>
    </Sheet>
  );
}

/* ---------- Add to or withdraw from a goal ---------- */

export function GoalFundsSheet({
  open,
  onClose,
  currency,
  errorMessage,
  goal,
  onAdjust,
}: PlanSheetProps & {
  goal: SavingsGoal;
  onAdjust: (goal: SavingsGoal, deltaMinor: number) => Promise<boolean>;
}) {
  const [direction, setDirection] = useState<'add' | 'withdraw'>('add');
  const [amountInput, setAmountInput] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit() {
    const parsed = parseMoneyToMinor(amountInput, currency, POSITIVE);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    if (direction === 'withdraw' && parsed.minor > goal.savedMinor) {
      setError(`You can withdraw up to ${formatMinor(goal.savedMinor, currency)}.`);
      return;
    }
    setSaving(true);
    const saved = await onAdjust(goal, direction === 'add' ? parsed.minor : -parsed.minor);
    setSaving(false);
    if (saved) onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      isDirty={!saving && amountInput.trim() !== ''}
      title={goal.name}
      description={`${formatMinor(goal.savedMinor, currency)} saved so far`}
      closeLabel="Close goal funds"
      onSubmit={() => void submit()}
      footer={
        <SheetActions
          onCancel={onClose}
          saving={saving}
          label={direction === 'add' ? 'Add money' : 'Withdraw money'}
        />
      }
    >
      {errorMessage && <FieldError>{errorMessage}</FieldError>}
      <Segmented
        label="Add or withdraw"
        options={[
          { value: 'add' as const, label: 'Add' },
          { value: 'withdraw' as const, label: 'Withdraw' },
        ]}
        value={direction}
        onChange={(next) => {
          setDirection(next);
          setError('');
        }}
      />
      <Field
        label={`Amount (${CURRENCIES[currency].code})`}
        error={error}
        hint="This updates the goal only. Account balances stay the same."
      >
        {({ className, ...control }) => (
          <input
            {...control}
            type="text"
            inputMode="decimal"
            enterKeyHint="done"
            autoComplete="off"
            value={amountInput}
            onChange={(e) => {
              setAmountInput(e.target.value);
              setError('');
            }}
            placeholder={amountPlaceholder(currency)}
            className={`${className} tabular-amount !min-h-14 !text-2xl font-medium`}
          />
        )}
      </Field>
    </Sheet>
  );
}

/* ---------- Record a bill ---------- */

/** Bills like electricity change every month, so the amount can be set as it is recorded. */
export function RecordBillSheet({
  open,
  onClose,
  currency,
  errorMessage,
  rule,
  accounts,
  balanceFor,
  onRecord,
}: PlanSheetProps & {
  rule: RecurringRule;
  accounts: Account[];
  balanceFor: BalanceFor;
  onRecord: (rule: RecurringRule, record: BillRecord) => Promise<boolean>;
}) {
  const [initial] = useState(() => ({
    amountInput: minorToInputString(rule.amountMinor, currency),
    accountId: rule.accountId,
    date: toLocalIsoDate(),
  }));
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Partial<Record<'amount' | 'account' | 'date', string>>>({});
  const [saving, setSaving] = useState(false);
  const toAccount = accounts.find((a) => a.id === rule.toAccountId);
  const parsedAmount = parseMoneyToMinor(form.amountInput, currency, POSITIVE);
  const isDifferent = parsedAmount.ok && parsedAmount.minor !== rule.amountMinor;
  const lowBalance =
    rule.type !== 'income' && parsedAmount.ok
      ? lowBalanceText(
          accounts.find((a) => a.id === form.accountId),
          balanceFor(form.accountId, form.date),
          parsedAmount.minor,
          currency,
        )
      : '';

  async function submit() {
    const next: typeof errors = {};
    if (!parsedAmount.ok) next.amount = parsedAmount.error;
    if (form.accountId === rule.toAccountId) next.account = 'Choose two different accounts.';
    if (!isCalendarDate(form.date)) next.date = 'Choose a valid date.';
    if (!parsedAmount.ok || Object.keys(next).length > 0) {
      setErrors(next);
      return;
    }
    setSaving(true);
    const saved = await onRecord(rule, {
      amountMinor: parsedAmount.minor,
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
      title={`Record ${rule.title}`}
      description={`${classifyRecurringStatus(rule).label} · next one ${formatShortDate(nextDueDateAfter(rule))}`}
      closeLabel="Close bill form"
      onSubmit={() => void submit()}
      footer={
        <SheetActions
          onCancel={onClose}
          saving={saving}
          label={rule.type === 'income' ? 'Record income' : 'Record'}
        />
      }
    >
      {errorMessage && <FieldError>{errorMessage}</FieldError>}
      <Field
        label={`Amount (${CURRENCIES[currency].code})`}
        error={errors.amount}
        warning={lowBalance}
        hint={
          isDifferent
            ? `Only for this time. It’s planned at ${formatMinor(rule.amountMinor, currency)}.`
            : undefined
        }
      >
        {({ className, ...control }) => (
          <input
            {...control}
            type="text"
            inputMode="decimal"
            enterKeyHint="done"
            autoComplete="off"
            value={form.amountInput}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, amountInput: e.target.value }));
              setErrors((prev) => ({ ...prev, amount: undefined }));
            }}
            placeholder={amountPlaceholder(currency)}
            className={`${className} tabular-amount !min-h-14 !text-2xl font-medium ${lowBalance ? '!text-expense' : ''}`}
          />
        )}
      </Field>
      <Field
        label={rule.type === 'transfer' ? 'From account' : 'Account'}
        error={errors.account}
        hint={toAccount ? `Goes to ${toAccount.name}.` : undefined}
      >
        {(control) => (
          <select
            {...control}
            value={form.accountId}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, accountId: e.target.value }));
              setErrors((prev) => ({ ...prev, account: undefined }));
            }}
          >
            {accounts
              .filter((a) => (!a.archived && a.type !== 'loan') || a.id === rule.accountId)
              .map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
          </select>
        )}
      </Field>
      <Field label="Date" error={errors.date}>
        {(control) => (
          <input
            {...control}
            type="date"
            value={form.date}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, date: e.target.value }));
              setErrors((prev) => ({ ...prev, date: undefined }));
            }}
          />
        )}
      </Field>
    </Sheet>
  );
}

/* ---------- Someone you lend to or borrow from ---------- */

export function PersonSheet({
  open,
  onClose,
  currency,
  errorMessage,
  person,
  people,
  onSave,
}: PlanSheetProps & {
  person?: Person;
  people: Person[];
  onSave: (payload: PersonPayload) => Promise<boolean>;
}) {
  const nameRef = useRef<HTMLInputElement>(null);
  const [initial] = useState(() => ({
    name: person?.name ?? '',
    direction: (person?.openingBalanceMinor ?? 0) < 0 ? ('you' as const) : ('them' as const),
    openingInput: person?.openingBalanceMinor
      ? minorToInputString(Math.abs(person.openingBalanceMinor), currency)
      : '',
    note: person?.note ?? '',
  }));
  const [form, setForm] = useState<{
    name: string;
    direction: 'them' | 'you';
    openingInput: string;
    note: string;
  }>(initial);
  const [errors, setErrors] = useState<{ name?: string; opening?: string }>({});
  const [saving, setSaving] = useState(false);

  async function submit() {
    const name = form.name.trim();
    const opening = parseMoneyToMinor(form.openingInput.trim() || '0', currency, {
      allowNegative: false,
      allowZero: true,
    });
    const taken = people.some(
      (p) => p.id !== person?.id && p.name.toLowerCase() === name.toLowerCase(),
    );
    if (!name || taken || !opening.ok) {
      setErrors({
        name: !name ? 'Enter a name.' : taken ? `You already have someone called “${name}”.` : undefined,
        opening: opening.ok ? undefined : opening.error,
      });
      return;
    }
    setSaving(true);
    const saved = await onSave({
      id: person?.id,
      name,
      openingBalanceMinor: form.direction === 'them' ? opening.minor : -opening.minor || 0,
      note: form.note.trim() || undefined,
    });
    setSaving(false);
    if (saved) onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      isDirty={!saving && JSON.stringify(form) !== JSON.stringify(initial)}
      title={person ? 'Edit person' : 'Add person'}
      closeLabel="Close person form"
      initialFocusRef={person ? undefined : nameRef}
      onSubmit={() => void submit()}
      footer={
        <SheetActions onCancel={onClose} saving={saving} label={person ? 'Save person' : 'Add person'} />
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
            value={form.name}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, name: e.target.value }));
              setErrors((prev) => ({ ...prev, name: undefined }));
            }}
            placeholder="e.g. Nimal"
          />
        )}
      </Field>
      <div className="space-y-2">
        <p className="text-[13px] font-semibold text-ink-secondary">Owed from before (optional)</p>
        <Segmented
          label="Who owed whom"
          options={[
            { value: 'them' as const, label: 'They owe me' },
            { value: 'you' as const, label: 'I owe them' },
          ]}
          value={form.direction}
          onChange={(direction) => setForm((prev) => ({ ...prev, direction }))}
        />
        <Field
          label={`Amount (${CURRENCIES[currency].code})`}
          error={errors.opening}
          hint="Only what was already owed before you started here. It doesn’t change your accounts."
        >
          {({ className, ...control }) => (
            <input
              {...control}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={form.openingInput}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, openingInput: e.target.value }));
                setErrors((prev) => ({ ...prev, opening: undefined }));
              }}
              placeholder={amountPlaceholder(currency)}
              className={`${className} tabular-amount font-medium`}
            />
          )}
        </Field>
      </div>
      <Field label="Note (optional)">
        {(control) => (
          <input
            {...control}
            type="text"
            autoComplete="off"
            value={form.note}
            onChange={(e) => setForm((prev) => ({ ...prev, note: e.target.value }))}
          />
        )}
      </Field>
    </Sheet>
  );
}
