import { CURRENCIES, type CurrencyCode } from '../types';
import type { FieldControlProps } from './ui';

/** An amount that may be below zero. Phone decimal keypads often have no minus key, so it has one. */
export function SignedAmountInput({
  control: { className, ...control },
  value,
  currency,
  large = false,
  unsigned = false,
  onChange,
}: {
  control: FieldControlProps;
  value: string;
  currency: CurrencyCode;
  large?: boolean;
  /** For what is owed on a loan, which is typed in as it is. */
  unsigned?: boolean;
  onChange: (value: string) => void;
}) {
  const trimmed = value.trim();
  const negative = trimmed.startsWith('-');
  return (
    <div className="flex gap-2">
      {!unsigned && (
        <button
          type="button"
          aria-pressed={negative}
          aria-label="Negative balance (money owed)"
          onClick={() => onChange(negative ? trimmed.slice(1) : `-${trimmed}`)}
          className={`${large ? 'size-14' : 'size-12'} shrink-0 rounded-2xl border text-lg font-semibold transition-colors ${
            negative
              ? 'border-accent bg-accent-soft text-accent'
              : 'border-rule-strong/70 text-ink-secondary hover:bg-subtle'
          }`}
        >
          −
        </button>
      )}
      <input
        {...control}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={CURRENCIES[currency].decimals === 0 ? '0' : '0.00'}
        className={`${className} tabular-amount flex-1 ${large ? '!min-h-14 !text-2xl font-medium' : ''}`}
      />
    </div>
  );
}
