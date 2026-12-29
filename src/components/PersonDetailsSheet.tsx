import { HandCoins, Pencil } from 'lucide-react';
import { isOwedType, type Person, type Transaction } from '../types';
import { formatMinor } from '../lib/money';
import type { PersonBalance } from '../lib/owed';
import { describeOwedEntry } from '../lib/owedText';
import { DetailRow, RecentEntries, useLeaveFor } from './DetailParts';
import type { PlanSheetProps } from './PlanSheets';
import { Sheet } from './Sheet';
import { btnPrimary, btnSecondary } from './ui';

/** What is open with one person, and the entries behind it. */
export function PersonDetailsSheet({
  open,
  onClose,
  currency,
  row,
  entries,
  accountNames,
  canSettle,
  onSettle,
  onEdit,
  onOpenEntry,
  onViewEntries,
}: Omit<PlanSheetProps, 'errorMessage'> & {
  row: PersonBalance;
  /** Entries with this person, newest first. */
  entries: Transaction[];
  accountNames: Record<string, string>;
  /** False until there is an account the money can go to or come from. */
  canSettle: boolean;
  onSettle: (person: Person, balanceMinor: number) => void;
  onEdit: (person: Person) => void;
  onOpenEntry: (entry: Transaction) => void;
  onViewEntries: (personId: string) => void;
}) {
  const { leaveFor, onExited } = useLeaveFor(onClose);
  const { person, balanceMinor } = row;
  const before = person.openingBalanceMinor;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      onExited={onExited}
      title={person.name}
      closeLabel="Close person details"
      footer={
        <>
          <button type="button" onClick={() => leaveFor(() => onEdit(person))} className={btnSecondary}>
            <Pencil className="w-4 h-4" aria-hidden="true" />
            Edit
          </button>
          {balanceMinor !== 0 && canSettle ? (
            <button
              type="button"
              onClick={() => leaveFor(() => onSettle(person, balanceMinor))}
              className={`${btnPrimary} flex-1`}
            >
              <HandCoins className="w-4 h-4" aria-hidden="true" />
              Settle up
            </button>
          ) : (
            <button type="button" onClick={onClose} className={`${btnPrimary} flex-1`}>
              Done
            </button>
          )}
        </>
      }
    >
      <div>
        <p className="text-[13px] text-ink-muted">
          {balanceMinor === 0 ? 'You’re even' : balanceMinor > 0 ? 'Owes you' : 'You owe'}
        </p>
        <p className="font-display text-2xl leading-tight font-medium text-ink tabular-nums break-words">
          {formatMinor(Math.abs(balanceMinor), currency)}
        </p>
      </div>
      {(before !== 0 || person.note) && (
        <dl className="divide-y divide-rule border-y border-rule">
          {before !== 0 && (
            <DetailRow label="Before your first entry">
              {before > 0 ? 'Owed you' : 'You owed'}{' '}
              <span className="tabular-nums">
                {formatMinor(Math.abs(before), currency, { hideCurrency: true })}
              </span>
            </DetailRow>
          )}
          {person.note && <DetailRow label="Note">{person.note}</DetailRow>}
        </dl>
      )}
      {entries.length === 0 && (
        <p className="text-sm text-ink-muted">Nothing has been given or paid back in this app yet.</p>
      )}
      <RecentEntries
        entries={entries}
        currency={currency}
        accountNames={accountNames}
        describe={(entry) => (isOwedType(entry.type) ? describeOwedEntry(entry.type, person.name) : entry.note)}
        onOpen={(entry) => leaveFor(() => onOpenEntry(entry))}
        onViewAll={() => leaveFor(() => onViewEntries(person.id))}
      />
    </Sheet>
  );
}
