import { Repeat2, Trash2 } from 'lucide-react';
import { memo, useRef, useState, type TouchEvent } from 'react';
import { formatShortDate } from '../lib/dates';
import { accountDirection } from '../lib/ledger';
import { formatMinor } from '../lib/money';
import { describeTrade } from '../lib/investmentText';
import { describeOwedEntry } from '../lib/owedText';
import {
  isOwedType,
  isTradeType,
  TRANSACTION_TYPE_LABELS,
  type Account,
  type Category,
  type CurrencyCode,
  type Investment,
  type Person,
  type Transaction,
} from '../types';
import { AccountStrip } from './AccountIcon';
import { EntryIcon } from './EntryIcon';

const REVEAL_PX = 88;
const SNAP_THRESHOLD_PX = 44;
const AXIS_LOCK_PX = 8;

/**
 * Tap opens the entry (where it can also be repeated or deleted). On touch, swiping left reveals
 * Delete as a shortcut; with a mouse there are Repeat and Delete buttons.
 */
export const TransactionRow = memo(function TransactionRow({
  transaction,
  currency,
  accountMap,
  categoryMap,
  personMap,
  investmentMap,
  showDate = false,
  onEdit,
  onRepeat,
  onDelete,
}: {
  transaction: Transaction;
  currency: CurrencyCode;
  accountMap: Record<string, Account>;
  categoryMap: Record<string, Category>;
  personMap: Record<string, Person>;
  investmentMap: Record<string, Investment>;
  showDate?: boolean;
  onEdit: (tx: Transaction) => void;
  /** Adds the same entry again, dated today. */
  onRepeat: (tx: Transaction) => void;
  onDelete: (tx: Transaction) => void;
}) {
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const touchRef = useRef<{
    x: number;
    y: number;
    baseOffset: number;
    axis: 'x' | 'y' | null;
  } | null>(null);
  const didSwipeRef = useRef(false);

  const { type, amountMinor } = transaction;
  const sourceAccount = accountMap[transaction.accountId]?.name ?? 'Deleted account';
  const destAccount = transaction.toAccountId
    ? accountMap[transaction.toAccountId]?.name ?? 'Deleted account'
    : '';
  const categoryName = transaction.categoryId
    ? categoryMap[transaction.categoryId]?.name ?? 'Uncategorized'
    : 'Uncategorized';

  const investmentName = transaction.investmentId
    ? investmentMap[transaction.investmentId]?.name ?? 'Deleted investment'
    : '';

  // What the entry is about, when it has no note of its own.
  const subject =
    type === 'transfer'
      ? `${sourceAccount} to ${destAccount}`
      : isOwedType(type)
        ? describeOwedEntry(type, personMap[transaction.personId ?? '']?.name ?? 'someone')
        : isTradeType(type)
          ? investmentName
          : categoryName;
  const title = transaction.note.trim() || subject;
  const details = [
    showDate ? formatShortDate(transaction.date) : '',
    isTradeType(type) ? describeTrade(type, transaction.unitsE4) : '',
    subject,
    isTradeType(type) ? '' : investmentName,
    type === 'transfer' ? '' : sourceAccount,
  ]
    .filter((part) => part && part !== title)
    .join(' · ');

  const signedMinor = type === 'transfer' ? amountMinor : accountDirection(type) * amountMinor;
  const amountText = formatMinor(signedMinor, currency, {
    showSign: type !== 'transfer' && accountDirection(type) > 0,
    hideCurrency: true,
  });
  const amountTone =
    type === 'income' ? 'text-income' : type === 'expense' ? 'text-ink' : 'text-transfer';

  function handleTouchStart(e: TouchEvent) {
    if (e.touches.length !== 1) return;
    didSwipeRef.current = false;
    touchRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      baseOffset: offsetX,
      axis: null,
    };
  }

  function handleTouchMove(e: TouchEvent) {
    const start = touchRef.current;
    if (!start || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;
    if (!start.axis) {
      if (Math.abs(dx) < AXIS_LOCK_PX && Math.abs(dy) < AXIS_LOCK_PX) return;
      start.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (start.axis === 'x') setDragging(true);
    }
    if (start.axis !== 'x') return;
    didSwipeRef.current = true;
    setOffsetX(Math.max(-REVEAL_PX, Math.min(0, start.baseOffset + dx)));
  }

  function handleTouchEnd() {
    const start = touchRef.current;
    touchRef.current = null;
    if (start?.axis !== 'x') return;
    setDragging(false);
    setOffsetX((current) => (current <= -SNAP_THRESHOLD_PX ? -REVEAL_PX : 0));
  }

  return (
    <div className="relative overflow-hidden">
      {offsetX < 0 && (
        <button
          type="button"
          onClick={() => {
            setOffsetX(0);
            onDelete(transaction);
          }}
          aria-label={`Delete ${title}`}
          style={{ width: REVEAL_PX }}
          className="absolute inset-y-0 right-0 bg-expense-soft text-expense flex flex-col items-center justify-center gap-1 text-[13px] font-semibold"
        >
          <Trash2 className="w-5 h-5" aria-hidden="true" />
          Delete
        </button>
      )}

      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={offsetX !== 0 || dragging ? { transform: `translateX(${offsetX}px)` } : undefined}
        className={`relative flex items-center bg-sheet touch-pan-y ${
          dragging ? '' : 'transition-transform duration-150 ease-out'
        }`}
      >
        <AccountStrip
          accounts={[
            accountMap[transaction.accountId],
            ...(transaction.toAccountId ? [accountMap[transaction.toAccountId]] : []),
          ]}
        />
        <button
          type="button"
          onClick={() => {
            if (didSwipeRef.current) {
              didSwipeRef.current = false;
              return;
            }
            if (offsetX !== 0) {
              setOffsetX(0);
              return;
            }
            onEdit(transaction);
          }}
          aria-label={`${title}, ${TRANSACTION_TYPE_LABELS[type]}, ${formatMinor(signedMinor, currency)}, ${details}. Edit`}
          className="flex-1 min-w-0 min-h-16 px-3.5 sm:px-4 py-3 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 text-left hover:bg-subtle/60 active:bg-subtle transition-colors"
        >
          <span className="row-span-2 self-center">
            <EntryIcon type={type} categoryName={categoryName} />
          </span>
          <span className="text-[15px] font-medium text-ink leading-snug line-clamp-3 break-words">
            {title}
          </span>
          <span
            className={`tabular-amount self-start text-[15px] font-semibold leading-snug whitespace-nowrap ${amountTone}`}
          >
            {amountText}
          </span>
          <span className="col-start-2 col-span-2 mt-0.5 text-[13px] text-ink-muted leading-snug break-words">
            {details}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onRepeat(transaction)}
          aria-label={`Repeat ${title} today`}
          title="Repeat today"
          className="hidden sm:inline-flex pointer-coarse:hidden size-12 shrink-0 items-center justify-center rounded-full text-ink-muted hover:text-ink hover:bg-subtle transition-colors"
        >
          <Repeat2 className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => onDelete(transaction)}
          aria-label={`Delete ${title}`}
          title="Delete"
          className="hidden sm:inline-flex pointer-coarse:hidden size-12 mr-1 shrink-0 items-center justify-center rounded-full text-ink-muted hover:text-expense hover:bg-expense-soft transition-colors"
        >
          <Trash2 className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
});
