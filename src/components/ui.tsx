import { AlertTriangle, ChevronLeft, ChevronRight, type LucideIcon } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { formatMonthLabel, shiftMonthKey, toMonthKey } from '../lib/dates';

/* ---------- Class recipes ---------- */

const btnBase =
  'inline-flex items-center justify-center gap-2 min-h-12 px-4 rounded-2xl text-[15px] font-semibold whitespace-nowrap transition-[background-color,color,transform,opacity] duration-150 active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed disabled:active:scale-100';

export const btnPrimary = `${btnBase} bg-accent text-accent-ink hover:bg-accent-hover`;
export const btnSecondary = `${btnBase} border border-rule-strong/70 bg-sheet text-ink hover:bg-subtle`;
export const btnSoft = `${btnBase} bg-accent-soft text-accent hover:bg-accent hover:text-accent-ink`;
export const btnDanger = `${btnBase} text-expense hover:bg-expense-soft`;
export const btnDangerSolid = `${btnBase} bg-expense text-sheet hover:opacity-90`;
export const iconBtn =
  'size-12 shrink-0 inline-flex items-center justify-center rounded-full text-ink-muted hover:text-ink hover:bg-subtle active:bg-hover transition-colors';

export const card = 'bg-sheet border border-rule rounded-2xl';
/** "View all" at the top right of a card on Home. */
export const cardLink =
  'min-h-12 px-3 -mr-2 rounded-full text-[13px] font-semibold text-accent hover:bg-accent-soft transition-colors whitespace-nowrap';
export const pageClass =
  'mx-auto w-full px-4 sm:px-6 lg:px-10 pt-4 pb-6 md:pt-8 lg:pt-10 space-y-5 md:space-y-7';

/* ---------- Page heading ---------- */

/** On phones the app bar already shows the page name, so the heading is for screen readers. */
export function PageHeading({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <header className="max-md:mb-0 md:flex md:items-end md:justify-between md:gap-4">
      <div className="min-w-0 space-y-1">
        <h1 className="sr-only md:not-sr-only font-display md:text-3xl font-medium tracking-tight text-ink">
          {title}
        </h1>
        {description && <p className="hidden md:block text-sm text-ink-muted">{description}</p>}
      </div>
      {action && <div className="hidden md:block shrink-0">{action}</div>}
    </header>
  );
}

/** Heading for a list, with its "Add" action beside it at every screen size. */
export function SectionBar({ id, title, action }: { id: string; title: string; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 mb-2.5 pl-1">
      <h2 id={id} className="font-display text-xl font-medium text-ink">
        {title}
      </h2>
      {action}
    </div>
  );
}

/* ---------- Name and amount ---------- */

/**
 * The first line of a list item: its name, and its amount at the right edge. The name wraps between
 * words to make room. Only when its longest word doesn't fit does the amount take the next line.
 */
export function NameAmount({
  name,
  amount,
  tone = 'text-ink',
}: {
  name: string;
  amount?: string;
  tone?: string;
}) {
  return (
    <span className="flex flex-wrap items-baseline justify-between gap-x-3">
      <span className="flex-1 max-w-full text-[15px] font-semibold text-ink leading-snug break-words">
        {name}
      </span>
      {amount !== undefined && (
        <span className={`ml-auto tabular-amount text-[15px] font-semibold whitespace-nowrap ${tone}`}>
          {amount}
        </span>
      )}
    </span>
  );
}

/* ---------- Segmented control ---------- */

export function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
  fitLabels = false,
  className = '',
}: {
  label: string;
  options: Array<{
    value: T;
    label: ReactNode;
    icon?: LucideIcon;
    badge?: string;
    ariaLabel?: string;
  }>;
  value: T;
  onChange: (next: T) => void;
  /** Gives longer labels more room instead of making every option equally wide. */
  fitLabels?: boolean;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`grid ${fitLabels ? 'auto-cols-auto' : 'auto-cols-fr'} grid-flow-col gap-0.5 p-[3px] rounded-2xl bg-subtle ${className}`}
    >
      {options.map((option) => {
        const active = option.value === value;
        const Icon = option.icon;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            aria-label={option.ariaLabel}
            onClick={() => onChange(option.value)}
            className={`min-h-11 min-w-0 px-1.5 sm:px-3 ${
              fitLabels ? 'max-[359px]:px-1 max-[359px]:text-[13px]' : ''
            } rounded-[0.8rem] text-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
              active
                ? 'bg-sheet text-ink font-semibold shadow-sm ring-1 ring-rule'
                : 'text-ink-muted font-medium hover:text-ink active:bg-hover'
            }`}
          >
            {Icon && <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />}
            {option.label}
            {option.badge && (
              <span className="min-w-5 px-1.5 rounded-full bg-warning-soft text-warning text-xs font-semibold leading-5 tabular-nums">
                {option.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Month switcher ---------- */

export function MonthSwitcher({
  month,
  onChange,
  as: Heading = 'h2',
  id,
}: {
  month: string;
  onChange: (month: string) => void;
  as?: 'h2' | 'h3';
  id?: string;
}) {
  const currentMonth = toMonthKey();
  return (
    <div className="flex items-center justify-between gap-2">
      <Heading id={id} aria-live="polite" className="min-w-0 text-base font-semibold text-ink">
        {formatMonthLabel(month)}
      </Heading>
      <div className="flex items-center shrink-0 -mr-2">
        {month !== currentMonth && (
          <button
            type="button"
            onClick={() => onChange(currentMonth)}
            className="min-h-12 px-3 rounded-full text-[13px] font-semibold text-accent hover:bg-accent-soft transition-colors whitespace-nowrap"
          >
            This month
          </button>
        )}
        <button
          type="button"
          onClick={() => onChange(shiftMonthKey(month, -1))}
          aria-label="Previous month"
          className={iconBtn}
        >
          <ChevronLeft className="w-5 h-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => onChange(shiftMonthKey(month, 1))}
          aria-label="Next month"
          className={iconBtn}
        >
          <ChevronRight className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/* ---------- Progress ---------- */

export type ProgressTone = 'accent' | 'warning' | 'expense';

const PROGRESS_FILL: Record<ProgressTone, string> = {
  accent: 'bg-accent',
  warning: 'bg-warning',
  expense: 'bg-expense',
};

export function ProgressBar({
  percent,
  tone = 'accent',
  label,
  className = 'h-2',
}: {
  percent: number;
  tone?: ProgressTone;
  /** Omit when the same figure is already written next to the bar. */
  label?: string;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div
      className={`w-full rounded-full overflow-hidden bg-subtle ${className}`}
      {...(label
        ? {
            role: 'progressbar',
            'aria-label': label,
            'aria-valuenow': clamped,
            'aria-valuemin': 0,
            'aria-valuemax': 100,
          }
        : { 'aria-hidden': true })}
    >
      <div
        className={`h-full w-full rounded-full origin-left transition-transform duration-300 ease-out ${PROGRESS_FILL[tone]}`}
        style={{ transform: `translateX(${clamped - 100}%)` }}
      />
    </div>
  );
}

/* ---------- Form field ---------- */

export interface FieldControlProps {
  id: string;
  'aria-invalid': boolean;
  'aria-describedby': string | undefined;
  className: string;
}

/** Visible label, hint and error wired to the control. Inputs stay 16px so iOS never zooms. */
export function Field({
  label,
  hint,
  warning,
  error,
  className = '',
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  /** Something to check that doesn't stop anyone from saving. */
  warning?: string;
  error?: string;
  className?: string;
  children: (control: FieldControlProps) => ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const warningId = `${id}-warning`;
  const describedBy =
    [error && errorId, warning && warningId, hint && hintId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`space-y-1.5 min-w-0 ${className}`}>
      <label htmlFor={id} className="block text-[13px] font-semibold text-ink-secondary">
        {label}
      </label>
      {children({
        id,
        'aria-invalid': Boolean(error),
        'aria-describedby': describedBy,
        className: `block w-full min-w-0 min-h-12 px-3.5 rounded-2xl border bg-canvas text-base text-ink placeholder:text-ink-muted transition-colors disabled:opacity-60 ${
          error ? 'border-expense' : 'border-rule-strong/70 focus:border-accent'
        }`,
      })}
      {error && <FieldError id={errorId}>{error}</FieldError>}
      {warning && <FieldWarning id={warningId}>{warning}</FieldWarning>}
      {hint && (
        <p id={hintId} className="text-[13px] text-ink-muted leading-snug">
          {hint}
        </p>
      )}
    </div>
  );
}

/** Something to check. It never stops anyone from saving. */
export function FieldWarning({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p
      id={id}
      role="status"
      className="flex items-start gap-1.5 text-[13px] font-medium text-expense leading-snug"
    >
      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="text-[13px] font-medium text-expense leading-snug">
      {children}
    </p>
  );
}
