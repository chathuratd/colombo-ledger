import type {
  Account,
  AccountDraft,
  Category,
  CurrencyCode,
  Investment,
  Person,
  Transaction,
  TransactionDraft,
  TransactionFilters,
  TransactionType,
} from '../types.ts';
import { isOwedType, isTradeType, tracksUnits } from '../types.ts';
import { isCalendarDate } from './dates.ts';
import { minorToInputString, parseMoneyToMinor } from './money.ts';
import { formatUnits, parseScaled } from './units.ts';

export interface MonthlySummary {
  monthKey: string;
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
  transactionCount: number;
}

export interface NetWorthSummary {
  /**
   * Money less what is owed on cards now. Loans, and installments that aren't on a statement yet, are
   * kept apart, because they are paid over months or years.
   */
  totalMinor: number;
  assetsMinor: number;
  liabilitiesMinor: number;
  /** The cards' part of the total: below zero by what is owed on them now. */
  cardsMinor: number;
  /** Below zero by what is still owed. */
  loansMinor: number;
  /** Below zero by the installments still to come. */
  installmentsMinor: number;
  /** The total with loans and those installments taken off as well. */
  allOwedMinor: number;
}

export interface LedgerDayGroup {
  date: string;
  items: Transaction[];
  netMinor: number;
}

/** How an entry changes the balance of the account it is recorded on: +1 in, −1 out. */
export function accountDirection(type: TransactionType): 1 | -1 {
  return type === 'income' || type === 'got' || type === 'sell' ? 1 : -1;
}

/**
 * Every account's balance in integer minor units, at the end of `throughIso`. Entries dated later
 * haven't happened yet, so they don't count.
 * Transfers subtract from source and add to destination, leaving the total unchanged.
 */
export function computeAccountBalances(
  accounts: Account[],
  transactions: Transaction[],
  throughIso: string,
): Record<string, number> {
  const balances: Record<string, number> = {};
  for (const account of accounts) {
    balances[account.id] = account.openingBalanceMinor;
  }

  for (const tx of transactions) {
    if (tx.date > throughIso) continue;
    if (tx.accountId in balances) {
      balances[tx.accountId] += accountDirection(tx.type) * tx.amountMinor;
    }
    if (tx.type === 'transfer' && tx.toAccountId && tx.toAccountId in balances) {
      balances[tx.toAccountId] += tx.amountMinor;
    }
  }

  return balances;
}

/** `laterMinor` is the part of what cards owe that is still to come, in installments. */
export function computeNetWorth(
  accounts: Account[],
  balances: Record<string, number>,
  laterMinor = 0,
): NetWorthSummary {
  let assetsMinor = 0;
  let liabilitiesMinor = 0;
  let cardsMinor = 0;
  let loansMinor = 0;

  for (const account of accounts) {
    const balance = balances[account.id] ?? 0;
    if (account.type === 'card') cardsMinor += balance;
    if (account.type === 'loan') {
      loansMinor += balance;
    } else if (balance >= 0) {
      assetsMinor += balance;
    } else {
      liabilitiesMinor += balance;
    }
  }

  const totalMinor = assetsMinor + liabilitiesMinor + laterMinor;
  return {
    totalMinor,
    assetsMinor,
    liabilitiesMinor: liabilitiesMinor + laterMinor,
    cardsMinor: cardsMinor + laterMinor,
    loansMinor,
    installmentsMinor: -laterMinor || 0,
    allOwedMinor: totalMinor - laterMinor + loansMinor,
  };
}

export function computeMonthlySummary(
  transactions: Transaction[],
  monthKey: string,
): MonthlySummary {
  let incomeMinor = 0;
  let expenseMinor = 0;
  let transactionCount = 0;

  for (const tx of transactions) {
    if (!tx.date.startsWith(monthKey)) continue;
    transactionCount += 1;
    if (tx.type === 'income') {
      incomeMinor += tx.amountMinor;
    } else if (tx.type === 'expense') {
      expenseMinor += tx.amountMinor;
    }
  }

  return {
    monthKey,
    incomeMinor,
    expenseMinor,
    netMinor: incomeMinor - expenseMinor,
    transactionCount,
  };
}

/**
 * "850" finds 850.00 and 850.50, and "3,500.5" finds 3500.50. Whole amounts only, so "50" doesn't
 * bring up every entry with a 50 somewhere in it.
 */
function amountMatcher(query: string, currency: CurrencyCode): ((minor: number) => boolean) | null {
  const typed = query.replace(/[,\s]/g, '');
  if (!/^\d+(\.\d*)?$/.test(typed)) return null;
  const [whole, fraction = ''] = typed.split('.');
  const wanted = whole.replace(/^0+(?=\d)/, '');
  return (minor) => {
    const [amountWhole, amountFraction = '00'] = minorToInputString(minor, currency).split('.');
    return amountWhole === wanted && amountFraction.startsWith(fraction);
  };
}

export function filterAndSortTransactions(
  transactions: Transaction[],
  filters: TransactionFilters,
  accountMap: Record<string, Account>,
  categoryMap: Record<string, Category>,
  personMap: Record<string, Person>,
  currency: CurrencyCode,
  investmentMap: Record<string, Investment> = {},
): Transaction[] {
  const normalizedQuery = filters.query.trim().toLowerCase();
  const matchesAmount = amountMatcher(normalizedQuery, currency);
  /** 'any' wants the link to be there, 'all' doesn't mind, and anything else is one id. */
  const linkMatches = (filter: string, id: string | undefined) =>
    filter === 'all' || (filter === 'any' ? Boolean(id) : id === filter);

  const filtered = transactions.filter((tx) => {
    if (filters.type !== 'all' && tx.type !== filters.type) {
      return false;
    }
    if (!linkMatches(filters.personId, tx.personId)) return false;
    if (!linkMatches(filters.investmentId, tx.investmentId)) return false;
    if (filters.month !== 'all' && !tx.date.startsWith(filters.month)) {
      return false;
    }
    if (filters.accountId !== 'all') {
      const matchesSource = tx.accountId === filters.accountId;
      const matchesDest = tx.toAccountId === filters.accountId;
      if (!matchesSource && !matchesDest) return false;
    }
    if (filters.categoryId !== 'all') {
      if (tx.categoryId !== filters.categoryId) {
        return false;
      }
    }
    if (normalizedQuery) {
      const accountName = accountMap[tx.accountId]?.name ?? '';
      const toAccountName = tx.toAccountId ? accountMap[tx.toAccountId]?.name ?? '' : '';
      const categoryName = tx.categoryId ? categoryMap[tx.categoryId]?.name ?? '' : '';
      const personName = tx.personId ? personMap[tx.personId]?.name ?? '' : '';
      const investmentName = tx.investmentId ? investmentMap[tx.investmentId]?.name ?? '' : '';
      const typeName =
        tx.type === 'transfer' ? 'transfer' : isTradeType(tx.type) ? 'investment' : '';
      const haystack =
        `${tx.note} ${categoryName} ${personName} ${investmentName} ${accountName} ${toAccountName} ${typeName}`.toLowerCase();
      if (!haystack.includes(normalizedQuery) && !matchesAmount?.(tx.amountMinor)) {
        return false;
      }
    }
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    switch (filters.sort) {
      case 'date-asc': {
        const cmp = a.date.localeCompare(b.date);
        return cmp !== 0 ? cmp : a.createdAt.localeCompare(b.createdAt);
      }
      case 'amount-desc': {
        const cmp = b.amountMinor - a.amountMinor;
        return cmp !== 0 ? cmp : b.date.localeCompare(a.date);
      }
      case 'amount-asc': {
        const cmp = a.amountMinor - b.amountMinor;
        return cmp !== 0 ? cmp : b.date.localeCompare(a.date);
      }
      case 'date-desc':
      default: {
        const cmp = b.date.localeCompare(a.date);
        return cmp !== 0 ? cmp : b.createdAt.localeCompare(a.createdAt);
      }
    }
  });

  return sorted;
}

export function groupTransactionsByDay(transactions: Transaction[]): LedgerDayGroup[] {
  const byDate = new Map<string, LedgerDayGroup>();
  for (const tx of transactions) {
    let group = byDate.get(tx.date);
    if (!group) {
      group = { date: tx.date, items: [], netMinor: 0 };
      byDate.set(tx.date, group);
    }
    group.items.push(tx);
    if (tx.type === 'income') {
      group.netMinor += tx.amountMinor;
    } else if (tx.type === 'expense') {
      group.netMinor -= tx.amountMinor;
    }
  }
  return Array.from(byDate.values());
}

export function countTransactionsForAccount(
  transactions: Transaction[],
  accountId: string,
): number {
  let count = 0;
  for (const tx of transactions) {
    if (tx.accountId === accountId || tx.toAccountId === accountId) {
      count += 1;
    }
  }
  return count;
}

export interface TransactionValidationResult {
  errors: Partial<
    Record<
      'amount' | 'account' | 'toAccount' | 'category' | 'person' | 'investment' | 'units' | 'date',
      string
    >
  >;
  amountMinor?: number;
  unitsE4?: number;
}

export function validateTransactionDraft(
  draft: TransactionDraft,
  currency: CurrencyCode,
  validAccountIds: Set<string>,
  validCategoryIds: Set<string>,
  validPersonIds: Set<string>,
  /** The chosen investment, and the units there are to sell without this entry. */
  trade: { investment?: Investment; availableUnitsE4: number } = { availableUnitsE4: 0 },
): TransactionValidationResult {
  const errors: TransactionValidationResult['errors'] = {};
  const parsed = parseMoneyToMinor(draft.amountInput, currency, {
    allowNegative: false,
    allowZero: false,
  });

  let amountMinor: number | undefined;
  let unitsE4: number | undefined;
  if (!parsed.ok) {
    errors.amount = parsed.error;
  } else {
    amountMinor = parsed.minor;
  }

  if (!draft.accountId || !validAccountIds.has(draft.accountId)) {
    errors.account = 'Choose an account.';
  }

  if (draft.type === 'transfer') {
    if (!draft.toAccountId || !validAccountIds.has(draft.toAccountId)) {
      errors.toAccount = 'Choose a destination account.';
    } else if (draft.toAccountId === draft.accountId) {
      errors.toAccount = 'Source and destination accounts must differ.';
    }
  } else if (isOwedType(draft.type)) {
    if (!draft.personId || !validPersonIds.has(draft.personId)) {
      errors.person = 'Choose who this was with.';
    }
  } else if (isTradeType(draft.type)) {
    if (!trade.investment) {
      errors.investment = 'Choose an investment.';
    } else if (tracksUnits(trade.investment.kind)) {
      const units = parseScaled(draft.unitsInput, 'the number of units');
      if (!units.ok) {
        errors.units = units.error;
      } else if (draft.type === 'sell' && units.scaled > trade.availableUnitsE4) {
        errors.units =
          trade.availableUnitsE4 > 0
            ? `You only have ${formatUnits(trade.availableUnitsE4)} to sell.`
            : 'You have no units to sell. Add what you already held as its opening balance first.';
      } else {
        unitsE4 = units.scaled;
      }
    }
  } else {
    if (!draft.categoryId || !validCategoryIds.has(draft.categoryId)) {
      errors.category = 'Choose a category.';
    }
  }

  if (!isCalendarDate(draft.date)) {
    errors.date = 'Choose a valid date.';
  }

  return { errors, amountMinor, unitsE4 };
}

export interface AccountValidationResult {
  errors: Partial<Record<'name' | 'openingBalance', string>>;
  openingBalanceMinor?: number;
}

export function validateAccountDraft(
  draft: AccountDraft,
  currency: CurrencyCode,
): AccountValidationResult {
  const errors: AccountValidationResult['errors'] = {};
  if (!draft.name.trim()) {
    errors.name = draft.type === 'card' || draft.type === 'loan' ? 'Enter a name.' : 'Enter an account name.';
  }

  const input = draft.openingBalanceInput.trim() === '' ? '0' : draft.openingBalanceInput;
  // What is owed on a loan is typed in without a minus.
  const parsed = parseMoneyToMinor(input, currency, {
    allowNegative: draft.type !== 'loan',
    allowZero: true,
  });

  let openingBalanceMinor: number | undefined;
  if (!parsed.ok) {
    errors.openingBalance = parsed.error;
  } else {
    openingBalanceMinor = parsed.minor;
  }

  return { errors, openingBalanceMinor };
}
