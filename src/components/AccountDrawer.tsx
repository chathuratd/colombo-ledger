import { Check, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  ACCOUNT_TYPE_LABELS,
  accountSupportsInstitution,
  CURRENCIES,
  type AccountColor,
  type AccountDraft,
  type AccountType,
  type CurrencyCode,
  type Institution,
  type InstitutionKind,
} from '../types';
import { ACCOUNT_COLORS, accountColorVar } from '../lib/accountColors';
import { validateAccountDraft } from '../lib/ledger';
import { AccountIcon } from './AccountIcon';
import { InstitutionPicker } from './InstitutionPicker';
import { Sheet } from './Sheet';
import { SignedAmountInput } from './SignedAmountInput';
import { btnDanger, btnPrimary, btnSecondary, Field, FieldError } from './ui';

export function AccountDrawer({
  isOpen,
  mode,
  initialDraft,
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
  institutions: Institution[];
  currency: CurrencyCode;
  linkedTransactionCount: number;
  /** Shown inside the sheet, because page-level messages sit behind it. */
  errorMessage?: string;
  onClose: () => void;
  onAddInstitution: (name: string, kind: InstitutionKind) => Promise<string | null>;
  onSave: (payload: {
    id?: string;
    name: string;
    type: AccountType;
    color: AccountColor;
    openingBalanceMinor: number;
    institutionId?: string;
    note: string;
  }) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<AccountDraft>(initialDraft);
  const [errors, setErrors] = useState<Partial<Record<'name' | 'openingBalance', string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setDraft(initialDraft);
      setErrors({});
      setSubmitting(false);
    }
  }, [isOpen, initialDraft]);

  async function handleSubmit() {
    const validation = validateAccountDraft(draft, currency);
    if (
      Object.keys(validation.errors).length > 0 ||
      validation.openingBalanceMinor === undefined
    ) {
      setErrors(validation.errors);
      return;
    }

    setSubmitting(true);
    try {
      await onSave({
        id: draft.id,
        name: draft.name.trim(),
        type: draft.type,
        color: draft.color,
        openingBalanceMinor: validation.openingBalanceMinor,
        institutionId: accountSupportsInstitution(draft.type)
          ? draft.institutionId || undefined
          : undefined,
        note: draft.note.trim(),
      });
    } finally {
      setSubmitting(false);
    }
  }

  const canDelete = mode === 'edit' && draft.id && onDelete;

  return (
    <Sheet
      open={isOpen}
      onClose={onClose}
      isDirty={!submitting && JSON.stringify(draft) !== JSON.stringify(initialDraft)}
      variant="side"
      widthClass="md:max-w-[420px]"
      title={mode === 'edit' ? 'Edit account' : 'Add account'}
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
            {mode === 'edit' ? 'Save account' : 'Create account'}
          </button>
        </>
      }
    >
      {errorMessage && <FieldError>{errorMessage}</FieldError>}

      <Field label="Account name" error={errors.name}>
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
            placeholder="e.g. HNB Savings"
          />
        )}
      </Field>

      <div className="space-y-1.5" role="group" aria-label="Account type">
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
      </div>

      {accountSupportsInstitution(draft.type) && (
        <InstitutionPicker
          kind="bank"
          label={draft.type === 'card' ? 'Bank or issuer (optional)' : 'Bank (optional)'}
          hint="Groups this with other accounts and fixed deposits at the same bank."
          institutions={institutions}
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
          Entries from this account carry a thin strip in this color.
        </p>
      </div>

      <Field
        label={`Opening balance (${CURRENCIES[currency].code})`}
        error={errors.openingBalance}
        hint="For money you owe on a card, put a minus in front, e.g. -12400."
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
      </Field>

      <Field label="Note (optional)">
        {(control) => (
          <input
            {...control}
            type="text"
            autoComplete="off"
            value={draft.note}
            onChange={(e) => setDraft({ ...draft, note: e.target.value })}
            placeholder="e.g. Statement due on 18th"
          />
        )}
      </Field>

      {mode === 'edit' && linkedTransactionCount > 0 && (
        <p className="text-sm text-ink-muted bg-subtle p-3.5 rounded-2xl leading-relaxed">
          This account has {linkedTransactionCount}{' '}
          {linkedTransactionCount === 1 ? 'linked entry' : 'linked entries'}, so it can’t be deleted.
          If you no longer use it, archive it from the Accounts page. Its entries stay.
        </p>
      )}
    </Sheet>
  );
}
