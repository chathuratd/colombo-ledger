/** Cards and loans: what is owed, what is due and when, and what a payment changes. */
import type { Account, InstallmentPlan, Transaction } from '../types.ts';
import { shiftIsoDate, toLocalIsoDate } from './dates.ts';
import { accountDirection, computeAccountBalances } from './ledger.ts';
import { advanceDueDate, diffDaysIso } from './planning.ts';
import { mulDiv } from './units.ts';

export const DEFAULT_CREDIT_REMINDER_DAYS = 3;
export const MIN_MONTHS = 2;
export const MAX_MONTHS = 120;

/* ---------- Dates ---------- */

/** The date `months` months after a date, on the same day or the last one that month has. */
export function addMonths(iso: string, months: number, day = Number(iso.slice(8))): string {
  const [y, m] = iso.split('-').map(Number);
  const lastDay = new Date(y, m + months, 0).getDate();
  return toLocalIsoDate(new Date(y, m - 1 + months, Math.min(day, lastDay)));
}

/** The latest date on or before `iso` that falls on this day of the month. */
export function lastOnDay(day: number, iso: string): string {
  const thisMonth = addMonths(iso, 0, day);
  return thisMonth <= iso ? thisMonth : addMonths(iso, -1, day);
}

/** The first date after `iso` that falls on this day of the month. */
export function nextOnDay(day: number, iso: string): string {
  const thisMonth = addMonths(iso, 0, day);
  return thisMonth > iso ? thisMonth : addMonths(iso, 1, day);
}

type Card = Pick<Account, 'type' | 'statementDay' | 'dueDay'>;

export const hasStatement = <T extends Card>(
  account: T | undefined,
): account is T & { statementDay: number; dueDay: number } =>
  Boolean(account && account.type === 'card' && account.statementDay && account.dueDay);

/** When something bought on this date has to be paid for. */
export function payByDate(card: { statementDay: number; dueDay: number }, iso: string): string {
  return nextOnDay(card.dueDay, nextOnDay(card.statementDay, shiftIsoDate(iso, -1)));
}

/* ---------- Installments ---------- */

export const monthlyMinor = (plan: Pick<InstallmentPlan, 'totalMinor' | 'months'>) =>
  Math.floor(plan.totalMinor / plan.months);

/** How many payments have reached a statement by this date. */
function billedCount(plan: InstallmentPlan, iso: string): number {
  if (plan.endedOn && plan.endedOn <= iso) return plan.months;
  let count = 0;
  while (count < plan.months && addMonths(plan.firstDate, count) <= iso) count += 1;
  return count;
}

/** The last payment takes whatever rounding left over. */
const amountOf = (plan: InstallmentPlan, payments: number) =>
  payments >= plan.months ? plan.totalMinor : monthlyMinor(plan) * payments;

/** The part of a plan that is owed but isn't asked for yet. Nothing before the purchase itself. */
function unbilledMinor(plan: InstallmentPlan, iso: string, purchaseDate: string | undefined): number {
  if (purchaseDate && purchaseDate > iso) return 0;
  return plan.totalMinor - amountOf(plan, billedCount(plan, iso));
}

export interface PlanInfo {
  plan: InstallmentPlan;
  monthlyMinor: number;
  paidCount: number;
  leftMinor: number;
  /** The part of it that isn't on a statement yet. */
  laterMinor: number;
  /** When the next payment is added to what is due. Unset once all of them have been. */
  nextDate?: string;
  finished: boolean;
}

/* ---------- Cards ---------- */

export interface Statement {
  date: string;
  dueDate: string;
  daysUntilDue: number;
  /** What the statement asks for, and what the app would say without a correction. */
  amountMinor: number;
  workedOutMinor: number;
  corrected: boolean;
  /** What came in since. */
  paidMinor: number;
  dueMinor: number;
}

export interface CardInfo {
  account: Account;
  balanceMinor: number;
  owedMinor: number;
  /** What can still be spent. Below zero when the card is over its limit. */
  availableMinor?: number;
  statement?: Statement;
  /** The statement after it. What is left of installments even then is `laterMinor`. */
  next?: { date: string; dueDate: string; soFarMinor: number; laterMinor: number };
  plans: PlanInfo[];
  /** Owed, but not asked for yet because it is paid month by month. Not in the net balance. */
  laterMinor: number;
}

/** What a card owes now, besides installments that are still to come. */
export const otherOwedMinor = (card: CardInfo | undefined): number =>
  card ? Math.max(0, card.owedMinor - card.laterMinor) : 0;

function cardInfo(
  account: Account,
  transactions: Transaction[],
  plans: InstallmentPlan[],
  todayIso: string,
): CardInfo {
  const own = transactions.filter((t) => t.accountId === account.id || t.toAccountId === account.id);
  const balanceOn = (iso: string) => computeAccountBalances([account], own, iso)[account.id];
  const balanceMinor = balanceOn(todayIso);
  const owedMinor = Math.max(0, -balanceMinor);

  const dateOf = new Map(own.map((t) => [t.id, t.date]));
  const unbilledOn = (iso: string) =>
    plans.reduce((sum, p) => sum + unbilledMinor(p, iso, dateOf.get(p.transactionId ?? '')), 0);

  let statement: Statement | undefined;
  let next: CardInfo['next'];
  if (hasStatement(account)) {
    const date = lastOnDay(account.statementDay, todayIso);
    const dueDate = nextOnDay(account.dueDay, date);
    const workedOutMinor = Math.max(0, -balanceOn(date) - unbilledOn(date));
    const corrected = account.statementDate === date && account.statementMinor !== undefined;
    const amountMinor = corrected ? (account.statementMinor ?? 0) : workedOutMinor;
    const paidMinor = own.reduce((sum, t) => {
      if (t.date <= date || t.date > todayIso) return sum;
      if (t.type === 'transfer') return t.toAccountId === account.id ? sum + t.amountMinor : sum;
      return accountDirection(t.type) > 0 ? sum + t.amountMinor : sum;
    }, 0);
    const dueMinor = Math.max(0, amountMinor - paidMinor);
    statement = {
      date,
      dueDate,
      daysUntilDue: diffDaysIso(todayIso, dueDate),
      amountMinor,
      workedOutMinor,
      corrected,
      paidMinor,
      dueMinor,
    };
    const nextDate = nextOnDay(account.statementDay, date);
    next = {
      date: nextDate,
      dueDate: nextOnDay(account.dueDay, nextDate),
      soFarMinor: Math.max(0, owedMinor - dueMinor - unbilledOn(nextDate)),
      laterMinor: Math.min(Math.max(0, owedMinor - dueMinor), unbilledOn(nextDate)),
    };
  }

  const billedBy = statement?.date ?? todayIso;
  // Something bought since the last statement is owed already, with all of its installments to come.
  // A plan that was paid off early has none left, also before the statement that asks for the rest.
  const laterMinor = plans
    .filter((p) => (dateOf.get(p.transactionId ?? '') ?? '') <= todayIso)
    .filter((p) => !p.endedOn || p.endedOn > todayIso)
    .reduce((sum, p) => sum + unbilledMinor(p, billedBy, undefined), 0);
  // A payment is made once its statement is. While that is still open, the last one isn't.
  const paidBy =
    statement && statement.dueMinor > 0 && hasStatement(account)
      ? lastOnDay(account.statementDay, shiftIsoDate(statement.date, -1))
      : billedBy;
  return {
    account,
    balanceMinor,
    owedMinor,
    availableMinor:
      account.creditLimitMinor === undefined ? undefined : account.creditLimitMinor + balanceMinor,
    statement,
    next,
    plans: plans
      .map((plan): PlanInfo => {
        const paidCount = billedCount(plan, paidBy);
        const billed = billedCount(plan, billedBy);
        return {
          plan,
          monthlyMinor: monthlyMinor(plan),
          paidCount,
          leftMinor: plan.totalMinor - amountOf(plan, paidCount),
          laterMinor: plan.totalMinor - amountOf(plan, billed),
          nextDate: billed < plan.months ? addMonths(plan.firstDate, billed) : undefined,
          finished: paidCount >= plan.months,
        };
      })
      .sort(
        (a, b) =>
          Number(a.finished) - Number(b.finished) || b.plan.firstDate.localeCompare(a.plan.firstDate),
      ),
    laterMinor: Math.min(owedMinor, laterMinor),
  };
}

/**
 * What has to be paid on a card up to and including a date. Without due dates that is all it owes now,
 * and the installments that come up until then.
 */
export function cardDueBy(card: CardInfo, untilIso: string): number {
  if (!card.statement || !card.next) {
    const comingMinor = card.plans.reduce(
      (sum, { plan, laterMinor }) =>
        sum + laterMinor - (plan.totalMinor - amountOf(plan, billedCount(plan, untilIso))),
      0,
    );
    return otherOwedMinor(card) + Math.min(card.laterMinor, comingMinor);
  }
  const now = card.statement.dueMinor;
  return card.next.dueDate <= untilIso ? now + card.next.soFarMinor : now;
}

/* ---------- Loans ---------- */

export interface LoanInfo {
  account: Account;
  owedMinor: number;
  /** Left to pay including the next one. Unset when the last date isn't known. */
  paymentsLeft?: number;
  daysUntilDue?: number;
  /** Moved into the loan around the next date, which may already be that payment. */
  recordedMinor: number;
  /** A guess at the interest in the next payment, and at the payment itself. */
  interestMinor: number;
  nextPaymentMinor: number;
}

export function paymentsBetween(fromIso: string, toIso: string): number {
  const months = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7));
  return Math.max(1, months(toIso) - months(fromIso) + 1);
}

/** How early a payment can be made and still count as the next one. */
const EARLY_DAYS = 10;

function loanInfo(
  account: Account,
  balanceMinor: number,
  transactions: Transaction[],
  todayIso: string,
): LoanInfo {
  const owedMinor = Math.max(0, -balanceMinor);
  const { nextDueDate: next, finalDueDate: last } = account;
  // A twelfth of the yearly rate, on what is still owed.
  const interestMinor = mulDiv(owedMinor, account.interestRateBps ?? 0, 120_000);
  const everything = owedMinor + interestMinor;
  const usual = account.paymentMinor ?? 0;
  return {
    account,
    owedMinor,
    paymentsLeft: next && last ? paymentsBetween(next, last) : undefined,
    daysUntilDue: next ? diffDaysIso(todayIso, next) : undefined,
    recordedMinor: next
      ? transactions.reduce(
          (sum, t) =>
            t.type === 'transfer' &&
            t.toAccountId === account.id &&
            t.date >= shiftIsoDate(next, -EARLY_DAYS) &&
            t.date <= todayIso
              ? sum + t.amountMinor
              : sum,
          0,
        )
      : 0,
    interestMinor,
    nextPaymentMinor: next && next === last ? everything : Math.min(usual, everything),
  };
}

/** What the payments up to and including a date add up to. */
export function loanDueBy({ account, owedMinor, interestMinor }: LoanInfo, untilIso: string): number {
  let sum = 0;
  let due = account.nextDueDate;
  while (due && due <= untilIso) {
    sum += account.paymentMinor ?? 0;
    due = nextLoanDate(account, due);
  }
  return Math.min(sum, owedMinor + interestMinor);
}

const nextLoanDate = (loan: Account, from: string): string | undefined => {
  const next = advanceDueDate(from, 'monthly', loan.dueDay);
  return loan.finalDueDate && next > loan.finalDueDate ? undefined : next;
};

/** The loan once its next payment is confirmed. */
export function withPaymentMade(loan: Account): Account {
  return loan.nextDueDate ? { ...loan, nextDueDate: nextLoanDate(loan, loan.nextDueDate) } : loan;
}

/* ---------- Together ---------- */

export interface Credit {
  cards: Record<string, CardInfo>;
  loans: Record<string, LoanInfo>;
}

export const NO_CREDIT: Credit = { cards: {}, loans: {} };

export function computeCredit(
  accounts: Account[],
  transactions: Transaction[],
  plans: InstallmentPlan[],
  todayIso: string = toLocalIsoDate(),
): Credit {
  const credit: Credit = { cards: {}, loans: {} };
  const loans = accounts.filter((a) => a.type === 'loan');
  const balances = computeAccountBalances(loans, transactions, todayIso);
  for (const loan of loans) credit.loans[loan.id] = loanInfo(loan, balances[loan.id], transactions, todayIso);
  for (const card of accounts) {
    if (card.type !== 'card') continue;
    const own = plans.filter((p) => p.accountId === card.id);
    credit.cards[card.id] = cardInfo(card, transactions, own, todayIso);
  }
  return credit;
}

/** The installments still to come on every card. */
export const laterInstallmentsMinor = (credit: Credit): number =>
  Object.values(credit.cards).reduce((sum, card) => sum + card.laterMinor, 0);

export interface CreditDue {
  account: Account;
  dueDate: string;
  daysUntilDue: number;
  amountMinor: number;
  /** The first day to remind about it. */
  remindFrom: string;
}

const remindFrom = (account: Account, dueDate: string) =>
  shiftIsoDate(dueDate, -(account.reminderDaysBefore ?? DEFAULT_CREDIT_REMINDER_DAYS));

/** Everything with a date to be paid by, soonest first. */
export function creditDates(credit: Credit): CreditDue[] {
  const dues: CreditDue[] = [];
  for (const { account, statement } of Object.values(credit.cards)) {
    if (account.archived || !statement || statement.dueMinor <= 0) continue;
    const { dueDate, daysUntilDue, dueMinor } = statement;
    dues.push({ account, dueDate, daysUntilDue, amountMinor: dueMinor, remindFrom: remindFrom(account, dueDate) });
  }
  for (const { account, daysUntilDue, nextPaymentMinor } of Object.values(credit.loans)) {
    if (account.archived || !account.nextDueDate || daysUntilDue === undefined) continue;
    const dueDate = account.nextDueDate;
    dues.push({ account, dueDate, daysUntilDue, amountMinor: nextPaymentMinor, remindFrom: remindFrom(account, dueDate) });
  }
  return dues.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.account.name.localeCompare(b.account.name));
}

/** "Due in 6 days", the same way bills say it. */
export function dueText(daysUntilDue: number): string {
  if (daysUntilDue === 0) return 'Due today';
  const days = Math.abs(daysUntilDue);
  const text = `${days} ${days === 1 ? 'day' : 'days'}`;
  return daysUntilDue < 0 ? `Overdue by ${text}` : `Due in ${text}`;
}

/** For Home: a card from its statement on, a loan once it is time to remind about it. */
export const creditDue = (credit: Credit, todayIso: string = toLocalIsoDate()): CreditDue[] =>
  creditDates(credit).filter((d) => d.account.type === 'card' || d.remindFrom <= todayIso);

/* ---------- Changes ---------- */

/** An entry a step adds, before it gets an id. */
export type CreditEntry = Pick<
  Transaction,
  'type' | 'amountMinor' | 'accountId' | 'toAccountId' | 'categoryId' | 'date' | 'note'
> & { id?: string };

/** A transfer takes all of it off the loan. */
export const LOAN_TRANSFER_HINT = 'For a payment with interest, open the loan and choose Pay instead.';

export interface LoanPayment {
  /** Everything that was paid. Nothing when the payment is already in the ledger. */
  amountMinor: number;
  /** The part of it that was interest. */
  interestMinor: number;
  fromAccountId: string;
  categoryId?: string;
  date: string;
}

/**
 * The payment lowers what is owed, and the interest raises it, so only the rest pays the loan off.
 * The interest is the spending; the rest only moves money.
 */
export function confirmLoanPayment(
  loan: Account,
  { amountMinor, interestMinor, fromAccountId, categoryId, date }: LoanPayment,
): { account: Account; entries: CreditEntry[] } {
  const entries: CreditEntry[] = [];
  if (amountMinor > 0) {
    entries.push({
      type: 'transfer',
      amountMinor,
      accountId: fromAccountId,
      toAccountId: loan.id,
      date,
      note: `${loan.name} payment`,
    });
  }
  // Also when the payment itself was recorded earlier, because all of it came off the loan then.
  if (interestMinor > 0) {
    entries.push({
      type: 'expense',
      amountMinor: interestMinor,
      accountId: loan.id,
      categoryId,
      date,
      note: `${loan.name} interest`,
    });
  }
  return { account: withPaymentMade(loan), entries };
}

/** The entries that belong to a plan have ids made from its own, so they can be found again. */
export const interestIdOf = (planId: string) => `${planId}-interest`;
export const feeIdOf = (planId: string) => `${planId}-fee`;
export const earlyChargeIdOf = (planId: string) => `${planId}-early`;
export const chargeIdsOf = (planId: string) => [
  interestIdOf(planId),
  feeIdOf(planId),
  earlyChargeIdOf(planId),
];

/** The plan an entry belongs to, as its purchase or as one of its charges. */
export const planOfEntry = (plans: InstallmentPlan[], entryId: string) =>
  plans.find((p) => p.transactionId === entryId || chargeIdsOf(p.id).includes(entryId));

/**
 * What all the payments add up to when each one is `typedMinor`. Banks round each payment, so a
 * difference of up to one rupee, dollar or euro a month isn't taken for interest.
 */
export function planTotal(
  amountMinor: number,
  months: number,
  typedMinor: number | undefined,
  oneUnitMinor: number,
): { ok: true; totalMinor: number } | { ok: false; error: string } {
  if (typedMinor === undefined) return { ok: true, totalMinor: amountMinor };
  const difference = typedMinor * months - amountMinor;
  if (Math.abs(difference) < oneUnitMinor * months) return { ok: true, totalMinor: amountMinor };
  if (difference < 0) {
    return { ok: false, error: `${months} payments of this don’t add up to the purchase.` };
  }
  return { ok: true, totalMinor: typedMinor * months };
}

/** When the first payment of a purchase is added to a statement. */
export function firstPaymentDate(card: Account, purchaseIso: string): string {
  return hasStatement(card)
    ? nextOnDay(card.statementDay, shiftIsoDate(purchaseIso, -1))
    : addMonths(purchaseIso, 1);
}
