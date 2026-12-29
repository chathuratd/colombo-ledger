import { Plus } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { btnSecondary, btnSoft, Field, FieldError } from './ui';

const chip = 'max-w-full min-h-11 px-4 rounded-full border text-sm truncate transition-colors';

/**
 * Pick one by name, or add a new one on the spot. Shows the recent ones first, with the rest one
 * tap away.
 */
export function ChipPicker({
  label,
  noun,
  placeholder,
  items,
  recentIds,
  value,
  error,
  hint,
  optional = false,
  typeOptions,
  onChange,
  onCreate,
}: {
  label: string;
  /** For "New category" and "Category name". */
  noun: string;
  placeholder: string;
  items: Array<{ id: string; name: string }>;
  recentIds: string[];
  value: string;
  error?: string;
  hint?: string;
  /** Choosing the chosen one again clears it. */
  optional?: boolean;
  /** Asks what type a new one is. The first is chosen to begin with. */
  typeOptions?: Array<{ value: string; label: string }>;
  onChange: (id: string) => void;
  /** Resolves to the new item's id, or null when saving failed. */
  onCreate: (name: string, type: string) => Promise<string | null>;
}) {
  const inputId = useId();
  const errorId = `${inputId}-error`;
  const newButtonRef = useRef<HTMLButtonElement>(null);
  const [showAll, setShowAll] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState(typeOptions?.[0]?.value ?? '');
  const [addError, setAddError] = useState('');
  const [busy, setBusy] = useState(false);

  const recent = recentIds
    .map((id) => items.find((item) => item.id === id))
    .filter((item) => item !== undefined);
  const canCollapse = recent.length > 0 && items.length > recent.length;
  const selected = items.find((item) => item.id === value);
  const visible =
    showAll || !canCollapse
      ? items
      : selected && !recent.includes(selected)
        ? [selected, ...recent]
        : recent;

  function finishAdding() {
    setAdding(false);
    setName('');
    setAddError('');
    // The input that had focus is gone, so put focus where it came from.
    window.setTimeout(() => newButtonRef.current?.focus(), 0);
  }

  async function add() {
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setAddError('Enter a name.');
      return;
    }
    const existing = items.find((item) => item.name.toLowerCase() === trimmed.toLowerCase());
    if (existing) {
      onChange(existing.id);
      finishAdding();
      return;
    }
    setBusy(true);
    const id = await onCreate(trimmed, type);
    setBusy(false);
    if (id === null) {
      setAddError('That didn’t save. Please try again.');
      return;
    }
    onChange(id);
    finishAdding();
  }

  return (
    <div className="space-y-2" role="group" aria-label={label}>
      <p className="text-[13px] font-semibold text-ink-secondary">{label}</p>
      <div className="flex flex-wrap gap-2">
        {visible.map((item) => {
          const active = item.id === value;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChange(optional && active ? '' : item.id)}
              aria-pressed={active}
              className={`${chip} ${
                active
                  ? 'border-accent bg-accent text-accent-ink font-semibold'
                  : 'border-rule-strong/70 bg-sheet text-ink-secondary font-medium hover:bg-subtle active:bg-hover'
              }`}
            >
              {item.name}
            </button>
          );
        })}
        {canCollapse && (
          <button
            type="button"
            onClick={() => setShowAll((shown) => !shown)}
            aria-expanded={showAll}
            className="min-h-11 px-4 rounded-full text-sm font-semibold text-accent bg-accent-soft whitespace-nowrap"
          >
            {showAll ? 'Show fewer' : `All ${items.length}`}
          </button>
        )}
        {!adding && (
          <button
            ref={newButtonRef}
            type="button"
            onClick={() => setAdding(true)}
            className={`${chip} border-dashed border-rule-strong text-ink-secondary font-medium inline-flex items-center gap-1.5 hover:bg-subtle active:bg-hover`}
          >
            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
            New {noun}
          </button>
        )}
      </div>

      {adding && (
        <div className="rounded-2xl bg-subtle p-3 space-y-2">
          <label htmlFor={inputId} className="block text-[13px] font-semibold text-ink-secondary">
            New {noun}
          </label>
          <input
            id={inputId}
            type="text"
            autoFocus
            autoComplete="off"
            enterKeyHint="done"
            value={name}
            aria-invalid={Boolean(addError)}
            aria-describedby={addError ? errorId : undefined}
            onChange={(e) => {
              setName(e.target.value);
              setAddError('');
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              // Enter adds the name here instead of saving the whole form.
              e.preventDefault();
              if (!e.nativeEvent.isComposing) void add();
            }}
            placeholder={placeholder}
            className={`block w-full min-h-12 px-3.5 rounded-2xl border bg-canvas text-base text-ink placeholder:text-ink-muted ${
              addError ? 'border-expense' : 'border-rule-strong/70 focus:border-accent'
            }`}
          />
          {addError && <FieldError id={errorId}>{addError}</FieldError>}
          {typeOptions && (
            <Field label="Type">
              {(control) => (
                <select {...control} value={type} onChange={(e) => setType(e.target.value)}>
                  {typeOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={finishAdding} className={btnSecondary}>
              Cancel
            </button>
            <button type="button" disabled={busy} onClick={() => void add()} className={`${btnSoft} flex-1`}>
              {busy ? 'Adding…' : `Add ${noun}`}
            </button>
          </div>
        </div>
      )}
      {error && <FieldError>{error}</FieldError>}
      {hint && <p className="text-[13px] text-ink-muted leading-snug">{hint}</p>}
    </div>
  );
}
