import { useState } from 'react';
import { CURRENCIES, type Account, type Category, type CategoryKind } from '../types';
import { formatMinor, parseMoneyToMinor } from '../lib/money';
import { SheetActions, type PlanSheetProps } from './PlanSheets';
import { Sheet } from './Sheet';
import { SignedAmountInput } from './SignedAmountInput';
import { Field, FieldError } from './ui';

/** "Other Expense" when there is one; otherwise the entry is left without a category. */
const fallbackCategory = (categories: Category[], kind: CategoryKind) =>
  categories.find((c) => c.kind === kind && /^other\b/i.test(c.name))?.id ?? '';

/** Makes an account match what is really in it, by adding the difference as an entry. */
export function BalanceSheet({
  open,
  onClose,
  currency,
  errorMessage,
  account,
  balanceMinor: currentBalanceMinor,
  categories,
  onCorrect,
}: PlanSheetProps & {
  account: Account;
  balanceMinor: number;
  categories: Category[];
  /** Above zero when the account has more than the ledger says. */
  onCorrect: (account: Account, differenceMinor: number, categoryId?: string) => Promise<boolean>;
}) {
  // Kept as it was on opening, so nothing shifts while the sheet closes after saving.
  const [balanceMinor] = useState(currentBalanceMinor);
  // What is owed on a loan is typed in without a minus.
  const isLoan = account.type === 'loan';
  const [initialInput] = useState(balanceMinor < 0 && !isLoan ? '-' : '');
  const [input, setInput] = useState(initialInput);
  const [picked, setPicked] = useState<Partial<Record<CategoryKind, string>>>({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const parsed = parseMoneyToMinor(input, currency, { allowNegative: !isLoan, allowZero: true });
  const difference = parsed.ok ? (isLoan ? -parsed.minor : parsed.minor) - balanceMinor : 0;
  const kind: CategoryKind = difference < 0 ? 'expense' : 'income';
  const categoryId = picked[kind] ?? fallbackCategory(categories, kind);

  async function submit() {
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    if (difference === 0) {
      setError('That’s what the app has already, so there’s nothing to correct.');
      return;
    }
    setSaving(true);
    const saved = await onCorrect(account, difference, categoryId || undefined);
    setSaving(false);
    if (saved) onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      isDirty={!saving && input !== initialInput}
      title="Correct balance"
      description={
        isLoan
          ? `${account.name} has ${formatMinor(Math.max(0, -balanceMinor), currency)} left to pay in the app`
          : `${account.name} has ${formatMinor(balanceMinor, currency)} in the app`
      }
      closeLabel="Close balance form"
      onSubmit={() => void submit()}
      footer={<SheetActions onCancel={onClose} saving={saving} label="Correct balance" />}
    >
      {errorMessage && <FieldError>{errorMessage}</FieldError>}
      <Field
        label={`${isLoan ? 'What you still owe' : 'What it really has'} (${CURRENCIES[currency].code})`}
        error={error}
        hint={
          isLoan
            ? 'Look it up on your statement, or ask the lender.'
            : account.type === 'card'
            ? 'For money you owe on the card, keep the minus in front.'
            : 'Count your cash, or look it up in your bank’s app.'
        }
      >
        {(control) => (
          <SignedAmountInput
            control={control}
            value={input}
            currency={currency}
            large
            unsigned={isLoan}
            onChange={(value) => {
              setInput(value);
              setError('');
            }}
          />
        )}
      </Field>
      {difference !== 0 && (
        <>
          <p role="status" className="text-sm text-ink bg-subtle p-3.5 rounded-2xl leading-relaxed">
            That’s{' '}
            <span className="tabular-nums font-semibold">
              {formatMinor(Math.abs(difference), currency)}
            </span>{' '}
            {difference < 0 === isLoan ? 'more' : 'less'} than the app has. It’s added as an{' '}
            {difference < 0 ? 'expense' : 'income entry'} dated today.
          </p>
          <Field label="Category">
            {(control) => (
              <select
                {...control}
                value={categoryId}
                onChange={(e) => setPicked({ ...picked, [kind]: e.target.value })}
              >
                <option value="">No category</option>
                {categories
                  .filter((c) => c.kind === kind)
                  .map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
              </select>
            )}
          </Field>
        </>
      )}
    </Sheet>
  );
}
