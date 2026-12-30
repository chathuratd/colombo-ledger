/** The card and loan part of the account form: what is typed, and what it means. */
import type { Account, AccountType, CreditDraft, CurrencyCode } from '../types';
import { addMonths, DEFAULT_CREDIT_REMINDER_DAYS, MAX_MONTHS, paymentsBetween } from './credit';
import { isCalendarDate } from './dates';
import { bpsToInputString, parseRateToBps } from './fixedDeposits';
import { minorToInputString, parseMoneyToMinor } from './money';

export type CreditErrors = Partial<Record<keyof CreditDraft, string>>;

/** The details of an account that only cards or loans have. */
export type CreditDetails = Pick<
  Account,
  | 'creditLimitMinor'
  | 'statementDay'
  | 'dueDay'
  | 'statementDate'
  | 'statementMinor'
  | 'paymentMinor'
  | 'interestRateBps'
  | 'nextDueDate'
  | 'finalDueDate'
  | 'reminderDaysBefore'
>;

/** Years of payments on a house can be more than any card allows. */
export const MAX_LOAN_PAYMENTS = MAX_MONTHS * 5;

export function creditDraftOf(account: Account | undefined, currency: CurrencyCode): CreditDraft {
  const money = (minor: number | undefined) => (minor ? minorToInputString(minor, currency) : '');
  const { nextDueDate, finalDueDate } = account ?? {};
  return {
    limit: money(account?.creditLimitMinor),
    statementDay: String(account?.type === 'card' ? (account.statementDay ?? '') : ''),
    dueDay: String(account?.type === 'card' ? (account.dueDay ?? '') : ''),
    payment: money(account?.paymentMinor),
    rate: account?.interestRateBps ? bpsToInputString(account.interestRateBps) : '',
    nextDueDate: nextDueDate ?? '',
    paymentsLeft:
      nextDueDate && finalDueDate ? String(paymentsBetween(nextDueDate, finalDueDate)) : '',
    reminderDays: String(account?.reminderDaysBefore ?? DEFAULT_CREDIT_REMINDER_DAYS),
  };
}

export function readCreditDraft(
  type: AccountType,
  draft: CreditDraft,
  currency: CurrencyCode,
  existing?: Account,
): { details: CreditDetails; errors: CreditErrors } {
  const errors: CreditErrors = {};
  const details: CreditDetails = {};
  if (type !== 'card' && type !== 'loan') return { details, errors };

  const money = (field: 'limit' | 'payment') => {
    if (!draft[field].trim()) return undefined;
    const parsed = parseMoneyToMinor(draft[field], currency, { allowNegative: false, allowZero: false });
    if (parsed.ok) return parsed.minor;
    errors[field] = parsed.error;
    return undefined;
  };
  let hasDates: boolean;

  if (type === 'card') {
    details.creditLimitMinor = money('limit');
    hasDates = Boolean(draft.statementDay || draft.dueDay);
    if (hasDates) {
      if (!draft.statementDay) errors.statementDay = 'Choose this day too.';
      if (!draft.dueDay) errors.dueDay = 'Choose this day too.';
      details.statementDay = Number(draft.statementDay);
      details.dueDay = Number(draft.dueDay);
      // A corrected statement stays, unless it is no longer that day's.
      if (existing?.statementDay === details.statementDay) {
        details.statementDate = existing.statementDate;
        details.statementMinor = existing.statementMinor;
      }
    }
  } else {
    details.paymentMinor = money('payment');
    if (draft.rate.trim()) {
      const rate = parseRateToBps(draft.rate, 100);
      if (!rate.ok) errors.rate = rate.error;
      else if (rate.bps > 0) details.interestRateBps = rate.bps;
    }
    hasDates = Boolean(draft.nextDueDate);
    const left = draft.paymentsLeft.trim();
    if (hasDates) {
      if (!isCalendarDate(draft.nextDueDate)) errors.nextDueDate = 'Choose a valid date.';
      if (!draft.payment.trim()) errors.payment = 'Enter what you pay each month.';
      const isSameDate = existing?.nextDueDate === draft.nextDueDate;
      details.nextDueDate = draft.nextDueDate;
      // February 28 may stand for the 31st, so an unchanged date keeps its day.
      details.dueDay = isSameDate && existing?.dueDay ? existing.dueDay : Number(draft.nextDueDate.slice(8));
      if (left) {
        const count = /^\d{1,3}$/.test(left) ? Number(left) : 0;
        if (count < 1 || count > MAX_LOAN_PAYMENTS) errors.paymentsLeft = `Enter 1 to ${MAX_LOAN_PAYMENTS}.`;
        else if (!errors.nextDueDate) details.finalDueDate = addMonths(draft.nextDueDate, count - 1, details.dueDay);
      }
    } else if (left) {
      errors.nextDueDate = 'Choose when the next one is due.';
    }
  }

  if (hasDates) {
    const days = draft.reminderDays.trim() || '0';
    if (!/^\d{1,2}$/.test(days) || Number(days) > 30) errors.reminderDays = 'Enter 0 to 30 days.';
    else details.reminderDaysBefore = Number(days);
  }
  return { details, errors };
}
