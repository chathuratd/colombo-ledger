import { ArrowDownLeft, ArrowUpRight, HandCoins, Pencil, Plus, Trash2 } from 'lucide-react';
import type { CurrencyCode, Person } from '../types';
import { formatShortDate } from '../lib/dates';
import { formatMinor } from '../lib/money';
import type { OwedSummary, PersonBalance } from '../lib/owed';
import { EmptyState } from './FeedbackStates';
import { RowActions, type RowAction } from './RowActions';
import { btnPrimary, btnSecondary, btnSoft, card, SectionBar } from './ui';

/** "Owes you 3,000.00", with an arrow for the direction so color is never the only sign. */
export function OwedAmount({
  balanceMinor,
  currency,
}: {
  balanceMinor: number;
  currency: CurrencyCode;
}) {
  const owesYou = balanceMinor > 0;
  const Icon = owesYou ? ArrowDownLeft : ArrowUpRight;
  return (
    <span className="shrink-0 text-right">
      <span
        className={`text-[13px] font-medium inline-flex items-center gap-1 ${
          owesYou ? 'text-income' : 'text-warning'
        }`}
      >
        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
        {owesYou ? 'Owes you' : 'You owe'}
      </span>
      <span className="block tabular-amount text-[15px] font-semibold text-ink">
        {formatMinor(Math.abs(balanceMinor), currency, { hideCurrency: true })}
      </span>
    </span>
  );
}

function entryText({ entryCount, lastDate }: PersonBalance): string {
  if (entryCount === 0) return 'No entries yet';
  const count = `${entryCount} ${entryCount === 1 ? 'entry' : 'entries'}`;
  return lastDate ? `${count} · last ${formatShortDate(lastDate)}` : count;
}

/** The Owed section of Plan: who owes you, and whom you owe. */
export function OwedView({
  summary,
  currency,
  canAddEntry,
  onAddEntry,
  onAddPerson,
  onEditPerson,
  onDeletePerson,
  onSettle,
  onViewPerson,
}: {
  summary: OwedSummary;
  currency: CurrencyCode;
  /** False until there is an account the money can go from. */
  canAddEntry: boolean;
  onAddEntry: () => void;
  onAddPerson: () => void;
  onEditPerson: (person: Person) => void;
  onDeletePerson: (person: Person) => void;
  onSettle: (person: Person, balanceMinor: number) => void;
  onViewPerson: (personId: string) => void;
}) {
  if (summary.open.length + summary.settled.length === 0) {
    return (
      <EmptyState
        title="No money owed"
        description="Note down what you lend, borrow, and pay back, and see who still owes whom."
        action={
          <div className="flex flex-wrap items-center justify-center gap-2">
            {canAddEntry && (
              <button type="button" onClick={onAddEntry} className={btnPrimary}>
                Add first entry
              </button>
            )}
            <button
              type="button"
              onClick={onAddPerson}
              className={canAddEntry ? btnSecondary : btnPrimary}
            >
              Add person
            </button>
          </div>
        }
      />
    );
  }

  const renderRow = (row: PersonBalance) => {
    const { person, balanceMinor } = row;
    const actions: RowAction[] = [
      { label: 'Edit', icon: Pencil, onSelect: () => onEditPerson(person) },
    ];
    if (balanceMinor !== 0 && canAddEntry) {
      actions.unshift({
        label: 'Settle up',
        icon: HandCoins,
        onSelect: () => onSettle(person, balanceMinor),
      });
    }
    // Entries need the person they are about, so only someone without any can go.
    if (row.entryCount === 0) {
      actions.push({
        label: 'Delete',
        icon: Trash2,
        danger: true,
        onSelect: () => onDeletePerson(person),
      });
    }
    return (
      <li key={person.id} className="flex items-center pr-1">
        <button
          type="button"
          onClick={() => (row.entryCount > 0 ? onViewPerson(person.id) : onEditPerson(person))}
          className="flex-1 min-w-0 pl-4 pr-2 py-3.5 flex items-center gap-3 text-left hover:bg-subtle/60 active:bg-subtle transition-colors"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold text-ink leading-snug break-words">
              {person.name}
            </span>
            <span className="block text-[13px] text-ink-muted leading-snug">{entryText(row)}</span>
            {person.note && (
              <span className="block text-[13px] text-ink-muted leading-snug break-words">
                {person.note}
              </span>
            )}
          </span>
          {balanceMinor === 0 ? (
            <span className="shrink-0 text-[13px] text-ink-muted">Even</span>
          ) : (
            <OwedAmount balanceMinor={balanceMinor} currency={currency} />
          )}
        </button>
        <RowActions subject={person.name} actions={actions} />
      </li>
    );
  };

  return (
    <>
      <section aria-label="Total owed" className={`${card} p-4 sm:p-5`}>
        <dl className="grid grid-cols-2 gap-4">
          {[
            { label: 'Owed to you', value: summary.owedToYouMinor },
            { label: 'You owe', value: summary.youOweMinor },
          ].map((item) => (
            <div key={item.label} className="min-w-0">
              <dt className="text-[13px] text-ink-muted">{item.label}</dt>
              <dd className="font-display text-[clamp(1.25rem,6vw,1.75rem)] leading-tight font-medium text-ink tabular-nums break-words">
                {formatMinor(item.value, currency, { hideCurrency: true })}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 pt-3 border-t border-rule text-[13px] text-ink-muted leading-snug">
          Not part of your balance until it’s paid.
        </p>
      </section>

      <section aria-labelledby="owed-list-heading">
        <SectionBar
          id="owed-list-heading"
          title="People"
          action={
            <button
              type="button"
              onClick={canAddEntry ? onAddEntry : onAddPerson}
              className={btnSoft}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              {canAddEntry ? 'Add entry' : 'Add person'}
            </button>
          }
        />
        {summary.open.length > 0 ? (
          <ul className={`${card} divide-y divide-rule overflow-hidden`}>
            {summary.open.map(renderRow)}
          </ul>
        ) : (
          <p className={`${card} p-4 text-sm text-ink-muted`}>Everyone is even with you.</p>
        )}
        {canAddEntry && (
          <button
            type="button"
            onClick={onAddPerson}
            className="mt-2 min-h-12 px-3 rounded-full text-[13px] font-semibold text-accent hover:bg-accent-soft transition-colors inline-flex items-center gap-1"
          >
            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
            Add a person
          </button>
        )}
      </section>

      {summary.settled.length > 0 && (
        <section aria-labelledby="settled-heading">
          <h2 id="settled-heading" className="font-display text-xl font-medium text-ink pl-1 mb-2.5">
            Even
          </h2>
          <ul className={`${card} divide-y divide-rule overflow-hidden`}>
            {summary.settled.map(renderRow)}
          </ul>
        </section>
      )}
    </>
  );
}
