import type {
  Account,
  Budget,
  Category,
  InstallmentPlan,
  Institution,
  Investment,
  InvestmentValue,
  Person,
  RecurringRule,
  SavingsGoal,
  Transaction,
} from '../types.ts';
import {
  accountSupportsInstitution,
  isOwedType,
  isTradeType,
  tracksUnits,
} from '../types.ts';
import { accountColorOf } from './accountColors.ts';
import { isCalendarDate } from './dates.ts';
import { joinSameNames } from './institutions.ts';
import { dueDayOf } from './planning.ts';

/** Everything in a ledger except settings. */
export interface LedgerData {
  institutions: Institution[];
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  recurring: RecurringRule[];
  goals: SavingsGoal[];
  people: Person[];
  investments: Investment[];
  investmentValues: InvestmentValue[];
  installmentPlans: InstallmentPlan[];
}

/* Database rows, as in supabase/migrations. The database fills in user_id itself. */

type Nullable<T> = T | null;

export interface InstitutionRow {
  id: string;
  name: string;
  note: Nullable<string>;
  created_at: string;
  updated_at: string;
}

export interface AccountRow {
  id: string;
  name: string;
  type: Account['type'];
  color: Account['color'];
  opening_balance_minor: number;
  note: Nullable<string>;
  archived: boolean;
  institution_id: Nullable<string>;
  credit_limit_minor: Nullable<number>;
  statement_day: Nullable<number>;
  due_day: Nullable<number>;
  statement_date: Nullable<string>;
  statement_minor: Nullable<number>;
  payment_minor: Nullable<number>;
  interest_rate_bps: Nullable<number>;
  next_due_date: Nullable<string>;
  final_due_date: Nullable<string>;
  reminder_days_before: Nullable<number>;
  created_at: string;
  updated_at: string;
}

export interface InstallmentPlanRow {
  id: string;
  account_id: string;
  transaction_id: Nullable<string>;
  name: string;
  amount_minor: number;
  total_minor: number;
  months: number;
  first_date: string;
  ended_on: Nullable<string>;
  created_at: string;
  updated_at: string;
}

export interface PersonRow {
  id: string;
  name: string;
  opening_balance_minor: number;
  note: Nullable<string>;
  created_at: string;
  updated_at: string;
}

export interface InvestmentRow {
  id: string;
  name: string;
  kind: Investment['kind'];
  opening_units: number;
  opening_cost_minor: number;
  unit_price: Nullable<number>;
  gain_minor: number;
  valued_on: Nullable<string>;
  note: Nullable<string>;
  institution_id: Nullable<string>;
  interest_rate_bps: Nullable<number>;
  term_value: Nullable<number>;
  term_unit: Nullable<Investment['termUnit']>;
  start_date: Nullable<string>;
  maturity_date: Nullable<string>;
  interest_method: Nullable<Investment['interestMethod']>;
  interest_payout: Nullable<Investment['interestPayout']>;
  interest_tax_bps: Nullable<number>;
  interest_paid_to: Nullable<string>;
  reminder_days_before: Nullable<number>;
  renewal_mode: Nullable<Investment['renewalMode']>;
  maturity_account_id: Nullable<string>;
  created_at: string;
  updated_at: string;
}

export interface InvestmentValueRow {
  id: string;
  investment_id: string;
  date: string;
  unit_price: Nullable<number>;
  gain_minor: number;
}

export interface CategoryRow {
  id: string;
  name: string;
  kind: Category['kind'];
  is_default: boolean;
  created_at: string;
}

export interface TransactionRow {
  id: string;
  type: Transaction['type'];
  amount_minor: number;
  account_id: string;
  to_account_id: Nullable<string>;
  category_id: Nullable<string>;
  person_id: Nullable<string>;
  investment_id: Nullable<string>;
  units: Nullable<number>;
  date: string;
  note: string;
  source: NonNullable<Transaction['source']>;
  created_at: string;
  updated_at: string;
}

export interface BudgetRow {
  id: string;
  category_id: string;
  month: string;
  limit_minor: number;
  created_at: string;
  updated_at: string;
}

export interface RecurringRuleRow {
  id: string;
  title: string;
  type: RecurringRule['type'];
  amount_minor: number;
  account_id: string;
  to_account_id: Nullable<string>;
  category_id: Nullable<string>;
  frequency: RecurringRule['frequency'];
  next_due_date: string;
  due_day: Nullable<number>;
  reminder_days_before: number;
  active: boolean;
  last_posted_date: Nullable<string>;
  created_at: string;
  updated_at: string;
}

export interface GoalRow {
  id: string;
  name: string;
  target_minor: number;
  saved_minor: number;
  target_date: Nullable<string>;
  account_id: Nullable<string>;
  investment_id: Nullable<string>;
  follows_balance: boolean;
  note: Nullable<string>;
  created_at: string;
  updated_at: string;
}

/** One format for every timestamp, because the app sorts them as text. */
function timestamp(value: unknown): string {
  const date = new Date(typeof value === 'string' ? value : NaN);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

const orNull = <T>(value: T | undefined): Nullable<T> => value || null;
const orUndefined = <T>(value: Nullable<T>): T | undefined => value ?? undefined;

export const institutionRow = {
  to: (i: Institution): InstitutionRow => ({
    id: i.id,
    name: i.name,
    note: orNull(i.note),
    created_at: timestamp(i.createdAt),
    updated_at: timestamp(i.updatedAt),
  }),
  from: (r: InstitutionRow): Institution => ({
    id: r.id,
    name: r.name,
    note: orUndefined(r.note),
    createdAt: timestamp(r.created_at),
    updatedAt: timestamp(r.updated_at),
  }),
};

/** Leaves out details that belong to another kind of account, which the database refuses. */
export function withOwnDetails(account: Account): Account {
  const isCard = account.type === 'card';
  const isLoan = account.type === 'loan';
  const dated = isCard && Boolean(account.statementDay && account.dueDay);
  const corrected = dated && Boolean(account.statementDate) && account.statementMinor !== undefined;
  const next = isLoan ? account.nextDueDate : undefined;
  return {
    ...account,
    institutionId: accountSupportsInstitution(account.type) ? account.institutionId : undefined,
    creditLimitMinor: isCard ? account.creditLimitMinor : undefined,
    statementDay: dated ? account.statementDay : undefined,
    dueDay: dated || isLoan ? account.dueDay : undefined,
    statementDate: corrected ? account.statementDate : undefined,
    statementMinor: corrected ? account.statementMinor : undefined,
    paymentMinor: isLoan ? account.paymentMinor : undefined,
    interestRateBps: isLoan ? account.interestRateBps : undefined,
    nextDueDate: next,
    finalDueDate: isLoan ? account.finalDueDate : undefined,
    reminderDaysBefore: dated || isLoan ? account.reminderDaysBefore : undefined,
  };
}

const accountDetails = (a: Account) => ({
  institution_id: orNull(a.institutionId),
  credit_limit_minor: orNull(a.creditLimitMinor),
  statement_day: orNull(a.statementDay),
  due_day: orNull(a.dueDay),
  statement_date: orNull(a.statementDate),
  statement_minor: a.statementMinor ?? null,
  payment_minor: orNull(a.paymentMinor),
  interest_rate_bps: orNull(a.interestRateBps),
  next_due_date: orNull(a.nextDueDate),
  final_due_date: orNull(a.finalDueDate),
  reminder_days_before: a.reminderDaysBefore ?? null,
});

export const accountRow = {
  to: (a: Account): AccountRow => ({
    id: a.id,
    name: a.name,
    type: a.type,
    color: a.color,
    opening_balance_minor: a.openingBalanceMinor,
    note: orNull(a.note),
    archived: Boolean(a.archived),
    ...accountDetails(withOwnDetails(a)),
    created_at: timestamp(a.createdAt),
    updated_at: timestamp(a.updatedAt),
  }),
  from: (r: AccountRow): Account => ({
    id: r.id,
    name: r.name,
    type: r.type,
    color: r.color,
    openingBalanceMinor: r.opening_balance_minor,
    note: orUndefined(r.note),
    archived: r.archived,
    institutionId: orUndefined(r.institution_id),
    creditLimitMinor: orUndefined(r.credit_limit_minor),
    statementDay: orUndefined(r.statement_day),
    dueDay: orUndefined(r.due_day),
    statementDate: orUndefined(r.statement_date),
    statementMinor: r.statement_minor ?? undefined,
    paymentMinor: orUndefined(r.payment_minor),
    interestRateBps: orUndefined(r.interest_rate_bps),
    nextDueDate: orUndefined(r.next_due_date),
    finalDueDate: orUndefined(r.final_due_date),
    reminderDaysBefore: r.reminder_days_before ?? undefined,
    createdAt: timestamp(r.created_at),
    updatedAt: timestamp(r.updated_at),
  }),
};

export const installmentPlanRow = {
  to: (p: InstallmentPlan): InstallmentPlanRow => ({
    id: p.id,
    account_id: p.accountId,
    transaction_id: orNull(p.transactionId),
    name: p.name,
    amount_minor: p.amountMinor,
    total_minor: p.totalMinor,
    months: p.months,
    first_date: p.firstDate,
    ended_on: orNull(p.endedOn),
    created_at: timestamp(p.createdAt),
    updated_at: timestamp(p.updatedAt),
  }),
  from: (r: InstallmentPlanRow): InstallmentPlan => ({
    id: r.id,
    accountId: r.account_id,
    transactionId: orUndefined(r.transaction_id),
    name: r.name,
    amountMinor: r.amount_minor,
    totalMinor: r.total_minor,
    months: r.months,
    firstDate: r.first_date,
    endedOn: orUndefined(r.ended_on),
    createdAt: timestamp(r.created_at),
    updatedAt: timestamp(r.updated_at),
  }),
};

export const personRow = {
  to: (p: Person): PersonRow => ({
    id: p.id,
    name: p.name,
    opening_balance_minor: p.openingBalanceMinor,
    note: orNull(p.note),
    created_at: timestamp(p.createdAt),
    updated_at: timestamp(p.updatedAt),
  }),
  from: (r: PersonRow): Person => ({
    id: r.id,
    name: r.name,
    openingBalanceMinor: r.opening_balance_minor,
    note: orUndefined(r.note),
    createdAt: timestamp(r.created_at),
    updatedAt: timestamp(r.updated_at),
  }),
};

export const investmentRow = {
  // Clears what doesn't belong to the kind, which the database would refuse.
  to: (i: Investment): InvestmentRow => {
    const isFd = i.kind === 'fixed_deposit';
    const hasTerm = isFd && i.termValue !== undefined && i.termUnit !== undefined;
    return {
      id: i.id,
      name: i.name,
      kind: i.kind,
      opening_units: tracksUnits(i.kind) ? i.openingUnitsE4 : 0,
      opening_cost_minor: i.openingCostMinor,
      unit_price: tracksUnits(i.kind) ? (i.unitPriceE4 ?? null) : null,
      gain_minor: tracksUnits(i.kind) ? 0 : i.gainMinor,
      valued_on: orNull(i.valuedOn),
      note: orNull(i.note),
      institution_id: orNull(i.institutionId),
      interest_rate_bps: isFd ? (i.interestRateBps ?? null) : null,
      term_value: hasTerm ? (i.termValue ?? null) : null,
      term_unit: hasTerm ? (i.termUnit ?? null) : null,
      start_date: isFd ? orNull(i.startDate) : null,
      maturity_date: isFd ? orNull(i.maturityDate) : null,
      interest_method: isFd ? (i.interestMethod ?? null) : null,
      interest_payout: isFd ? (i.interestPayout ?? null) : null,
      interest_tax_bps: isFd ? (i.interestTaxBps ?? null) : null,
      interest_paid_to: isFd ? orNull(i.interestPaidTo) : null,
      reminder_days_before: isFd ? (i.reminderDaysBefore ?? null) : null,
      renewal_mode: isFd ? (i.renewalMode ?? null) : null,
      maturity_account_id: isFd ? orNull(i.maturityAccountId) : null,
      created_at: timestamp(i.createdAt),
      updated_at: timestamp(i.updatedAt),
    };
  },
  from: (r: InvestmentRow): Investment => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    openingUnitsE4: r.opening_units,
    openingCostMinor: r.opening_cost_minor,
    unitPriceE4: r.unit_price ?? undefined,
    gainMinor: r.gain_minor,
    valuedOn: orUndefined(r.valued_on),
    note: orUndefined(r.note),
    institutionId: orUndefined(r.institution_id),
    interestRateBps: r.interest_rate_bps ?? undefined,
    termValue: r.term_value ?? undefined,
    termUnit: r.term_unit ?? undefined,
    startDate: orUndefined(r.start_date),
    maturityDate: orUndefined(r.maturity_date),
    interestMethod: r.interest_method ?? undefined,
    interestPayout: r.interest_payout ?? undefined,
    interestTaxBps: r.interest_tax_bps ?? undefined,
    interestPaidTo: orUndefined(r.interest_paid_to),
    reminderDaysBefore: r.reminder_days_before ?? undefined,
    renewalMode: r.renewal_mode ?? undefined,
    maturityAccountId: orUndefined(r.maturity_account_id),
    createdAt: timestamp(r.created_at),
    updatedAt: timestamp(r.updated_at),
  }),
};

export const investmentValueRow = {
  to: (v: InvestmentValue): InvestmentValueRow => ({
    id: v.id,
    investment_id: v.investmentId,
    date: v.date,
    unit_price: v.unitPriceE4 ?? null,
    gain_minor: v.gainMinor,
  }),
  from: (r: InvestmentValueRow): InvestmentValue => ({
    id: r.id,
    investmentId: r.investment_id,
    date: r.date,
    unitPriceE4: r.unit_price ?? undefined,
    gainMinor: r.gain_minor,
  }),
};

export const categoryRow = {
  to: (c: Category): CategoryRow => ({
    id: c.id,
    name: c.name,
    kind: c.kind,
    is_default: Boolean(c.isDefault),
    created_at: timestamp(c.createdAt),
  }),
  from: (r: CategoryRow): Category => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    isDefault: r.is_default,
    createdAt: timestamp(r.created_at),
  }),
};

export const transactionRow = {
  to: (t: Transaction): TransactionRow => ({
    id: t.id,
    type: t.type,
    amount_minor: t.amountMinor,
    account_id: t.accountId,
    to_account_id: t.type === 'transfer' ? orNull(t.toAccountId) : null,
    category_id: t.type === 'expense' || t.type === 'income' ? orNull(t.categoryId) : null,
    person_id: isOwedType(t.type) ? orNull(t.personId) : null,
    investment_id: isTradeType(t.type) || t.type === 'income' ? orNull(t.investmentId) : null,
    units: isTradeType(t.type) ? (t.unitsE4 ?? null) : null,
    date: t.date,
    note: t.note ?? '',
    source: t.source ?? 'manual',
    created_at: timestamp(t.createdAt),
    updated_at: timestamp(t.updatedAt),
  }),
  from: (r: TransactionRow): Transaction => ({
    id: r.id,
    type: r.type,
    amountMinor: r.amount_minor,
    accountId: r.account_id,
    toAccountId: orUndefined(r.to_account_id),
    categoryId: orUndefined(r.category_id),
    personId: orUndefined(r.person_id),
    investmentId: orUndefined(r.investment_id),
    unitsE4: r.units ?? undefined,
    date: r.date,
    note: r.note,
    source: r.source,
    createdAt: timestamp(r.created_at),
    updatedAt: timestamp(r.updated_at),
  }),
};

export const budgetRow = {
  to: (b: Budget): BudgetRow => ({
    id: b.id,
    category_id: b.categoryId,
    month: b.month,
    limit_minor: b.limitMinor,
    created_at: timestamp(b.createdAt),
    updated_at: timestamp(b.updatedAt),
  }),
  from: (r: BudgetRow): Budget => ({
    id: r.id,
    categoryId: r.category_id,
    month: r.month,
    limitMinor: r.limit_minor,
    createdAt: timestamp(r.created_at),
    updatedAt: timestamp(r.updated_at),
  }),
};

export const recurringRow = {
  to: (r: RecurringRule): RecurringRuleRow => ({
    id: r.id,
    title: r.title,
    type: r.type,
    amount_minor: r.amountMinor,
    account_id: r.accountId,
    to_account_id: r.type === 'transfer' ? orNull(r.toAccountId) : null,
    category_id: r.type === 'transfer' ? null : orNull(r.categoryId),
    frequency: r.frequency,
    next_due_date: r.nextDueDate,
    due_day: r.frequency === 'weekly' ? null : (r.dueDay ?? null),
    reminder_days_before: r.reminderDaysBefore ?? 3,
    active: r.active ?? true,
    last_posted_date: orNull(r.lastPostedDate),
    created_at: timestamp(r.createdAt),
    updated_at: timestamp(r.updatedAt),
  }),
  from: (r: RecurringRuleRow): RecurringRule => ({
    id: r.id,
    title: r.title,
    type: r.type,
    amountMinor: r.amount_minor,
    accountId: r.account_id,
    toAccountId: orUndefined(r.to_account_id),
    categoryId: orUndefined(r.category_id),
    frequency: r.frequency,
    nextDueDate: r.next_due_date,
    dueDay: r.due_day ?? undefined,
    reminderDaysBefore: r.reminder_days_before,
    active: r.active,
    lastPostedDate: orUndefined(r.last_posted_date),
    createdAt: timestamp(r.created_at),
    updatedAt: timestamp(r.updated_at),
  }),
};

export const goalRow = {
  to: (g: SavingsGoal): GoalRow => ({
    id: g.id,
    name: g.name,
    target_minor: g.targetMinor,
    saved_minor: g.savedMinor,
    target_date: orNull(g.targetDate),
    account_id: orNull(g.accountId),
    investment_id: g.accountId ? null : orNull(g.investmentId),
    follows_balance: Boolean(g.followsBalance && (g.accountId || g.investmentId)),
    note: orNull(g.note),
    created_at: timestamp(g.createdAt),
    updated_at: timestamp(g.updatedAt),
  }),
  from: (r: GoalRow): SavingsGoal => ({
    id: r.id,
    name: r.name,
    targetMinor: r.target_minor,
    savedMinor: r.saved_minor,
    targetDate: orUndefined(r.target_date),
    accountId: orUndefined(r.account_id),
    investmentId: orUndefined(r.investment_id),
    followsBalance: r.follows_balance || undefined,
    note: orUndefined(r.note),
    createdAt: timestamp(r.created_at),
    updatedAt: timestamp(r.updated_at),
  }),
};

/** The payload of the replace_ledger database function. */
export function toLedgerPayload(data: LedgerData) {
  return {
    institutions: data.institutions.map(institutionRow.to),
    accounts: data.accounts.map(accountRow.to),
    categories: data.categories.map(categoryRow.to),
    transactions: data.transactions.map(transactionRow.to),
    budgets: data.budgets.map(budgetRow.to),
    recurring_rules: data.recurring.map(recurringRow.to),
    goals: data.goals.map(goalRow.to),
    people: data.people.map(personRow.to),
    investments: data.investments.map(investmentRow.to),
    investment_values: data.investmentValues.map(investmentValueRow.to),
    installment_plans: data.installmentPlans.map(installmentPlanRow.to),
  };
}

/**
 * Backups and old browser data can point at accounts or categories that no longer exist, which the
 * database refuses. This keeps everything usable and names whatever has to be left out, so the
 * person can see it before agreeing.
 */
export function prepareForUpload(data: LedgerData): { data: LedgerData; skipped: string[] } {
  const skipped: string[] = [];
  const { institutions, keptId } = joinSameNames(data.institutions);
  const accountIds = new Set(data.accounts.map((a) => a.id));
  const categoryIds = new Set(data.categories.map((c) => c.id));
  const personIds = new Set(data.people.map((p) => p.id));
  const investmentIds = new Set(data.investments.map((i) => i.id));
  const knownInvestment = (id: string | undefined) => (id && investmentIds.has(id) ? id : undefined);
  const knownCategory = (id: string | undefined) => (id && categoryIds.has(id) ? id : undefined);

  /** Why this entry or bill can't be saved, if it can't. */
  const problemWith = (
    item: Pick<Transaction, 'type' | 'accountId' | 'toAccountId' | 'personId' | 'investmentId'>,
    date: string,
  ) => {
    if (!accountIds.has(item.accountId)) return 'its account no longer exists';
    if (item.type === 'transfer') {
      if (!item.toAccountId || !accountIds.has(item.toAccountId)) return 'the receiving account no longer exists';
      if (item.toAccountId === item.accountId) return 'it moves money to the same account';
    }
    if (isOwedType(item.type) && !(item.personId && personIds.has(item.personId))) {
      return 'its person no longer exists';
    }
    if (isTradeType(item.type) && !knownInvestment(item.investmentId)) {
      return 'its investment no longer exists';
    }
    return isCalendarDate(date) ? '' : 'its date isn’t valid';
  };

  const transactions = data.transactions.filter((t) => {
    const problem = problemWith(t, t.date);
    if (problem) skipped.push(`Entry “${t.note || t.type}” (${t.date}): ${problem}`);
    return !problem;
  });

  const recurring = data.recurring.filter((r) => {
    const problem = problemWith(r, r.nextDueDate);
    if (problem) skipped.push(`Bill “${r.title}”: ${problem}`);
    return !problem;
  });

  const cardIds = new Set(data.accounts.filter((a) => a.type === 'card').map((a) => a.id));
  const purchaseIds = new Set(
    transactions.filter((t) => t.type === 'expense' && cardIds.has(t.accountId)).map((t) => t.id),
  );
  const planned = new Set<string>();
  const plans = data.installmentPlans.filter((p) => {
    const problem = !cardIds.has(p.accountId)
      ? 'its card no longer exists'
      : !isCalendarDate(p.firstDate)
        ? 'its date isn’t valid'
        : p.transactionId && planned.has(p.transactionId)
          ? 'its purchase already has installments'
          : '';
    if (problem) skipped.push(`Installments “${p.name}”: ${problem}`);
    else if (p.transactionId) planned.add(p.transactionId);
    return !problem;
  });

  // One budget per category and month: the latest wins.
  const budgetByKey = new Map<string, Budget>();
  for (const b of data.budgets) {
    if (!categoryIds.has(b.categoryId) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(b.month)) {
      skipped.push(`Budget for ${b.month}: its category no longer exists`);
      continue;
    }
    const key = `${b.categoryId} ${b.month}`;
    const other = budgetByKey.get(key);
    if (!other || (b.updatedAt ?? '') >= (other.updatedAt ?? '')) budgetByKey.set(key, b);
  }

  return {
    skipped,
    data: {
      institutions,
      accounts: data.accounts.map((a) =>
        withOwnDetails({
          ...a,
          color: accountColorOf(a),
          archived: Boolean(a.archived),
          institutionId: keptId(a.institutionId),
          statementDate: isCalendarDate(a.statementDate) ? a.statementDate : undefined,
          nextDueDate: isCalendarDate(a.nextDueDate) ? a.nextDueDate : undefined,
          finalDueDate:
            isCalendarDate(a.finalDueDate) && !(a.nextDueDate && a.finalDueDate < a.nextDueDate)
              ? a.finalDueDate
              : undefined,
        }),
      ),
      categories: data.categories,
      transactions: transactions.map((t) => ({
        ...t,
        categoryId: knownCategory(t.categoryId),
        investmentId: knownInvestment(t.investmentId),
      })),
      budgets: [...budgetByKey.values()],
      recurring: recurring.map((r) => ({
        ...r,
        categoryId: knownCategory(r.categoryId),
        dueDay: dueDayOf(r),
        lastPostedDate: isCalendarDate(r.lastPostedDate) ? r.lastPostedDate : undefined,
      })),
      people: data.people,
      investments: data.investments.map((i) => {
        const institutionId = keptId(i.institutionId);
        if (i.kind !== 'fixed_deposit') {
          return {
            ...i,
            valuedOn: isCalendarDate(i.valuedOn) ? i.valuedOn : undefined,
            institutionId,
            interestRateBps: undefined,
            termValue: undefined,
            termUnit: undefined,
            startDate: undefined,
            maturityDate: undefined,
            interestMethod: undefined,
            interestPayout: undefined,
            interestTaxBps: undefined,
            interestPaidTo: undefined,
            reminderDaysBefore: undefined,
            renewalMode: undefined,
            maturityAccountId: undefined,
          };
        }
        const startDate = isCalendarDate(i.startDate) ? i.startDate : undefined;
        const rawMaturity = isCalendarDate(i.maturityDate) ? i.maturityDate : undefined;
        const maturityDate =
          startDate && rawMaturity && rawMaturity < startDate ? undefined : rawMaturity;
        const hasTerm = i.termValue !== undefined && i.termUnit !== undefined;
        return {
          ...i,
          valuedOn: isCalendarDate(i.valuedOn) ? i.valuedOn : undefined,
          institutionId,
          termValue: hasTerm ? i.termValue : undefined,
          termUnit: hasTerm ? i.termUnit : undefined,
          startDate,
          maturityDate,
          interestPaidTo: isCalendarDate(i.interestPaidTo) ? i.interestPaidTo : undefined,
          maturityAccountId:
            i.maturityAccountId && accountIds.has(i.maturityAccountId)
              ? i.maturityAccountId
              : undefined,
        };
      }),
      investmentValues: data.investmentValues.filter(
        (v) => investmentIds.has(v.investmentId) && isCalendarDate(v.date),
      ),
      installmentPlans: plans.map((p) => ({
        ...p,
        transactionId: p.transactionId && purchaseIds.has(p.transactionId) ? p.transactionId : undefined,
        endedOn: isCalendarDate(p.endedOn) ? p.endedOn : undefined,
      })),
      goals: data.goals.map((g) => {
        const accountId = g.accountId && accountIds.has(g.accountId) ? g.accountId : undefined;
        const investmentId = accountId || !g.followsBalance ? undefined : knownInvestment(g.investmentId);
        return {
          ...g,
          accountId,
          investmentId,
          followsBalance: Boolean(g.followsBalance && (accountId || investmentId)),
          targetDate: isCalendarDate(g.targetDate) ? g.targetDate : undefined,
        };
      }),
    },
  };
}
