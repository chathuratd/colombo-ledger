import { Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import { memo, useCallback, useDeferredValue, useMemo, useState, type RefObject } from 'react';
import type {
  Account,
  BillType,
  Category,
  CurrencyCode,
  Investment,
  Person,
  SortOption,
  Transaction,
  TransactionFilters,
  TransactionType,
} from '../types';
import { accountFieldLabel } from '../lib/accountGroups';
import { formatMonthLabel } from '../lib/dates';
import { SORT_LABELS } from '../lib/filters';
import { filterAndSortTransactions, groupTransactionsByDay } from '../lib/ledger';
import { formatMinor } from '../lib/money';
import type { Holding } from '../lib/investments';
import { describeOwedBalance } from '../lib/owedText';
import { formatUnits } from '../lib/units';
import { AccountOptions } from './AccountOptions';
import { DayGroupList } from './DayGroupList';
import { EmptyState } from './FeedbackStates';
import { Sheet } from './Sheet';
import { TransactionRow } from './TransactionRow';
import { btnPrimary, btnSecondary, card, Field, PageHeading, pageClass, Segmented } from './ui';

const PAGE_SIZE = 60;

const TYPE_TABS: Array<{ value: 'all' | BillType; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfer' },
];

const byId = <T extends { id: string }>(items: T[]): Record<string, T> =>
  Object.fromEntries(items.map((item) => [item.id, item]));

export function TransactionsView({
  accounts,
  categories,
  transactions,
  people,
  personBalances,
  investments,
  holdings,
  currency,
  filters,
  onFiltersChange,
  onClearFilters,
  onOpenNewTransaction,
  onEditTransaction,
  onRepeatTransaction,
  onDeleteTransaction,
  searchInputRef,
}: {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  people: Person[];
  /** Above zero: they owe you. */
  personBalances: Record<string, number>;
  investments: Investment[];
  holdings: Record<string, Holding>;
  currency: CurrencyCode;
  filters: TransactionFilters;
  onFiltersChange: (change: (previous: TransactionFilters) => TransactionFilters) => void;
  onClearFilters: () => void;
  onOpenNewTransaction: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onRepeatTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (tx: Transaction) => void;
  searchInputRef?: RefObject<HTMLInputElement | null>;
}) {
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const accountMap = useMemo(() => byId(accounts), [accounts]);
  const categoryMap = useMemo(() => byId(categories), [categories]);
  const personMap = useMemo(() => byId(people), [people]);
  const investmentMap = useMemo(() => byId(investments), [investments]);

  const availableMonths = useMemo(
    () => [...new Set(transactions.map((t) => t.date.slice(0, 7)))].sort().reverse(),
    [transactions],
  );

  // The list may lag a moment behind, so typing in the search never waits for it.
  const listFilters = useDeferredValue(filters);
  const filtered = useMemo(
    () =>
      filterAndSortTransactions(
        transactions,
        listFilters,
        accountMap,
        categoryMap,
        personMap,
        currency,
        investmentMap,
      ),
    [transactions, listFilters, accountMap, categoryMap, personMap, currency, investmentMap],
  );

  const showMore = useCallback(() => setVisibleCount((count) => count + PAGE_SIZE), []);
  const applyFilters = (patch: Partial<TransactionFilters>) => {
    setVisibleCount(PAGE_SIZE);
    onFiltersChange((previous) => ({ ...previous, ...patch }));
  };
  const clearFilters = () => {
    setVisibleCount(PAGE_SIZE);
    onClearFilters();
  };

  const activeChips: Array<{ key: string; label: string; clear: Partial<TransactionFilters> }> = [];
  if (filters.month !== 'all') {
    activeChips.push({ key: 'month', label: formatMonthLabel(filters.month), clear: { month: 'all' } });
  }
  if (filters.accountId !== 'all') {
    activeChips.push({
      key: 'account',
      label: accountMap[filters.accountId]?.name ?? 'Deleted account',
      clear: { accountId: 'all' },
    });
  }
  if (filters.categoryId !== 'all') {
    activeChips.push({
      key: 'category',
      label: categoryMap[filters.categoryId]?.name ?? 'Deleted category',
      clear: { categoryId: 'all' },
    });
  }
  if (filters.personId !== 'all') {
    activeChips.push({
      key: 'person',
      label:
        filters.personId === 'any'
          ? 'Money owed'
          : personMap[filters.personId]?.name ?? 'Deleted person',
      clear: { personId: 'all' },
    });
  }
  if (filters.investmentId !== 'all') {
    activeChips.push({
      key: 'investment',
      label:
        filters.investmentId === 'any'
          ? 'Investments'
          : investmentMap[filters.investmentId]?.name ?? 'Deleted investment',
      clear: { investmentId: 'all' },
    });
  }
  if (filters.sort !== 'date-desc') {
    activeChips.push({ key: 'sort', label: SORT_LABELS[filters.sort], clear: { sort: 'date-desc' } });
  }

  const filterFields = (
    <>
      <Field label="Month">
        {(control) => (
          <select {...control} value={filters.month} onChange={(e) => applyFilters({ month: e.target.value })}>
            <option value="all">All months</option>
            {/* Keep a linked month selectable even when it has no entries. */}
            {filters.month !== 'all' && !availableMonths.includes(filters.month) && (
              <option value={filters.month}>{formatMonthLabel(filters.month)}</option>
            )}
            {availableMonths.map((month) => (
              <option key={month} value={month}>
                {formatMonthLabel(month)}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label={accountFieldLabel(accounts)}>
        {(control) => (
          <select
            {...control}
            value={filters.accountId}
            onChange={(e) => applyFilters({ accountId: e.target.value })}
          >
            <option value="all">All accounts</option>
            <AccountOptions accounts={accounts} markArchived />
          </select>
        )}
      </Field>
      <Field label="Category">
        {(control) => (
          <select
            {...control}
            value={filters.categoryId}
            onChange={(e) => applyFilters({ categoryId: e.target.value })}
          >
            <option value="all">All categories</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      {people.length > 0 && (
        <Field label="Money owed">
          {(control) => (
            <select
              {...control}
              value={filters.personId}
              onChange={(e) => applyFilters({ personId: e.target.value })}
            >
              <option value="all">All entries</option>
              <option value="any">With anyone</option>
              {people.map((person) => (
                <option key={person.id} value={person.id}>
                  With {person.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      {investments.length > 0 && (
        <Field label="Investments">
          {(control) => (
            <select
              {...control}
              value={filters.investmentId}
              onChange={(e) => applyFilters({ investmentId: e.target.value })}
            >
              <option value="all">All entries</option>
              <option value="any">Any investment</option>
              {investments.map((investment) => (
                <option key={investment.id} value={investment.id}>
                  {investment.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      <Field label="Sort by">
        {(control) => (
          <select
            {...control}
            value={filters.sort}
            onChange={(e) => applyFilters({ sort: e.target.value as SortOption })}
          >
            {(Object.keys(SORT_LABELS) as SortOption[]).map((option) => (
              <option key={option} value={option}>
                {SORT_LABELS[option]}
              </option>
            ))}
          </select>
        )}
      </Field>
    </>
  );

  return (
    <div className={`${pageClass} max-w-[920px]`}>
      <PageHeading
        title="History"
        action={
          <button type="button" onClick={onOpenNewTransaction} className={btnPrimary}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            Add entry
          </button>
        }
      />

      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-[18px] h-[18px] text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              value={filters.query}
              onChange={(e) => applyFilters({ query: e.target.value })}
              onKeyDown={(e) => {
                // Dismiss the phone keyboard; results already update while typing.
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
              }}
              placeholder="Note or amount"
              aria-label="Search entries by note, amount, category, person, investment or account"
              className="w-full min-h-12 pl-11 pr-12 rounded-2xl border border-rule-strong/70 bg-sheet text-base text-ink placeholder:text-ink-muted focus:border-accent"
            />
            {filters.query && (
              <button
                type="button"
                onClick={() => applyFilters({ query: '' })}
                aria-label="Clear search"
                className="absolute right-0 top-0 size-12 inline-flex items-center justify-center rounded-full text-ink-muted hover:text-ink"
              >
                <X className="w-[18px] h-[18px]" aria-hidden="true" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setFilterSheetOpen(true)}
            aria-label={`Filters and sorting${activeChips.length > 0 ? `, ${activeChips.length} active` : ''}`}
            aria-haspopup="dialog"
            className={`sm:hidden relative size-12 shrink-0 rounded-2xl border inline-flex items-center justify-center transition-colors ${
              activeChips.length > 0
                ? 'border-accent bg-accent-soft text-accent'
                : 'border-rule-strong/70 bg-sheet text-ink-secondary'
            }`}
          >
            <SlidersHorizontal className="w-5 h-5" aria-hidden="true" />
            {activeChips.length > 0 && (
              <span
                aria-hidden="true"
                className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-full bg-accent text-accent-ink text-xs font-semibold inline-flex items-center justify-center"
              >
                {activeChips.length}
              </span>
            )}
          </button>
        </div>

        <Segmented
          label="Filter by type"
          options={TYPE_TABS}
          value={filters.type}
          onChange={(type) => applyFilters({ type })}
          className="sm:max-w-md"
        />

        <div
          className={`hidden sm:grid sm:grid-cols-2 gap-3 ${
            people.length > 0 && investments.length > 0
              ? 'lg:grid-cols-3'
              : people.length + investments.length > 0
                ? 'lg:grid-cols-5'
                : 'lg:grid-cols-4'
          }`}
        >
          {filterFields}
        </div>

        {activeChips.length > 0 && (
          <ul aria-label="Active filters" className="flex flex-wrap gap-2">
            {activeChips.map((chip) => (
              <li key={chip.key} className="min-w-0">
                <button
                  type="button"
                  onClick={() => applyFilters(chip.clear)}
                  aria-label={`Remove filter: ${chip.label}`}
                  className="max-w-full min-h-11 pl-3.5 pr-2.5 rounded-full bg-accent-soft text-accent text-sm font-semibold inline-flex items-center gap-1.5"
                >
                  <span className="truncate">{chip.label}</span>
                  <X className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {transactions.length === 0 ? (
        <EmptyState
          title="No transactions yet"
          description="Add your first income, expense, or transfer to start tracking every rupee."
          action={
            <button type="button" onClick={onOpenNewTransaction} className={btnPrimary}>
              Add first entry
            </button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No matching entries"
          description="Try a broader search or clear the active filters."
          action={
            <button type="button" onClick={clearFilters} className={btnSecondary}>
              Clear filters
            </button>
          }
        />
      ) : (
        <EntryList
          entries={filtered}
          filters={listFilters}
          visibleCount={visibleCount}
          onShowMore={showMore}
          accountMap={accountMap}
          categoryMap={categoryMap}
          personMap={personMap}
          personBalances={personBalances}
          investmentMap={investmentMap}
          holdings={holdings}
          currency={currency}
          onEdit={onEditTransaction}
          onRepeat={onRepeatTransaction}
          onDelete={onDeleteTransaction}
        />
      )}

      <Sheet
        open={filterSheetOpen}
        onClose={() => setFilterSheetOpen(false)}
        title="Filters and sorting"
        closeLabel="Close filters"
        footer={
          <>
            <button type="button" onClick={clearFilters} className={btnSecondary}>
              Reset
            </button>
            <button type="button" onClick={() => setFilterSheetOpen(false)} className={`${btnPrimary} flex-1`}>
              Show {filtered.length} {filtered.length === 1 ? 'entry' : 'entries'}
            </button>
          </>
        }
      >
        {filterFields}
      </Sheet>
    </div>
  );
}

/** The totals and the entries. Apart from the search box, so a letter typed there doesn't draw it again. */
const EntryList = memo(function EntryList({
  entries,
  filters,
  visibleCount,
  onShowMore,
  accountMap,
  categoryMap,
  personMap,
  personBalances,
  investmentMap,
  holdings,
  currency,
  onEdit,
  onRepeat,
  onDelete,
}: {
  entries: Transaction[];
  /** The ones these entries were found with. */
  filters: TransactionFilters;
  visibleCount: number;
  onShowMore: () => void;
  accountMap: Record<string, Account>;
  categoryMap: Record<string, Category>;
  personMap: Record<string, Person>;
  personBalances: Record<string, number>;
  investmentMap: Record<string, Investment>;
  holdings: Record<string, Holding>;
  currency: CurrencyCode;
  onEdit: (tx: Transaction) => void;
  onRepeat: (tx: Transaction) => void;
  onDelete: (tx: Transaction) => void;
}) {
  const visible = entries.slice(0, visibleCount);
  const remaining = entries.length - visible.length;
  const groupedByDate = filters.sort === 'date-desc' || filters.sort === 'date-asc';

  const isOwedOnly = filters.personId !== 'all';
  const shownPerson: Person | undefined = personMap[filters.personId];
  const isInvestedOnly = filters.investmentId !== 'all';
  const shownHolding: Holding | undefined = holdings[filters.investmentId];

  const sumOf = (type: TransactionType) =>
    entries.reduce((sum, t) => (t.type === type ? sum + t.amountMinor : sum), 0);
  const sums: Array<{ label: string; type: TransactionType; tone: string }> = isOwedOnly
    ? [
        { label: 'You got', type: 'got', tone: 'text-transfer' },
        { label: 'You gave', type: 'gave', tone: 'text-transfer' },
      ]
    : isInvestedOnly
      ? [
          { label: 'Put in', type: 'buy', tone: 'text-transfer' },
          { label: 'Taken out', type: 'sell', tone: 'text-transfer' },
          { label: 'Income', type: 'income', tone: 'text-income' },
        ]
      : [
          { label: 'Income', type: 'income', tone: 'text-income' },
          { label: 'Spent', type: 'expense', tone: 'text-ink' },
        ];

  return (
    <>
      <p role="status" className="px-1 text-[13px] text-ink-muted flex flex-wrap gap-x-4 gap-y-0.5 !mb-1">
        <span>
          {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
        </span>
        {sums.map(({ label, type, tone }) => (
          <span key={type}>
            {label}{' '}
            <span className={`tabular-nums font-semibold ${tone}`}>
              {formatMinor(sumOf(type), currency, { hideCurrency: true })}
            </span>
          </span>
        ))}
        {shownPerson && (
          <span className="font-semibold text-ink">
            {describeOwedBalance(shownPerson.name, personBalances[shownPerson.id] ?? 0, currency)}
          </span>
        )}
        {shownHolding?.held && (
          <span className="font-semibold text-ink">
            You hold {shownHolding.unitsE4 > 0 && `${formatUnits(shownHolding.unitsE4)} worth `}
            {formatMinor(shownHolding.valueMinor, currency)}
          </span>
        )}
      </p>

      {groupedByDate ? (
        <DayGroupList
          groups={groupTransactionsByDay(visible)}
          currency={currency}
          accountMap={accountMap}
          categoryMap={categoryMap}
          personMap={personMap}
          investmentMap={investmentMap}
          headingLevel="h2"
          stickyHeadings
          onEdit={onEdit}
          onRepeat={onRepeat}
          onDelete={onDelete}
        />
      ) : (
        <div className={`${card} overflow-hidden divide-y divide-rule`}>
          {visible.map((tx) => (
            <TransactionRow
              key={tx.id}
              transaction={tx}
              currency={currency}
              accountMap={accountMap}
              categoryMap={categoryMap}
              personMap={personMap}
              investmentMap={investmentMap}
              showDate
              onEdit={onEdit}
              onRepeat={onRepeat}
              onDelete={onDelete}
            />
          ))}
        </div>
      )}

      {remaining > 0 ? (
        <button type="button" onClick={onShowMore} className={`${btnSecondary} w-full`}>
          Show {Math.min(PAGE_SIZE, remaining)} more of {remaining}
        </button>
      ) : (
        <p className="hidden pointer-coarse:block text-center text-[13px] text-ink-muted">
          Tap an entry to edit it, or swipe left to delete.
        </p>
      )}
    </>
  );
});
