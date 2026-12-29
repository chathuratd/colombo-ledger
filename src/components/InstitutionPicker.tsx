import { Plus } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import type { Institution, InstitutionKind } from '../types';
import { institutionsOfKind } from '../lib/institutions';
import { btnSecondary, btnSoft, Field, FieldError } from './ui';

/**
 * Selects a bank or investment institution (kept separate by kind), with inline creation.
 */
export function InstitutionPicker({
  kind,
  label,
  institutions,
  value,
  hint,
  onChange,
  onCreate,
}: {
  kind: InstitutionKind;
  label: string;
  institutions: Institution[];
  value: string;
  hint?: string;
  onChange: (institutionId: string) => void;
  onCreate: (name: string, kind: InstitutionKind) => Promise<string | null>;
}) {
  const inputId = useId();
  const errorId = `${inputId}-error`;
  const addBtnRef = useRef<HTMLButtonElement>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [addError, setAddError] = useState('');
  const [busy, setBusy] = useState(false);

  const options = institutionsOfKind(institutions, kind);
  const noun = kind === 'bank' ? 'bank' : 'institution';
  const placeholder = kind === 'bank' ? 'e.g. HNB, Sampath Bank' : 'e.g. CAL, NDB Wealth';

  function finishAdding() {
    setAdding(false);
    setName('');
    setAddError('');
    window.setTimeout(() => addBtnRef.current?.focus(), 0);
  }

  async function add() {
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setAddError(`Enter a ${noun} name.`);
      return;
    }
    const existing = options.find((item) => item.name.toLowerCase() === trimmed.toLowerCase());
    if (existing) {
      onChange(existing.id);
      finishAdding();
      return;
    }
    setBusy(true);
    const id = await onCreate(trimmed, kind);
    setBusy(false);
    if (id === null) {
      setAddError('That didn’t save. Please try again.');
      return;
    }
    onChange(id);
    finishAdding();
  }

  return (
    <div className="space-y-2">
      <div className="flex items-end gap-2">
        <div className="flex-1 min-w-0">
          <Field label={label} hint={adding ? undefined : hint}>
            {(control) => (
              <select
                {...control}
                value={value}
                onChange={(e) => onChange(e.target.value)}
              >
                <option value="">None</option>
                {options.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        {!adding && (
          <button
            ref={addBtnRef}
            type="button"
            onClick={() => setAdding(true)}
            className={`${btnSoft} shrink-0 min-h-12 ${!adding && hint ? 'mb-[22px]' : ''}`}
          >
            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
            New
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
            maxLength={80}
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
              // Enter adds the institution here instead of saving the outer form.
              e.preventDefault();
              if (!e.nativeEvent.isComposing) void add();
            }}
            placeholder={placeholder}
            className={`block w-full min-h-12 px-3.5 rounded-2xl border bg-canvas text-base text-ink placeholder:text-ink-muted ${
              addError ? 'border-expense' : 'border-rule-strong/70 focus:border-accent'
            }`}
          />
          {addError && <FieldError id={errorId}>{addError}</FieldError>}
          <div className="flex gap-2">
            <button type="button" onClick={finishAdding} className={btnSecondary}>
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void add()}
              className={`${btnSoft} flex-1`}
            >
              {busy ? 'Adding…' : `Add ${noun}`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
