import { useState } from 'react';
import {
  CURRENCIES,
  type Account,
  type Category,
  type InstallmentPlan,
  type Transaction,
} from '../types';
import {
  addMonths,
  firstPaymentDate,
  hasStatement,
  lastOnDay,
  MAX_MONTHS,
  MIN_MONTHS,
  monthlyMinor,
  planTotal,
  type CardInfo,
  type CreditEntry,
  type LoanInfo,
  type LoanPayment,
  type PlanInfo,
} from '../lib/credit';
import { formatDateWithYear, isCalendarDate, toLocalIsoDate } from '../lib/dates';
import { formatRateBps } from '../lib/fixedDeposits';
import { hasOwnMoney, lowBalanceText, type BalanceFor } from '../lib/lowBalance';
import { formatMinor, minorToInputString, parseMoneyToMinor } from '../lib/money';
import { AccountSelect, AmountInput } from './DepositSheets';
import { POSITIVE, SheetActions, type PlanSheetProps } from './PlanSheets';
import { Sheet } from './Sheet';
import { Field, FieldError, FieldWarning, Segmented } from './ui';

const note = 'text-sm text-ink bg-subtle p-3.5 rounded-2xl leading-relaxed';

/** Where a card or loan can be paid from. */
export const payingAccounts = (accounts: Account[]) =>
  accounts.filter((a) => !a.archived && hasOwnMoney(a));

/** The account it was last paid from, or a bank account. */
function usualPayer(account: Account, choices: Account[], transactions: Transaction[]): string {
  let last: Transaction | undefined;
  for (const t of transactions) {
    if (t.type !== 'transfer' || t.toAccountId !== account.id) continue;
    if (choices.some((a) => a.id === t.accountId) && (!last || t.date > last.date)) last = t;
  }
  return (
    last?.accountId ??
    choices.find((a) => a.type === 'bank' && a.institutionId && a.institutionId === account.institutionId)?.id ??
    choices.find((a) => a.type === 'bank')?.id ??
    choices[0]?.id ??
    ''
  );
}

interface PaySheetProps extends PlanSheetProps {
  accounts: Account[];
  transactions: Transaction[];
  balanceFor: BalanceFor;
}

/* ---------- Paying a card ---------- */

export function PayCardSheet({
  open,
  onClose,
  currency,
  errorMessage,
  card: currentCard,
  accounts,
  transactions,
  balanceFor,
  onPay,
}: PaySheetProps & {
  card: CardInfo;
  onPay: (entry: CreditEntry) => Promise<boolean>;
}) {
  // Kept as it was on opening, so nothing shifts while the sheet closes after saving.
  const [card] = useState(currentCard);
  const [today] = useState(toLocalIsoDate);
  const { account, statement, owedMinor } = card;
  const dueMinor = statement?.dueMinor ?? 0;
  const choices = payingAccounts(accounts);
  const [initial] = useState(() => ({
    amount: dueMinor > 0 ? minorToInputString(dueMinor, currency) : '',
    accountId: usualPayer(account, choices, transactions),
    date: today,
  }));
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Partial<Record<'amount' | 'account' | 'date', string>>>({});
  const [saving, setSaving] = useState(false);
  const update = (patch: Partial<typeof form>, clears: keyof typeof errors) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setErrors((prev) => ({ ...prev, [clears]: undefined }));
  };

  const amount = parseMoneyToMinor(form.amount, currency, POSITIVE);
  const amountMinor = amount.ok ? amount.minor : 0;
  const payer = choices.find((a) => a.id === form.accountId);
  const quick = [
    { value: dueMinor, label: 'Amount due' },
    { value: owedMinor, label: 'Everything owed' },
  ].filter(({ value }, index, all) => value > 0 && all.findIndex((o) => o.value === value) === index);

  async function submit() {
    const next: typeof errors = {};
    if (!amount.ok) next.amount = amount.error;
    if (!form.accountId) next.account = 'Choose an account.';
    if (!isCalendarDate(form.date)) next.date = 'Choose a valid date.';
    setErrors(next);
    if (!amount.ok || Object.keys(next).length > 0) return;
    setSaving(true);
    const saved = await onPay({
      type: 'transfer',
      amountMinor: amount.minor,
      accountId: form.accountId,
      toAccountId: account.id,
      date: form.date,
      note: `${account.name} payment`,
    });
    setSaving(false);
    if (saved) onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      isDirty={!saving && JSON.stringify(form) !== JSON.stringify(initial)}
      title={`Pay ${account.name}`}
      description={
        statement && dueMinor > 0 ? `Due ${formatDateWithYear(statement.dueDate)}` : 'Nothing is due right now'
      }
      closeLabel="Close payment form"
      onSubmit={() => void submit()}
      footer={<SheetActions onCancel={onClose} saving={saving} label="Save payment" />}
    >
      {errorMessage && <FieldError>{errorMessage}</FieldError>}
      {quick.length > 1 && (
        <Segmented
          label="How much to pay"
          options={quick}
          value={amountMinor}
          onChange={(minor) => update({ amount: minorToInputString(minor, currency) }, 'amount')}
        />
      )}
      <Field
        label={`Amount (${CURRENCIES[currency].code})`}
        error={errors.amount}
        hint={
          owedMinor > 0
            ? `You owe ${formatMinor(owedMinor, currency)} on this card in all${
                card.laterMinor > 0
                  ? `. ${formatMinor(card.laterMinor, currency)} of it is installments that aren’t due yet`
                  : ''
              }.`
            : 'You don’t owe anything on this card.'
        }
        warning={
          amountMinor > owedMinor && owedMinor > 0
            ? `This is ${formatMinor(amountMinor - owedMinor, currency)} more than you owe.`
            : undefined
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
      <AccountSelect
        label="Paid from"
        error={errors.account}
        warning={lowBalanceText(payer, balanceFor(form.accountId, form.date), amountMinor, currency)}
        accounts={choices}
        value={form.accountId}
        onChange={(accountId) => update({ accountId }, 'account')}
      />
      <Field label="Date" error={errors.date}>
        {(control) => (
          <input
            {...control}
            type="date"
            value={form.date}
            onChange={(e) => update({ date: e.target.value }, 'date')}
          />
        )}
      </Field>
    </Sheet>
  );
}

/* ---------- What the statement says ---------- */

export function StatementSheet({
  open,
  onClose,
  currency,
  errorMessage,
  card: currentCard,
  onSave,
}: PlanSheetProps & {
  card: CardInfo;
  /** Undefined goes back to the figure the app works out. */
  onSave: (account: Account, statementMinor: number | undefined) => Promise<boolean>;
}) {
  const [card] = useState(currentCard);
  const statement = card.statement!;
  const [initial] = useState(() => minorToInputString(statement.amountMinor, currency));
  const [input, setInput] = useState(initial);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const isBlank = input.trim() === '';

  async function submit() {
    const parsed = parseMoneyToMinor(input, currency, { allowNegative: false, allowZero: true });
    if (!isBlank && !parsed.ok) return setError(parsed.error);
    const typed = !isBlank && parsed.ok ? parsed.minor : undefined;
    setSaving(true);
    const saved = await onSave(card.account, typed === statement.workedOutMinor ? undefined : typed);
    setSaving(false);
    if (saved) onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      isDirty={!saving && input !== initial}
      title="Statement amount"
      description={`${card.account.name}, statement of ${formatDateWithYear(statement.date)}`}
      closeLabel="Close statement form"
      onSubmit={() => void submit()}
      footer={
        <SheetActions onCancel={onClose} saving={saving} label={isBlank ? 'Use the app’s figure' : 'Save'} />
      }
    >
      {errorMessage && <FieldError>{errorMessage}</FieldError>}
      <Field
        label={`What the bank asks for (${CURRENCIES[currency].code})`}
        error={error}
        hint={`Your entries add up to ${formatMinor(statement.workedOutMinor, currency)}. Leave this blank to use that.`}
      >
        {(control) => (
          <AmountInput
            control={control}
            value={input}
            currency={currency}
            onChange={(next) => {
              setInput(next);
              setError('');
            }}
          />
        )}
      </Field>
      {statement.paidMinor > 0 && (
        <p className={note}>
          Enter the whole statement. The{' '}
          <span className="tabular-nums font-semibold">{formatMinor(statement.paidMinor, currency)}</span> paid
          since is taken off for you.
        </p>
      )}
      <p className="text-[13px] text-ink-muted leading-snug">
        This changes what is due, not your balance. If the bank added interest or a fee, add that as an expense
        on this card.
      </p>
    </Sheet>
  );
}

/* ---------- Paying a loan ---------- */

export function PayLoanSheet({
  open,
  onClose,
  currency,
  errorMessage,
  loan: currentLoan,
  accounts,
  transactions,
  balanceFor,
  categories,
  defaultCategoryId,
  onPay,
}: PaySheetProps & {
  loan: LoanInfo;
  /** For the interest. */
  categories: Category[];
  defaultCategoryId: string;
  onPay: (loan: Account, payment: LoanPayment) => Promise<boolean>;
}) {
  const [loan] = useState(currentLoan);
  const [today] = useState(toLocalIsoDate);
  const { account, owedMinor, recordedMinor } = loan;
  const dueDate = account.nextDueDate;
  const choices = payingAccounts(accounts);
  const [initial] = useState(() => {
    const text = (minor: number) => (minor > 0 ? minorToInputString(minor, currency) : '');
    return {
      amount: recordedMinor > 0 ? '' : text(loan.nextPaymentMinor),
      interest: text(loan.interestMinor),
      categoryId: defaultCategoryId,
      accountId: usualPayer(account, choices, transactions),
      date: dueDate && dueDate < today ? dueDate : today,
    };
  });
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<
    Partial<Record<'amount' | 'interest' | 'account' | 'date', string>>
  >({});
  const [saving, setSaving] = useState(false);
  const update = (patch: Partial<typeof form>, clears?: keyof typeof errors) => {
    setForm((prev) => ({ ...prev, ...patch }));
    if (clears) setErrors((prev) => ({ ...prev, [clears]: undefined }));
  };

  const zeroIfBlank = (raw: string) =>
    parseMoneyToMinor(raw.trim() || '0', currency, { allowNegative: false, allowZero: true });
  const amount = zeroIfBlank(form.amount);
  const interest = zeroIfBlank(form.interest);
  const amountMinor = amount.ok ? amount.minor : 0;
  const interestMinor = interest.ok ? interest.minor : 0;
  // Only a payment with a date can be ticked off without an amount.
  const isSkipping = Boolean(dueDate) && amount.ok && amount.minor === 0;
  // The one recorded earlier may still need its interest.
  const asksInterest = !isSkipping || recordedMinor > 0;
  const payer = choices.find((a) => a.id === form.accountId);
  const offLoanMinor = amountMinor - interestMinor;

  async function submit() {
    const next: typeof errors = {};
    if (!amount.ok) next.amount = amount.error;
    else if (!isSkipping && amount.minor === 0) next.amount = 'Enter an amount above zero.';
    if (asksInterest) {
      const paidMinor = isSkipping ? recordedMinor : amountMinor;
      if (!interest.ok) next.interest = interest.error;
      else if (interest.minor > paidMinor && paidMinor > 0) next.interest = 'Interest can’t be more than the payment.';
      if (!isCalendarDate(form.date)) next.date = 'Choose a valid date.';
      else if (form.date > today) next.date = 'Choose today or an earlier day.';
    }
    if (!isSkipping && !form.accountId) next.account = 'Choose an account.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setSaving(true);
    const saved = await onPay(account, {
      amountMinor,
      interestMinor: asksInterest ? interestMinor : 0,
      fromAccountId: form.accountId,
      categoryId: form.categoryId || undefined,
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
      title={`Pay ${account.name}`}
      description={
        dueDate
          ? `Due ${formatDateWithYear(dueDate)}${
              loan.paymentsLeft ? ` · ${loan.paymentsLeft} ${loan.paymentsLeft === 1 ? 'payment' : 'payments'} left` : ''
            }`
          : `You owe ${formatMinor(owedMinor, currency)}`
      }
      closeLabel="Close payment form"
      onSubmit={() => void submit()}
      footer={
        <SheetActions onCancel={onClose} saving={saving} label={isSkipping ? 'Mark as paid' : 'Save payment'} />
      }
    >
      {errorMessage && <FieldError>{errorMessage}</FieldError>}
      {recordedMinor > 0 && (
        <p className={note}>
          You already moved{' '}
          <span className="tabular-nums font-semibold">{formatMinor(recordedMinor, currency)}</span> to this loan
          around this day. If that was this payment, leave the amount blank and only check the interest.
        </p>
      )}
      <Field
        label={`Amount you paid (${CURRENCIES[currency].code})`}
        error={errors.amount}
        warning={
          offLoanMinor > owedMinor
            ? `This pays off ${formatMinor(offLoanMinor - owedMinor, currency)} more than you owe.`
            : undefined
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
      {asksInterest && (
        <>
          <Field
            label="Interest in it (optional)"
            error={errors.interest}
            hint={
              account.interestRateBps
                ? `About ${formatMinor(loan.interestMinor, currency)} at ${formatRateBps(account.interestRateBps)} a year. Change it to what your statement says.`
                : 'Leave it blank if what you owe already includes the interest.'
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
          {interestMinor > 0 && (
            <>
              {categories.length > 0 && (
                <Field label="Category for the interest">
                  {(control) => (
                    <select
                      {...control}
                      value={form.categoryId}
                      onChange={(e) => update({ categoryId: e.target.value })}
                    >
                      <option value="">No category</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
              )}
              {!isSkipping && offLoanMinor >= 0 && (
                <p className={note}>
                  <span className="tabular-nums font-semibold">{formatMinor(offLoanMinor, currency)}</span> pays
                  off the loan. Only the interest counts as spending.
                </p>
              )}
            </>
          )}
          {!isSkipping && (
            <AccountSelect
              label="Paid from"
              error={errors.account}
              warning={lowBalanceText(payer, balanceFor(form.accountId, form.date), amountMinor, currency)}
              accounts={choices}
              value={form.accountId}
              onChange={(accountId) => update({ accountId }, 'account')}
            />
          )}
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

/* ---------- Installments ---------- */

export interface InstallmentTerms {
  name: string;
  amountMinor: number;
  totalMinor: number;
  months: number;
  firstDate: string;
  /** One-time charge for setting it up. */
  feeMinor: number;
  /** For a plan that was already running: what to add to what the card owes. */
  addToOwedMinor: number;
}

/** Splits a purchase into monthly payments, adds a plan that is already running, or changes one. */
export function InstallmentsSheet({
  open,
  onClose,
  currency,
  errorMessage,
  account,
  purchase,
  current,
  feeMinor = 0,
  otherOwedMinor,
  onSave,
}: PlanSheetProps & {
  account: Account;
  /** Missing for a plan that was already running when it was added. */
  purchase?: Transaction;
  /** The plan being changed. */
  current?: PlanInfo;
  /** What it cost to set up, when the plan is being changed. */
  feeMinor?: number;
  /** What the card owes without its other installments still to come. */
  otherOwedMinor: number;
  onSave: (terms: InstallmentTerms) => Promise<boolean>;
}) {
  const [today] = useState(toLocalIsoDate);
  const plan = current?.plan;
  const oneUnit = 10 ** CURRENCIES[currency].decimals;
  const [initial] = useState(() => ({
    name: plan?.name ?? (purchase?.note.trim() || (purchase ? 'Purchase' : '')),
    months: String(plan?.months ?? 12),
    // Blank follows the months. It is only filled in once there is interest, or for a running plan.
    monthly:
      plan && (!purchase || plan.totalMinor !== plan.amountMinor)
        ? minorToInputString(monthlyMinor(plan), currency)
        : '',
    fee: feeMinor > 0 ? minorToInputString(feeMinor, currency) : '',
    firstDate: plan?.firstDate ?? firstPaymentDate(account, purchase?.date ?? today),
    isInBalance: true,
  }));
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<
    Partial<Record<'name' | 'months' | 'monthly' | 'fee' | 'firstDate', string>>
  >({});
  const [saving, setSaving] = useState(false);
  const update = (patch: Partial<typeof form>, clears?: keyof typeof errors) => {
    setForm((prev) => ({ ...prev, ...patch }));
    if (clears) setErrors((prev) => ({ ...prev, [clears]: undefined }));
  };

  const months = /^\d{1,3}$/.test(form.months.trim()) ? Number(form.months) : 0;
  const monthsOk = months >= MIN_MONTHS && months <= MAX_MONTHS;
  const isBlank = form.monthly.trim() === '';
  const typed = parseMoneyToMinor(form.monthly, currency, POSITIVE);
  const total = !monthsOk
    ? null
    : purchase
      ? isBlank
        ? planTotal(purchase.amountMinor, months, undefined, oneUnit)
        : typed.ok
          ? planTotal(purchase.amountMinor, months, typed.minor, oneUnit)
          : null
      : typed.ok
        ? ({ ok: true, totalMinor: typed.minor * months } as const)
        : null;
  const totalMinor = total?.ok ? total.totalMinor : 0;
  const amountMinor = purchase?.amountMinor ?? totalMinor;
  const fee = parseMoneyToMinor(form.fee.trim() || '0', currency, { allowNegative: false, allowZero: true });

  // What the plan would look like, to show where it stands before saving.
  const firstOk = isCalendarDate(form.firstDate);
  const each = monthsOk ? Math.floor(totalMinor / months) : 0;
  const billedBy = hasStatement(account) ? lastOnDay(account.statementDay, today) : today;
  let billed = 0;
  while (firstOk && billed < months && addMonths(form.firstDate, billed) <= billedBy) billed += 1;
  const leftMinor = billed >= months ? 0 : totalMinor - each * billed;
  const interestMinor = totalMinor - amountMinor;

  async function submit() {
    const next: typeof errors = {};
    if (!form.name.trim()) next.name = 'Enter what it was for.';
    if (!monthsOk) next.months = `Enter ${MIN_MONTHS} to ${MAX_MONTHS} months.`;
    if (!isBlank || !purchase) {
      if (!typed.ok) next.monthly = typed.error;
      else if (total && !total.ok) next.monthly = total.error;
      else if (!Number.isSafeInteger(totalMinor)) next.monthly = 'That amount is too large.';
    }
    if (!fee.ok) next.fee = fee.error;
    if (!firstOk) next.firstDate = 'Choose a valid date.';
    else if (purchase && form.firstDate < purchase.date) next.firstDate = 'Choose the day of the purchase or later.';
    setErrors(next);
    if (Object.keys(next).length > 0 || !fee.ok) return;
    setSaving(true);
    const saved = await onSave({
      name: form.name.trim(),
      amountMinor,
      totalMinor,
      months,
      firstDate: form.firstDate,
      feeMinor: fee.minor,
      addToOwedMinor: purchase || plan || form.isInBalance ? 0 : leftMinor,
    });
    setSaving(false);
    if (saved) onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      isDirty={!saving && JSON.stringify(form) !== JSON.stringify(initial)}
      title={plan ? 'Edit installments' : purchase ? 'Convert to installments' : 'Add installments'}
      description={
        purchase
          ? `${formatMinor(purchase.amountMinor, currency)} on ${account.name}, ${formatDateWithYear(purchase.date)}`
          : plan
            ? account.name
            : `For something you are already paying off on ${account.name}`
      }
      closeLabel="Close installments form"
      onSubmit={() => void submit()}
      footer={<SheetActions onCancel={onClose} saving={saving} label={plan ? 'Save changes' : 'Save installments'} />}
    >
      {errorMessage && <FieldError>{errorMessage}</FieldError>}
      <Field label="What it’s for" error={errors.name}>
        {(control) => (
          <input
            {...control}
            type="text"
            autoComplete="off"
            maxLength={80}
            placeholder="e.g. Phone"
            value={form.name}
            onChange={(e) => update({ name: e.target.value }, 'name')}
          />
        )}
      </Field>
      <div className="space-y-1.5">
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3">
          <Field label="Months" error={errors.months}>
            {(control) => (
              <input
                {...control}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={form.months}
                onChange={(e) => update({ months: e.target.value }, 'months')}
                className={`${control.className} tabular-amount font-medium`}
              />
            )}
          </Field>
          <Field label="Monthly payment" error={errors.monthly}>
            {(control) => (
              <input
                {...control}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={form.monthly}
                placeholder={
                  purchase && monthsOk
                    ? minorToInputString(Math.floor(purchase.amountMinor / months), currency)
                    : CURRENCIES[currency].code
                }
                onChange={(e) => update({ monthly: e.target.value }, 'monthly')}
                className={`${control.className} tabular-amount font-medium`}
              />
            )}
          </Field>
        </div>
        {purchase && (
          <p className="text-[13px] text-ink-muted leading-snug">
            Leave the monthly payment blank if there is no interest.
          </p>
        )}
      </div>
      <Field
        label="First payment"
        error={errors.firstDate}
        hint={
          hasStatement(account)
            ? 'The statement it is first on. The others follow every month.'
            : 'The others follow every month.'
        }
      >
        {(control) => (
          <input
            {...control}
            type="date"
            value={form.firstDate}
            onChange={(e) => update({ firstDate: e.target.value }, 'firstDate')}
          />
        )}
      </Field>
      {purchase && (
        <Field
          label={`One-time fee (${CURRENCIES[currency].code}, optional)`}
          error={errors.fee}
          hint="Added to this card as an expense."
        >
          {(control) => (
            <AmountInput
              control={control}
              value={form.fee}
              currency={currency}
              onChange={(next) => update({ fee: next }, 'fee')}
            />
          )}
        </Field>
      )}
      {!purchase && !plan && (
        <div className="space-y-1.5">
          <p className="text-[13px] font-semibold text-ink-secondary">Is it in the card’s balance already?</p>
          <Segmented
            label="Is it in the card’s balance already?"
            options={[
              { value: 'yes', label: 'Yes' },
              { value: 'no', label: 'No, add it' },
            ]}
            value={form.isInBalance ? 'yes' : 'no'}
            onChange={(value) => update({ isInBalance: value === 'yes' })}
          />
          {form.isInBalance && firstOk && leftMinor > otherOwedMinor && (
            <FieldWarning>
              {`Besides its other installments, ${account.name} only owes ${formatMinor(otherOwedMinor, currency)}. If the ${formatMinor(leftMinor, currency)} left to pay isn’t in that, choose “No, add it”.`}
            </FieldWarning>
          )}
        </div>
      )}
      {totalMinor > 0 && firstOk && (
        <div className={note} aria-live="polite">
          <p>
            <span className="tabular-nums font-semibold">{formatMinor(each, currency)}</span> a month until{' '}
            {formatDateWithYear(addMonths(form.firstDate, months - 1))}.
            {billed > 0 && ` ${billed} of ${months} ${billed === 1 ? 'is' : 'are'} on a statement so far.`}
          </p>
          {purchase && interestMinor > 0 && (
            <p>
              That is <span className="tabular-nums font-semibold">{formatMinor(interestMinor, currency)}</span> in
              interest, which is added to the card as an expense.
            </p>
          )}
          {!purchase && !plan && !form.isInBalance && leftMinor > 0 && (
            <p>
              <span className="tabular-nums font-semibold">{formatMinor(leftMinor, currency)}</span> is added to
              what you owe on this card.
            </p>
          )}
        </div>
      )}
    </Sheet>
  );
}

/** Paying off the rest at once. It goes on the next statement. */
export function SettleSheet({
  open,
  onClose,
  currency,
  errorMessage,
  info: currentInfo,
  onSettle,
}: PlanSheetProps & {
  info: PlanInfo;
  onSettle: (plan: InstallmentPlan, settled: { date: string; chargeMinor: number }) => Promise<boolean>;
}) {
  const [info] = useState(currentInfo);
  const [today] = useState(toLocalIsoDate);
  const [charge, setCharge] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit() {
    const parsed = parseMoneyToMinor(charge.trim() || '0', currency, { allowNegative: false, allowZero: true });
    if (!parsed.ok) return setError(parsed.error);
    setSaving(true);
    const saved = await onSettle(info.plan, { date: today, chargeMinor: parsed.minor });
    setSaving(false);
    if (saved) onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      isDirty={!saving && charge !== ''}
      title="Pay off early"
      description={info.plan.name}
      closeLabel="Close pay off form"
      onSubmit={() => void submit()}
      footer={<SheetActions onCancel={onClose} saving={saving} label="Pay off early" />}
    >
      {errorMessage && <FieldError>{errorMessage}</FieldError>}
      <p className={note}>
        The <span className="tabular-nums font-semibold">{formatMinor(info.laterMinor, currency)}</span> still to
        come is no longer split up. It will all be on the next statement.
      </p>
      <Field
        label={`What the bank charges for it (${CURRENCIES[currency].code}, optional)`}
        error={error}
        hint="Added to this card as an expense."
      >
        {(control) => (
          <AmountInput
            control={control}
            value={charge}
            currency={currency}
            onChange={(next) => {
              setCharge(next);
              setError('');
            }}
          />
        )}
      </Field>
    </Sheet>
  );
}
