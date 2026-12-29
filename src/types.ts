export type CurrencyCode = 'LKR' | 'USD' | 'EUR' | 'GBP' | 'INR' | 'SGD' | 'AUD' | 'JPY';

export type AccountType = 'cash' | 'bank' | 'card' | 'wallet';

/**
 * Parent entity grouping related products:
 * - 'bank': bank accounts, cards, and fixed deposits
 * - 'investment': unit trust providers, brokers, and wealth managers (e.g. CAL, NDB Wealth)
 */
export type InstitutionKind = 'bank' | 'investment';

export interface Institution {
  id: string;
  name: string;
  kind: InstitutionKind;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export type FdTermUnit = 'days' | 'months' | 'years';
export type FdInterestMethod = 'simple' | 'compound';
export type FdInterestPayout = 'at_maturity' | 'monthly' | 'quarterly' | 'annually';
export type FdRenewalMode = 'manual' | 'auto_principal' | 'auto_principal_interest';

/** Palette names; the shades for light and dark mode are in index.css. */
export type AccountColor =
  | 'blue'
  | 'ochre'
  | 'violet'
  | 'clay'
  | 'teal'
  | 'rose'
  | 'olive'
  | 'plum';

/** What a bill can be. */
export type BillType = 'expense' | 'income' | 'transfer';

/** Money that goes to or comes from a person and is owed back, so not spending or income. */
export type OwedType = 'gave' | 'got';

/** Money that goes into or comes out of an investment, so not spending or income either. */
export type TradeType = 'buy' | 'sell';

export type TransactionType = BillType | OwedType | TradeType;

export type InvestmentKind = 'unit_trust' | 'stock' | 'fixed_deposit' | 'other';

export type CategoryKind = 'expense' | 'income';

export type ThemeMode = 'light' | 'dark';

export type AppRoute =
  | 'overview'
  | 'transactions'
  | 'accounts'
  | 'investments'
  | 'plan'
  | 'reports'
  | 'settings';

export type SortOption = 'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc';

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  color: AccountColor;
  /** Stored as integer minor units (e.g. LKR 1,250.50 = 125050). */
  openingBalanceMinor: number;
  note?: string;
  /** Kept for its history, but no longer offered for new entries. */
  archived: boolean;
  /** Optional parent bank institution. Used by 'bank' and 'card' accounts. */
  institutionId?: string;
  createdAt: string;
  updatedAt: string;
}

/** Someone who owes you money, or whom you owe. */
export interface Person {
  id: string;
  name: string;
  /** Owed before the first entry. Above zero: they owe you. Below zero: you owe them. */
  openingBalanceMinor: number;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

/** Something money is invested in. Units and prices are whole ten-thousandths; see lib/units.ts. */
export interface Investment {
  id: string;
  name: string;
  kind: InvestmentKind;
  /** Opening balance: the units already held before the first entry. 0 for kinds without units. */
  openingUnitsE4: number;
  /** Opening balance: what those cost, in minor units. */
  openingCostMinor: number;
  /** Latest price entered for one unit. Only for kinds with units. */
  unitPriceE4?: number;
  /** Only for kinds without units: how far the latest value is above or below the money put in. */
  gainMinor: number;
  /** ISO calendar date the price or value is from. */
  valuedOn?: string;
  note?: string;
  /** Optional parent institution: 'bank' for fixed deposits, 'investment' for others. */
  institutionId?: string;
  /** Fixed deposit only: annual interest rate in basis points (12.50% = 1250). */
  interestRateBps?: number;
  /** Fixed deposit only: numeric length of the deposit term. */
  termValue?: number;
  /** Fixed deposit only: unit for termValue. */
  termUnit?: FdTermUnit;
  /** Fixed deposit only: ISO calendar date YYYY-MM-DD when the current term began. */
  startDate?: string;
  /** Fixed deposit only: ISO calendar date YYYY-MM-DD when the current term matures. */
  maturityDate?: string;
  /** Fixed deposit only: simple or compound interest estimate. */
  interestMethod?: FdInterestMethod;
  /** Fixed deposit only: when interest is paid out or compounded. */
  interestPayout?: FdInterestPayout;
  /** Fixed deposit only: days before maturityDate to show a reminder banner. */
  reminderDaysBefore?: number;
  /** Fixed deposit only: what happens when maturityDate is reached. */
  renewalMode?: FdRenewalMode;
  /** Fixed deposit only: optional linked account for interest/maturity payouts. */
  maturityAccountId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  name: string;
  kind: CategoryKind;
  isDefault: boolean;
  createdAt: string;
}

export interface Transaction {
  id: string;
  type: TransactionType;
  /** Always a positive integer in minor units. */
  amountMinor: number;
  accountId: string;
  /** Required when type === 'transfer'. */
  toAccountId?: string;
  /** Only for 'expense' and 'income'. */
  categoryId?: string;
  /** Required when type is 'gave' or 'got'. */
  personId?: string;
  /** Required when type is 'buy' or 'sell'. On 'income' it says what paid a dividend or interest. */
  investmentId?: string;
  /** Units bought or sold, in ten-thousandths. Only for investments with units. */
  unitsE4?: number;
  /** ISO calendar date YYYY-MM-DD in local time. */
  date: string;
  note: string;
  source?: 'manual' | 'voice' | 'import';
  createdAt: string;
  updatedAt: string;
}

export interface AppSettings {
  id: 'app';
  currency: CurrencyCode;
  theme: ThemeMode;
  seeded: boolean;
}

export interface TransactionDraft {
  id?: string;
  type: TransactionType;
  amountInput: string;
  accountId: string;
  toAccountId: string;
  categoryId: string;
  personId: string;
  investmentId: string;
  unitsInput: string;
  priceInput: string;
  date: string;
  note: string;
}

export interface AccountDraft {
  id?: string;
  name: string;
  type: AccountType;
  color: AccountColor;
  openingBalanceInput: string;
  institutionId: string;
  note: string;
}

export interface TransactionFilters {
  query: string;
  type: 'all' | BillType;
  accountId: string;
  categoryId: string;
  /** 'any' means every entry about money owed. */
  personId: string;
  /** 'any' means every entry about an investment. */
  investmentId: string;
  month: string; // 'all' or 'YYYY-MM'
  sort: SortOption;
}

export type RecurringFrequency = 'weekly' | 'monthly' | 'yearly';

export interface Budget {
  id: string;
  categoryId: string;
  /** YYYY-MM. The limit holds from this month until the next one set for the category. */
  month: string;
  /** Monthly spending limit in integer minor units. 0 means no budget from this month on. */
  limitMinor: number;
  createdAt: string;
  updatedAt: string;
}

export interface RecurringRule {
  id: string;
  title: string;
  type: BillType;
  /** Always a positive integer in minor units. */
  amountMinor: number;
  accountId: string;
  toAccountId?: string;
  categoryId?: string;
  frequency: RecurringFrequency;
  /** ISO calendar date YYYY-MM-DD when next occurrence is due. */
  nextDueDate: string;
  /** Day of the month it belongs on, so a bill for the 31st returns to it after February. */
  dueDay?: number;
  /** Days before nextDueDate to show a reminder banner. */
  reminderDaysBefore: number;
  active: boolean;
  lastPostedDate?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SavingsGoal {
  id: string;
  name: string;
  /** Target amount in positive integer minor units. */
  targetMinor: number;
  /** Currently saved amount in non-negative integer minor units. */
  savedMinor: number;
  /** Optional ISO calendar date YYYY-MM-DD. */
  targetDate?: string;
  /** Optional linked account reference. */
  accountId?: string;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UndoEntry {
  id: string;
  label: string;
  kind:
    | 'delete-transaction'
    | 'update-transaction'
    | 'create-transaction'
    | 'delete-account'
    | 'archive-account'
    | 'delete-person'
    | 'delete-investment'
    | 'update-investments'
    | 'delete-institution'
    | 'auto-renew-fd'
    | 'change-budgets'
    | 'delete-recurring'
    | 'delete-goal'
    | 'post-recurring';
  previousTransaction?: Transaction;
  createdTransactionId?: string;
  previousAccount?: Account;
  previousPerson?: Person;
  previousInvestments?: Investment[];
  previousInstitution?: Institution;
  createdTransactionIds?: string[];
  /** For 'change-budgets': what to put back, and what to take away. */
  previousBudgets?: Budget[];
  createdBudgetIds?: string[];
  previousRecurring?: RecurringRule;
  previousGoal?: SavingsGoal;
}

export interface CurrencyMeta {
  code: CurrencyCode;
  label: string;
  symbol: string;
  decimals: number;
  quickStepsMinor: number[];
}

/** For new ledgers. People can change it in Settings. */
export const DEFAULT_CURRENCY: CurrencyCode = 'LKR';

export const CURRENCIES: Record<CurrencyCode, CurrencyMeta> = {
  LKR: {
    code: 'LKR',
    label: 'Sri Lankan Rupee',
    symbol: 'Rs',
    decimals: 2,
    quickStepsMinor: [10000, 50000, 100000],
  },
  USD: {
    code: 'USD',
    label: 'US Dollar',
    symbol: '$',
    decimals: 2,
    quickStepsMinor: [500, 2000, 5000],
  },
  EUR: {
    code: 'EUR',
    label: 'Euro',
    symbol: '€',
    decimals: 2,
    quickStepsMinor: [500, 2000, 5000],
  },
  GBP: {
    code: 'GBP',
    label: 'British Pound',
    symbol: '£',
    decimals: 2,
    quickStepsMinor: [500, 2000, 5000],
  },
  INR: {
    code: 'INR',
    label: 'Indian Rupee',
    symbol: '₹',
    decimals: 2,
    quickStepsMinor: [10000, 50000, 100000],
  },
  SGD: {
    code: 'SGD',
    label: 'Singapore Dollar',
    symbol: 'S$',
    decimals: 2,
    quickStepsMinor: [500, 2000, 5000],
  },
  AUD: {
    code: 'AUD',
    label: 'Australian Dollar',
    symbol: 'A$',
    decimals: 2,
    quickStepsMinor: [500, 2000, 5000],
  },
  JPY: {
    code: 'JPY',
    label: 'Japanese Yen',
    symbol: '¥',
    decimals: 0,
    quickStepsMinor: [100, 500, 1000],
  },
};

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  cash: 'Cash',
  bank: 'Bank',
  card: 'Card',
  wallet: 'Wallet',
};

export const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
  expense: 'Expense',
  income: 'Income',
  transfer: 'Transfer',
  gave: 'You gave',
  got: 'You got',
  buy: 'Invested',
  sell: 'Sold or withdrawn',
};

export const INVESTMENT_KIND_LABELS: Record<InvestmentKind, string> = {
  unit_trust: 'Unit trust',
  stock: 'Shares',
  fixed_deposit: 'Fixed deposit',
  other: 'Other',
};

export const INSTITUTION_KIND_LABELS: Record<InstitutionKind, string> = {
  bank: 'Bank',
  investment: 'Investment institution',
};

export const FD_TERM_UNIT_LABELS: Record<FdTermUnit, string> = {
  days: 'Days',
  months: 'Months',
  years: 'Years',
};

export const FD_INTEREST_METHOD_LABELS: Record<FdInterestMethod, string> = {
  simple: 'Simple interest',
  compound: 'Compound interest',
};

export const FD_INTEREST_PAYOUT_LABELS: Record<FdInterestPayout, string> = {
  at_maturity: 'At maturity',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  annually: 'Annually',
};

export const FD_RENEWAL_MODE_LABELS: Record<FdRenewalMode, string> = {
  manual: 'Remind me (manual)',
  auto_principal: 'Auto-renew principal',
  auto_principal_interest: 'Auto-renew principal + interest',
};

/** Bank and card accounts link to a bank institution. */
export function accountSupportsInstitution(type: AccountType): boolean {
  return type === 'bank' || type === 'card';
}

/** Fixed deposits live at banks; other investments live at investment institutions. */
export function institutionKindForInvestment(kind: InvestmentKind): InstitutionKind {
  return kind === 'fixed_deposit' ? 'bank' : 'investment';
}

export function isOwedType(type: string): type is OwedType {
  return type === 'gave' || type === 'got';
}

export function isTradeType(type: string): type is TradeType {
  return type === 'buy' || type === 'sell';
}

/** Unit trusts and shares are counted in units with a price. The others only have a value. */
export function tracksUnits(kind: InvestmentKind): boolean {
  return kind === 'unit_trust' || kind === 'stock';
}
