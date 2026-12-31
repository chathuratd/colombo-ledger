import { Check, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  ACCOUNT_TYPE_LABELS,
  accountSupportsInstitution,
  CURRENCIES,
  type Account,
  type AccountColor,
  type AccountDraft,
  type AccountType,
  type CreditDraft,
  type CurrencyCode,
  type Institution,
} from '../types';
import { ACCOUNT_COLORS, accountColorVar } from '../lib/accountColors';
import { accountNoun } from '../lib/accountGroups';
import { readCreditDraft, type CreditDetails, type CreditErrors } from '../lib/creditDraft';
import { validateAccountDraft } from '../lib/ledger';
import { AccountIcon } from './AccountIcon';
import { ChipPicker } from './ChipPicker';
import { AmountInput } from './DepositSheets';
import { Sheet } from './Sheet';
import { SignedAmountInput } from './SignedAmountInput';
import { btnDanger, btnPrimary, btnSecondary, Field, FieldError } from './ui';

export interface AccountPayload {
  id?: string;
  name: string;
  type: AccountType;
  color: AccountColor;
  openingBalanceMinor: number;
  institutionId?: string;
  note: string;
  details: CreditDetails;
}

const DAYS = Array.from({ length: 31 }, (_, i) => String(i + 1));

export function AccountDrawer({
  isOpen,
  mode,
  initialDraft,
  existing,
  institutions,
  currency,
  linkedTransactionCount,
  errorMessage,
  onClose,
  onAddInstitution,
  onSave,
  onDelete,
}: {
  isOpen: boolean;
  mode: 'create' | 'edit';
  initialDraft: AccountDraft;
  /** The account being edited. */
  existing?: Account;
  institutions: Institution[];
  currency: CurrencyCode;
  linkedTransactionCount: number;
  /** Shown inside the sheet, because page-level messages sit behind it. */
  errorMessage?: string;
  onClose: () => void;
  onAddInstitution: (name: string) => Promise<string | null>;
  onSave: (payload: AccountPayload) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<AccountDraft>(initialDraft);
  const [errors, setErrors] = useState<Partial<Record<'name' | 'openingBalance', string>>>({});
  const [creditErrors, setCreditErrors] = useState<CreditErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setDraft(initialDraft);
      setErrors({});
      setCreditErrors({});
      setSubmitting(false);
    }
  }, [isOpen, initialDraft]);

  async function handleSubmit() {
    const validation = validateAccountDraft(draft, currency);
    const credit = readCreditDraft(draft.type, draft.credit, currency, existing);
    setErrors(validation.errors);
    setCreditErrors(credit.errors);
    if (
      Object.keys(validation.errors).length > 0 ||
      Object.keys(credit.errors).length > 0 ||
      validation.openingBalanceMinor === undefined
    ) {
      return;
    }

    setSubmitting(true);
    try {
      await onSave({
        id: draft.id,
        name: draft.name.trim(),
        type: draft.type,
        color: draft.color,
        // A loan is typed in as what is owed.
        openingBalanceMinor: isLoan ? -validation.openingBalanceMinor || 0 : validation.openingBalanceMinor,
        institutionId: accountSupportsInstitution(draft.type)
          ? draft.institutionId || undefined
          : undefined,
        note: draft.note.trim(),
        details: credit.details,
      });
    } finally {
      setSubmitting(false);
    }
  }

  const canDelete = mode === 'edit' && draft.id && onDelete;
  const isLoan = draft.type === 'loan';
  const isCard = draft.type === 'card';
  // Add card and Add loan have already said what it is.
  const picksType = !isLoan && !(mode === 'create' && initialDraft.type === 'card');
  const updateCredit = (patch: Partial<CreditDraft>) => {
    setDraft((prev) => ({ ...prev, credit: { ...prev.credit, ...patch } }));
    setCreditErrors((prev) => {
      const next = { ...prev };
      for (const field of Object.keys(patch) as Array<keyof CreditDraft>) delete next[field];
      return next;
    });
  };

  const creditAmount = (field: 'limit' | 'payment', label: string, hint?: string) => (
    <Field label={label} error={creditErrors[field]} hint={hint}>
      {(control) => (
        <AmountInput
          control={control}
          value={draft.credit[field]}
          currency={currency}
          onChange={(next) => updateCredit({ [field]: next })}
        />
      )}
    </Field>
  );
  const dayOfMonth = (field: 'statementDay' | 'dueDay', label: string) => (
    <Field label={label} error={creditErrors[field]}>
      {(control) => (
        <select
          {...control}
          value={draft.credit[field]}
          onChange={(e) => updateCredit({ [field]: e.target.value })}
        >
          <option value="">Not set</option>
          {DAYS.map((day) => (
            <option key={day} value={day}>
              {day}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
  const shortNumber = (field: 'paymentsLeft' | 'reminderDays', label: string) => (
    <Field label={label} error={creditErrors[field]}>
      {(control) => (
        <input
          {...control}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={draft.credit[field]}
          onChange={(e) => updateCredit({ [field]: e.target.value })}
        />
      )}
    </Field>
  );

  const cardFields = (
    <>
      {creditAmount('limit', `Credit limit (${CURRENCIES[currency].code}, optional)`, 'Shows what you can still spend, and warns before you go over.')}
      <div className="space-y-1.5">
        <div className="grid grid-cols-2 gap-3">
          {dayOfMonth('statementDay', 'Statement day')}
          {dayOfMonth('dueDay', 'Payment due day')}
        </div>
        <p className="text-[13px] text-ink-muted leading-snug">
          Both are on your statement. The app then shows what is due, and when.
        </p>
      </div>
      {(draft.credit.statementDay || draft.credit.dueDay) && shortNumber('reminderDays', 'Remind days before')}
    </>
  );

  const loanFields = (
    <>
      <div className="space-y-1.5">
      <div className="grid grid-cols-2 gap-3">
        {creditAmount('payment', 'Monthly payment')}
        <Field label="Interest a year (%)" error={creditErrors.rate}>
          {(control) => (
            <input
              {...control}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="e.g. 14.5"
              value={draft.credit.rate}
              onChange={(e) => updateCredit({ rate: e.target.value })}
              className={`${control.className} tabular-amount font-medium`}
            />
          )}
        </Field>
      </div>
      <p className="text-[13px] text-ink-muted leading-snug">
        Leave the interest blank if what you owe already includes it.
      </p>
      </div>
      <Field label="Next payment due" error={creditErrors.nextDueDate}>
        {(control) => (
          <input
            {...control}
            type="date"
            value={draft.credit.nextDueDate}
            onChange={(e) => updateCredit({ nextDueDate: e.target.value })}
          />
        )}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        {shortNumber('paymentsLeft', 'Payments left')}
        {shortNumber('reminderDays', 'Remind days before')}
      </div>
    </>
  );

  return (
    <Sheet
      open={isOpen}
      onClose={onClose}
      isDirty={!submitting && JSON.stringify(draft) !== JSON.stringify(initialDraft)}
      variant="side"
      widthClass="md:max-w-[420px]"
      title={`${mode === 'edit' ? 'Edit' : 'Add'} ${isLoan ? 'loan or lease' : isCard ? 'credit card' : 'account'}`}
      closeLabel="Close account form"
      initialFocusRef={mode === 'create' ? nameRef : undefined}
      onSubmit={() => void handleSubmit()}
      footer={
        <>
          {canDelete ? (
            <button
              type="button"
              disabled={linkedTransactionCount > 0}
              onClick={() => void onDelete(draft.id!)}
              className={btnDanger}
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              Delete
            </button>
          ) : (
            <button type="button" onClick={onClose} className={btnSecondary}>
              Cancel
            </button>
          )}
          <button type="submit" disabled={submitting} className={`${btnPrimary} flex-1`}>
            {isLoan ? 'Save loan' : isCard ? 'Save card' : mode === 'edit' ? 'Save account' : 'Create account'}
          </button>
        </>
      }
    >
      {errorMessage && <FieldError>{errorMessage}</FieldError>}

      <Field label={isLoan ? 'Name' : isCard ? 'Card name' : 'Account name'} error={errors.name}>
        {(control) => (
          <input
            {...control}
            ref={nameRef}
            type="text"
            autoComplete="off"
            value={draft.name}
            onChange={(e) => {
              setDraft({ ...draft, name: e.target.value });
              if (errors.name) setErrors({ ...errors, name: undefined });
            }}
            placeholder={isLoan ? 'e.g. Car lease' : isCard ? 'e.g. HNB Visa' : 'e.g. HNB Savings'}
          />
        )}
      </Field>

      {picksType && <div className="space-y-1.5" role="group" aria-label="Account type">
        <p className="text-[13px] font-semibold text-ink-secondary">Type</p>
        <div className="grid grid-cols-4 gap-2">
          {(['cash', 'bank', 'card', 'wallet'] as AccountType[]).map((type) => {
            const active = draft.type === type;
            return (
              <button
                key={type}
                type="button"
                onClick={() =>
                  setDraft({
                    ...draft,
                    type,
                    institutionId: accountSupportsInstitution(type) ? draft.institutionId : '',
                  })
                }
                aria-pressed={active}
                className={`min-h-16 rounded-2xl border text-[13px] flex flex-col items-center justify-center gap-1.5 transition-colors ${
                  active
                    ? 'border-accent bg-accent-soft text-accent font-semibold'
                    : 'border-rule-strong/70 text-ink-secondary font-medium hover:bg-subtle active:bg-hover'
                }`}
              >
                <AccountIcon type={type} className="w-5 h-5" />
                {ACCOUNT_TYPE_LABELS[type]}
              </button>
            );
          })}
        </div>
      </div>}

      {isLoan && (
        <Field
          label={`${mode === 'edit' ? 'Owed when you added it' : 'What you still owe'} (${CURRENCIES[currency].code})`}
          error={errors.openingBalance}
          hint={
            mode === 'edit'
              ? undefined
              : 'If the money is only coming now, enter 0. Then add a transfer from this loan to your account.'
          }
        >
          {(control) => (
            <AmountInput
              control={control}
              value={draft.openingBalanceInput}
              currency={currency}
              onChange={(openingBalanceInput) => {
                setDraft({ ...draft, openingBalanceInput });
                if (errors.openingBalance) setErrors({ ...errors, openingBalance: undefined });
              }}
            />
          )}
        </Field>
      )}
      {isLoan && loanFields}
      {isCard && cardFields}

      {accountSupportsInstitution(draft.type) && (
        <ChipPicker
          label={draft.type === 'wallet' || isLoan ? 'Bank or company (optional)' : 'Bank (optional)'}
          noun="bank"
          placeholder="e.g. HNB"
          hint="Banks then shows everything you have there together."
          optional
          items={institutions}
          recentIds={[]}
          value={draft.institutionId}
          onChange={(institutionId) => setDraft({ ...draft, institutionId })}
          onCreate={onAddInstitution}
        />
      )}

      <div className="space-y-1.5" role="group" aria-label="Account color">
        <p className="text-[13px] font-semibold text-ink-secondary">Color</p>
        <div className="grid grid-cols-4 gap-2">
          {ACCOUNT_COLORS.map(({ value, label }) => {
            const active = draft.color === value;
            return (
              <button
                key={value}
                type="button"
                onClick={() => setDraft({ ...draft, color: value })}
                aria-pressed={active}
                className={`min-h-16 rounded-2xl border text-[13px] flex flex-col items-center justify-center gap-1.5 transition-colors ${
                  active
                    ? 'border-ink bg-subtle text-ink font-semibold'
                    : 'border-rule-strong/70 text-ink-secondary font-medium hover:bg-subtle active:bg-hover'
                }`}
              >
                <span
                  style={{ backgroundColor: accountColorVar(value) }}
                  className="size-6 rounded-full inline-flex items-center justify-center text-sheet"
                >
                  {active && <Check className="w-4 h-4" strokeWidth={3} aria-hidden="true" />}
                </span>
                {label}
              </button>
            );
          })}
        </div>
        <p className="text-[13px] text-ink-muted leading-snug">
          Entries {isCard ? 'on this card' : `from this ${isLoan ? 'loan' : 'account'}`} carry a thin strip in this color.
        </p>
      </div>

      {!isLoan && <Field
        label={`Opening balance (${CURRENCIES[currency].code})`}
        error={errors.openingBalance}
        hint={
          isCard
            ? 'Put a minus in front of what you owe, e.g. -12400.'
            : 'If it’s overdrawn, put a minus in front, e.g. -12400.'
        }
      >
        {(control) => (
          <SignedAmountInput
            control={control}
            value={draft.openingBalanceInput}
            currency={currency}
            onChange={(openingBalanceInput) => {
              setDraft({ ...draft, openingBalanceInput });
              if (errors.openingBalance) setErrors({ ...errors, openingBalance: undefined });
            }}
          />
        )}
      </Field>}

      <Field label="Note (optional)">
        {(control) => (
          <input
            {...control}
            type="text"
            autoComplete="off"
            value={draft.note}
            onChange={(e) => setDraft({ ...draft, note: e.target.value })}
            placeholder={isLoan ? 'e.g. Agreement number' : 'e.g. For daily spending'}
          />
        )}
      </Field>

      {mode === 'edit' && linkedTransactionCount > 0 && (
        <p className="text-sm text-ink-muted bg-subtle p-3.5 rounded-2xl leading-relaxed">
          This {accountNoun(draft)} has {linkedTransactionCount}{' '}
          {linkedTransactionCount === 1 ? 'linked entry' : 'linked entries'}, so it can’t be deleted.
          If you no longer use it, archive it from the Accounts page. Its entries stay.
        </p>
      )}
    </Sheet>
  );
}
