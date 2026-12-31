export type CurrencyCode = 'LKR' | 'USD' | 'EUR' | 'GBP' | 'INR' | 'SGD' | 'AUD' | 'JPY';

export type AccountType = 'cash' | 'bank' | 'card' | 'wallet' | 'loan';

/** A bank, broker or fund company. It can hold accounts, cards, deposits and any investment. */
export interface Institution {
  id: string;
  name: string;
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

/** Automatic follows the device. */
export type ThemeMode = 'auto' | 'light' | 'dark';

export type AppRoute =
  | 'overview'
  | 'transactions'
  | 'accounts'
  | 'investments'
  | 'institutions'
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
  /** The bank it is with. Cash has none. */
  institutionId?: string;

  /** Cards: the most that can be owed. */
  creditLimitMinor?: number;
  /** Cards: the day of the month the statement is made. Set together with `dueDay`, or not at all. */
  statementDay?: number;
  /** Cards: the day of the month to pay by. Loans: the day payments fall on. */
  dueDay?: number;
  /** Cards: what the bank's statement of `statementDate` said, when the app worked out something else. */
  statementDate?: string;
  statementMinor?: number;

  /** Loans: the usual payment, interest included. */
  paymentMinor?: number;
  /** Loans: yearly interest in hundredths of a percent. Unset when the balance already includes it. */
  interestRateBps?: number;
  /** Loans: the next payment to confirm. Unset after the last one. */
  nextDueDate?: string;
  finalDueDate?: string;

  /** Cards and loans: how long before the due date to start reminding. */
  reminderDaysBefore?: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * A card purchase paid month by month. The card owes all of it from the start; the plan says how much
 * of that has reached a statement.
 */
export interface InstallmentPlan {
  id: string;
  accountId: string;
  /** The purchase. Unset for a plan that was already running when it was added. */
  transactionId?: string;
  name: string;
  amountMinor: number;
  /** What the payments add up to. Anything above `amountMinor` is interest. */
  totalMinor: number;
  months: number;
  /** The first payment. The others are a month apart. */
  firstDate: string;
  /** Paid off early: from this day on, everything that was left is due. */
  endedOn?: string;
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
  /** The bank or company it is with. */
  institutionId?: string;
  /** Fixed deposit only: annual interest rate in basis points (12.50% = 1250). */
  interestRateBps?: number;
  /** Fixed deposit only: tax taken off the interest before it is paid, in basis points. */
  interestTaxBps?: number;
  /** Fixed deposit only: interest up to this day has been recorded, or marked as recorded. */
  interestPaidTo?: string;
  /** Fixed deposit only: numeric length of the deposit term. */
  termValue?: number;
  /** Fixed deposit only: unit for termValue. */
  termUnit?: FdTermUnit;
  /** Fixed deposit only: ISO calendar date YYYY-MM-DD when the current term began. */
  startDate?: string;
  /** Fixed deposit only: ISO calendar date YYYY-MM-DD when the current term matures. */
  maturityDate?: string;
  /** Fixed deposit only: whether interest is paid out, or added to the deposit where it earns more. */
  interestMethod?: FdInterestMethod;
  /** Fixed deposit only: how often interest is paid out or added. */
  interestPayout?: FdInterestPayout;
  /** Fixed deposit only: how many days before maturityDate to bring it up. */
  reminderDaysBefore?: number;
  /** Fixed deposit only: what the bank does on maturityDate. The person still confirms it. */
  renewalMode?: FdRenewalMode;
  /** Fixed deposit only: the account interest and the deposit are paid into. */
  maturityAccountId?: string;
  createdAt: string;
  updatedAt: string;
}

/** What an investment's price or value was on one day. */
export interface InvestmentValue {
  id: string;
  investmentId: string;
  /** ISO calendar date YYYY-MM-DD. */
  date: string;
  /** Only for kinds with units. */
  unitPriceE4?: number;
  /** Only for kinds without units: how far the value was above or below the money put in. */
  gainMinor: number;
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

/** The card and loan fields of the account form, as typed. */
export interface CreditDraft {
  limit: string;
  statementDay: string;
  dueDay: string;
  payment: string;
  rate: string;
  nextDueDate: string;
  paymentsLeft: string;
  reminderDays: string;
}

export interface AccountDraft {
  id?: string;
  name: string;
  type: AccountType;
  color: AccountColor;
  openingBalanceInput: string;
  institutionId: string;
  note: string;
  /** Only used for cards and loans. */
  credit: CreditDraft;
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
  /** The account it is kept in, if any. */
  accountId?: string;
  /** The investment it is kept in. Such a goal always follows it. */
  investmentId?: string;
  /** Counts everything in its account or investment. `savedMinor` is then what was there last. */
  followsBalance?: boolean;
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
    | 'deposit-step'
    | 'loan-payment'
    | 'installment-plan'
    | 'change-budgets'
    | 'delete-recurring'
    | 'delete-goal'
    | 'post-recurring';
  previousTransaction?: Transaction;
  createdTransactionId?: string;
  previousAccount?: Account;
  /** For 'loan-payment' and 'installment-plan': the account as it was saved. */
  savedAccount?: Account;
  /** For 'installment-plan': the plan before and after. Either can be missing. */
  previousPlan?: InstallmentPlan;
  savedPlan?: InstallmentPlan;
  /** For 'installment-plan': entries that went with the old plan, to put back. */
  previousTransactions?: Transaction[];
  previousPerson?: Person;
  previousInvestments?: Investment[];
  previousInvestmentValues?: InvestmentValue[];
  previousInstitution?: Institution;
  /** For 'deposit-step': the deposit as it was saved, and the entries that went with it. */
  savedInvestment?: Investment;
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
  loan: 'Loan or lease',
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

export const FD_TERM_UNIT_LABELS: Record<FdTermUnit, string> = {
  days: 'Days',
  months: 'Months',
  years: 'Years',
};

export const FD_INTEREST_METHODS: FdInterestMethod[] = ['simple', 'compound'];
export const FD_INTEREST_PAYOUTS: FdInterestPayout[] = ['at_maturity', 'monthly', 'quarterly', 'annually'];

export const FD_RENEWAL_MODE_LABELS: Record<FdRenewalMode, string> = {
  manual: 'I’ll decide then',
  auto_principal: 'It renews, and pays me the interest',
  auto_principal_interest: 'It renews with its interest',
};

/** Everything but cash can be with a bank or company. */
export function accountSupportsInstitution(type: AccountType): boolean {
  return type !== 'cash';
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
