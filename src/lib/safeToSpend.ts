import type { RecurringRule, SavingsGoal, Transaction } from '../types';
import {
  cardDueBy,
  hasStatement,
  loanDueBy,
  NO_CREDIT,
  otherOwedMinor,
  payByDate,
  type Credit,
} from './credit';
import { monthEndIso } from './dates';
import { accountDirection } from './ledger';
import { advanceDueDate } from './planning';

export interface SafeToSpend {
  /** Last day of this month. */
  untilIso: string;
  /** Today's balance. Once a card has due dates, what is owed on cards is counted separately. */
  balanceMinor: number;
  hasCardDates: boolean;
  /** To be paid by then on cards with due dates, and what is owed on the others. */
  cardsDueMinor: number;
  cardsOwedMinor: number;
  /** Without any due dates: installments that come up by then, on top of what the balance took off. */
  installmentsMinor: number;
  loansMinor: number;
  /** Bills due by then that take money out, counted once for every time they come round. */
  billsMinor: number;
  billCount: number;
  /** Entries already written down for later this month that take money out. */
  upcomingMinor: number;
  /** Goal savings that sit in one of the accounts. */
  goalsMinor: number;
  /** Negative when the balance doesn't cover the rest. */
  safeMinor: number;
}

/**
 * What is left of today's balance after everything already spoken for this month. Money still to
 * come in is left out on purpose, because it may be late. `balanceMinor` is the net balance: what is
 * owed on cards now is already off it, but loans and later installments aren't.
 */
export function computeSafeToSpend(
  balanceMinor: number,
  recurring: RecurringRule[],
  transactions: Transaction[],
  goals: SavingsGoal[],
  todayIso: string,
  credit: Credit = NO_CREDIT,
): SafeToSpend {
  const untilIso = monthEndIso(todayIso.slice(0, 7));
  const cards = Object.values(credit.cards);
  const hasCardDates = cards.some((c) => c.statement);

  let cardsDueMinor = 0;
  let cardsOwedMinor = 0;
  let installmentsMinor = 0;
  for (const card of cards) {
    const dueMinor = cardDueBy(card, untilIso);
    if (!hasCardDates) {
      installmentsMinor += dueMinor - otherOwedMinor(card);
      continue;
    }
    if (card.statement) cardsDueMinor += dueMinor;
    else cardsOwedMinor += dueMinor;
    balanceMinor += otherOwedMinor(card);
  }
  const loansMinor = Object.values(credit.loans).reduce((sum, l) => sum + loanDueBy(l, untilIso), 0);

  /** Something put on a card only takes money out once that statement has to be paid. */
  const takesMoneyOutBy = (accountId: string, iso: string) => {
    const account = credit.cards[accountId]?.account;
    return (hasStatement(account) ? payByDate(account, iso) : iso) <= untilIso;
  };

  let billsMinor = 0;
  let billCount = 0;
  for (const rule of recurring) {
    if (!rule.active || rule.type !== 'expense') continue;
    let due = rule.nextDueDate;
    while (takesMoneyOutBy(rule.accountId, due)) {
      billsMinor += rule.amountMinor;
      billCount += 1;
      const next = advanceDueDate(due, rule.frequency, rule.dueDay);
      if (next <= due) break;
      due = next;
    }
  }

  let upcomingMinor = 0;
  for (const tx of transactions) {
    if (tx.date <= todayIso || tx.type === 'transfer' || !takesMoneyOutBy(tx.accountId, tx.date)) continue;
    if (accountDirection(tx.type) < 0) upcomingMinor += tx.amountMinor;
  }

  const goalsMinor = goals.reduce((sum, g) => sum + (g.accountId ? g.savedMinor : 0), 0);
  return {
    untilIso,
    balanceMinor,
    hasCardDates,
    cardsDueMinor,
    cardsOwedMinor,
    installmentsMinor,
    loansMinor,
    billsMinor,
    billCount,
    upcomingMinor,
    goalsMinor,
    safeMinor:
      balanceMinor -
      cardsDueMinor -
      cardsOwedMinor -
      installmentsMinor -
      loansMinor -
      billsMinor -
      upcomingMinor -
      goalsMinor,
  };
}
