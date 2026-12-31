import type {
  Account,
  AppSettings,
  Budget,
  Category,
  CurrencyCode,
  Institution,
  Investment,
  InstallmentPlan,
  InvestmentValue,
  Person,
  RecurringRule,
  SavingsGoal,
  Transaction,
} from '../types';
import { CURRENCIES, DEFAULT_CURRENCY } from '../types';
import {
  accountRow,
  budgetRow,
  categoryRow,
  goalRow,
  institutionRow,
  investmentRow,
  installmentPlanRow,
  investmentValueRow,
  personRow,
  prepareForUpload,
  recurringRow,
  toLedgerPayload,
  transactionRow,
  type LedgerData,
} from './ledgerRows';
import { createSeedData } from './seed';
import { CONNECTION_ERROR, isConnectionError, requireSupabase } from './supabase';
import { refuseWithoutCode } from './twoStep';

export interface LedgerSnapshot extends LedgerData {
  settings: AppSettings;
}

type Table =
  | 'institutions'
  | 'accounts'
  | 'categories'
  | 'transactions'
  | 'budgets'
  | 'recurring_rules'
  | 'goals'
  | 'people'
  | 'investments'
  | 'investment_values'
  | 'installment_plans';

/* ---------- Errors ---------- */

/** The SQL files haven't all been run. Only the project's owner can fix it, so say exactly how. */
export const SCHEMA_ERROR =
  'Your database needs an update first. In Supabase, open the SQL Editor and run the files in supabase/migrations that you haven’t run yet, oldest first. Nothing in your ledger is lost.';

function describeError(error: { message: string; code?: string }): string {
  if (isConnectionError(error.message)) return CONNECTION_ERROR;
  switch (error.code) {
    case '42P01':
    case '42703':
    case '42883':
    case 'PGRST202':
    case 'PGRST204':
    case 'PGRST205':
      return SCHEMA_ERROR;
    case 'PGRST301':
    case 'PGRST303':
    case '42501':
      return 'You no longer have access. Sign out in Settings, then sign in again.';
    case '23503':
      return 'This is still in use, or something it needs was deleted on another device. Reopen the app to see the latest.';
    case '23505':
      return 'This already exists. Reopen the app to see the latest.';
    case '23514':
    case '22003':
    case '22007':
    case '22008':
      return 'One of the values isn’t allowed. Check the amounts and dates.';
    default:
      return error.message;
  }
}

/* ---------- Writes ---------- */

let pendingWrites = 0;
let finishedWrites = 0;

/** Every change goes through here, so a background refresh knows when its copy is out of date. */
async function write(
  request: PromiseLike<{ error: { message: string; code?: string } | null }>,
): Promise<void> {
  pendingWrites += 1;
  try {
    const { error } = await request;
    if (error) throw new Error(describeError(error));
  } finally {
    pendingWrites -= 1;
    finishedWrites += 1;
  }
}

function upsert(table: Table, rows: Array<{ id: string }>): Promise<void> {
  return write(requireSupabase().from(table).upsert(rows, { onConflict: 'user_id,id' }));
}

function remove(table: Table, ...ids: string[]): Promise<void> {
  // Row-level security limits this to the signed-in user's own rows.
  return write(requireSupabase().from(table).delete().in('id', ids));
}

export async function putInstitutionsBulk(items: Institution[]): Promise<void> {
  if (items.length > 0) await upsert('institutions', items.map(institutionRow.to));
}
export const putInstitution = (institution: Institution) =>
  upsert('institutions', [institutionRow.to(institution)]);
export const deleteInstitutionRecord = (id: string) => remove('institutions', id);

export const putAccount = (account: Account) => upsert('accounts', [accountRow.to(account)]);
export async function putAccountsBulk(items: Account[]): Promise<void> {
  if (items.length > 0) await upsert('accounts', items.map(accountRow.to));
}
export const deleteAccountRecord = (id: string) => remove('accounts', id);

export const putPerson = (person: Person) => upsert('people', [personRow.to(person)]);
export const deletePersonRecord = (id: string) => remove('people', id);
export async function putPeopleBulk(items: Person[]): Promise<void> {
  if (items.length > 0) await upsert('people', items.map(personRow.to));
}

/** One request, so either all of them are saved or none. */
export async function putInvestmentsBulk(items: Investment[]): Promise<void> {
  if (items.length > 0) await upsert('investments', items.map(investmentRow.to));
}
/** The database removes its prices over time with it. */
export const deleteInvestmentRecord = (id: string) => remove('investments', id);
/** Only to bring back what was deleted: the database writes new ones down by itself. */
export async function putInvestmentValuesBulk(items: InvestmentValue[]): Promise<void> {
  if (items.length > 0) await upsert('investment_values', items.map(investmentValueRow.to));
}

/**
 * Moves a deposit on and adds its entries, together. Undo is the same step backwards, removing them.
 * Fails if another device got there first.
 */
export function saveDepositStep(
  previous: Investment,
  next: Investment,
  { add = [], remove: removeIds = [] }: { add?: Transaction[]; remove?: string[] },
): Promise<void> {
  return write(
    requireSupabase().rpc('save_deposit_step', {
      p_investment: investmentRow.to(next),
      p_maturity_date: investmentRow.to(previous).maturity_date,
      p_interest_paid_to: investmentRow.to(previous).interest_paid_to,
      p_add: add.map(transactionRow.to),
      p_remove: removeIds,
    }),
  );
}

/**
 * Saves a plan together with its entries, or nothing at all. `before` is the plan it replaces, and
 * `after` is missing when the plan is taken away.
 */
export function saveInstallmentPlan({
  accountId,
  before,
  after,
  openingChangeMinor = 0,
  add = [],
  remove: removeIds = [],
}: {
  accountId: string;
  before?: InstallmentPlan;
  after?: InstallmentPlan;
  openingChangeMinor?: number;
  add?: Transaction[];
  remove?: string[];
}): Promise<void> {
  return write(
    requireSupabase().rpc('save_installment_plan', {
      p_account_id: accountId,
      p_before: before?.id ?? null,
      p_plan: after ? installmentPlanRow.to(after) : null,
      p_opening_change: openingChangeMinor,
      p_add: add.map(transactionRow.to),
      p_remove: removeIds,
    }),
  );
}

/** Saves one loan payment and moves the loan on to its next date, together. */
export function saveLoanPayment(
  previous: Account,
  next: Account,
  { add = [], remove: removeIds = [] }: { add?: Transaction[]; remove?: string[] },
): Promise<void> {
  return write(
    requireSupabase().rpc('save_loan_payment', {
      p_account_id: previous.id,
      p_from: previous.nextDueDate ?? null,
      p_to: next.nextDueDate ?? null,
      p_add: add.map(transactionRow.to),
      p_remove: removeIds,
    }),
  );
}

export const putCategory = (category: Category) => upsert('categories', [categoryRow.to(category)]);
/** The database removes the category's budgets with it. */
export const deleteCategoryRecord = (id: string) => remove('categories', id);
export async function putCategoriesBulk(items: Category[]): Promise<void> {
  if (items.length > 0) await upsert('categories', items.map(categoryRow.to));
}

/** Moves entries, bills and budgets over and deletes the emptied category, together. */
export function mergeCategoryRecords(fromId: string, intoId: string): Promise<void> {
  return write(
    requireSupabase().rpc('merge_categories', { p_from_id: fromId, p_into_id: intoId }),
  );
}

export const putTransaction = (tx: Transaction) => upsert('transactions', [transactionRow.to(tx)]);
export const deleteTransactionRecord = (id: string) => remove('transactions', id);
/** One request, so either all entries are saved or none. */
export async function putTransactionsBulk(items: Transaction[]): Promise<void> {
  if (items.length > 0) await upsert('transactions', items.map(transactionRow.to));
}

export async function deleteBudgetsBulk(ids: string[]): Promise<void> {
  if (ids.length > 0) await remove('budgets', ...ids);
}
/** One request, so either all of them are saved or none. */
export async function putBudgetsBulk(items: Budget[]): Promise<void> {
  if (items.length > 0) await upsert('budgets', items.map(budgetRow.to));
}

export const putRecurring = (rule: RecurringRule) => upsert('recurring_rules', [recurringRow.to(rule)]);
export const deleteRecurringRecord = (id: string) => remove('recurring_rules', id);

export const putGoal = (goal: SavingsGoal) => upsert('goals', [goalRow.to(goal)]);
export const deleteGoalRecord = (id: string) => remove('goals', id);

/** Adds the bill's entry and moves the bill on, together. Fails if another device got there first. */
export function recordRecurring(rule: RecurringRule, nextDueDate: string, tx: Transaction): Promise<void> {
  return write(
    requireSupabase().rpc('record_recurring', {
      p_rule_id: rule.id,
      p_due_date: rule.nextDueDate,
      p_next_due_date: nextDueDate,
      p_transaction: transactionRow.to(tx),
    }),
  );
}

export function undoRecordRecurring(previousRule: RecurringRule, transactionId: string): Promise<void> {
  return write(
    requireSupabase().rpc('undo_record_recurring', {
      p_rule_id: previousRule.id,
      p_transaction_id: transactionId,
      p_due_date: previousRule.nextDueDate,
      p_last_posted_date: previousRule.lastPostedDate ?? null,
    }),
  );
}

/* ---------- Settings ---------- */

/** Currency follows the person, on their sign-in profile. The theme stays on each device. */
interface Preferences {
  currency: CurrencyCode;
  /** Tells an emptied ledger apart from a brand-new one, which gets the welcome choices. */
  ledger_ready: boolean;
}

let savedPreferences: Preferences = { currency: DEFAULT_CURRENCY, ledger_ready: false };

function readPreferences(metadata: Record<string, unknown> | undefined): Preferences {
  const currency = metadata?.currency;
  return {
    currency:
      typeof currency === 'string' && Object.hasOwn(CURRENCIES, currency)
        ? (currency as CurrencyCode)
        : DEFAULT_CURRENCY,
    ledger_ready: metadata?.ledger_ready === true,
  };
}

async function savePreferences(next: Preferences): Promise<void> {
  if (
    next.currency === savedPreferences.currency &&
    next.ledger_ready === savedPreferences.ledger_ready
  ) {
    return;
  }
  await write(requireSupabase().auth.updateUser({ data: next }));
  savedPreferences = next;
}

export const putSettings = (settings: AppSettings) =>
  savePreferences({ currency: settings.currency, ledger_ready: true });

/* ---------- Reads ---------- */

const PAGE_SIZE = 1000;

/**
 * Supabase caps how many rows one request returns, so keep asking for what comes after the last id
 * until the count says there is nothing left.
 */
async function readAll<Row extends { id: string }>(table: Table): Promise<Row[]> {
  const rows: Row[] = [];
  for (;;) {
    let query = requireSupabase()
      .from(table)
      .select('*', { count: 'exact' })
      .order('id')
      .limit(PAGE_SIZE);
    if (rows.length > 0) query = query.gt('id', rows[rows.length - 1].id);
    const { data, error, count } = await query;
    if (error) throw new Error(describeError(error));
    const page = data as Row[];
    rows.push(...page);
    if (page.length === 0 || (count !== null && page.length >= count)) return rows;
  }
}

const ACCOUNT_TYPE_ORDER: Record<Account['type'], number> = {
  cash: 0,
  bank: 1,
  wallet: 2,
  card: 3,
  loan: 4,
};

export function sortAccountsStable(accounts: Account[]): Account[] {
  return [...accounts].sort((a, b) => {
    const typeCmp = ACCOUNT_TYPE_ORDER[a.type] - ACCOUNT_TYPE_ORDER[b.type];
    return typeCmp !== 0 ? typeCmp : a.name.localeCompare(b.name);
  });
}

function toSnapshot(data: LedgerData, currency: CurrencyCode): LedgerSnapshot {
  const theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  return {
    ...data,
    accounts: sortAccountsStable(data.accounts),
    settings: { id: 'app', currency, theme, seeded: true },
  };
}

/** Null means a new user who has not chosen how to start yet. */
export async function loadLedger(): Promise<LedgerSnapshot | null> {
  const [
    user,
    institutions,
    accounts,
    categories,
    transactions,
    budgets,
    recurring,
    goals,
    people,
    investments,
    investmentValues,
    installmentPlans,
  ] = await Promise.all([
    requireSupabase().auth.getUser(),
    readAll<Parameters<typeof institutionRow.from>[0]>('institutions'),
    readAll<Parameters<typeof accountRow.from>[0]>('accounts'),
    readAll<Parameters<typeof categoryRow.from>[0]>('categories'),
    readAll<Parameters<typeof transactionRow.from>[0]>('transactions'),
    readAll<Parameters<typeof budgetRow.from>[0]>('budgets'),
    readAll<Parameters<typeof recurringRow.from>[0]>('recurring_rules'),
    readAll<Parameters<typeof goalRow.from>[0]>('goals'),
    readAll<Parameters<typeof personRow.from>[0]>('people'),
    readAll<Parameters<typeof investmentRow.from>[0]>('investments'),
    readAll<Parameters<typeof investmentValueRow.from>[0]>('investment_values'),
    readAll<Parameters<typeof installmentPlanRow.from>[0]>('installment_plans'),
    refuseWithoutCode(),
  ]);
  if (user.error) throw new Error(describeError(user.error));
  savedPreferences = readPreferences(user.data.user.user_metadata);

  if (!savedPreferences.ledger_ready && accounts.length === 0 && categories.length === 0) return null;
  return toSnapshot(
    {
      institutions: institutions.map(institutionRow.from),
      accounts: accounts.map(accountRow.from),
      categories: categories.map(categoryRow.from),
      transactions: transactions.map(transactionRow.from),
      budgets: budgets.map(budgetRow.from),
      recurring: recurring.map(recurringRow.from),
      goals: goals.map(goalRow.from),
      people: people.map(personRow.from),
      investments: investments.map(investmentRow.from),
      investmentValues: investmentValues.map(investmentValueRow.from),
      installmentPlans: installmentPlans.map(installmentPlanRow.from),
    },
    savedPreferences.currency,
  );
}

/** Picks up changes from other devices. Null when a save overlapped, because the copy may miss it. */
export async function refreshLedger(): Promise<LedgerSnapshot | null> {
  const before = finishedWrites;
  if (pendingWrites > 0) return null;
  const snapshot = await loadLedger();
  return pendingWrites === 0 && finishedWrites === before ? snapshot : null;
}

/* ---------- Whole ledger ---------- */

/** Swaps the whole ledger in one database transaction: it either all changes or nothing does. */
async function replaceLedger(input: LedgerData, currency: CurrencyCode): Promise<LedgerSnapshot> {
  const { data } = prepareForUpload(input);
  const previous = savedPreferences;
  await savePreferences({ currency, ledger_ready: true });
  try {
    await write(requireSupabase().rpc('replace_ledger', { p_data: toLedgerPayload(data) }));
  } catch (err) {
    await savePreferences(previous).catch(() => undefined);
    throw err;
  }
  return toSnapshot(data, currency);
}

/** First-time setup. If another device has already set the ledger up, that one is kept. */
export async function startLedger(
  data: LedgerData,
  currency: CurrencyCode,
): Promise<{ snapshot: LedgerSnapshot; created: boolean }> {
  const existing = await loadLedger();
  if (existing) return { snapshot: existing, created: false };
  return { snapshot: await replaceLedger(data, currency), created: true };
}

export async function clearAllLedgerData(currency: CurrencyCode): Promise<void> {
  await replaceLedger(
    {
      institutions: [],
      accounts: [],
      categories: [],
      transactions: [],
      budgets: [],
      recurring: [],
      goals: [],
      people: [],
      investments: [],
      investmentValues: [],
      installmentPlans: [],
    },
    currency,
  );
}

export const restoreFullBackup = (snapshot: LedgerSnapshot) =>
  replaceLedger(snapshot, snapshot.settings.currency);

export const resetToSampleData = (currency: CurrencyCode) => replaceLedger(createSeedData(), currency);
