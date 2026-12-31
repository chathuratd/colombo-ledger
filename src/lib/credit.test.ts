import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Account, InstallmentPlan, Transaction } from '../types';
import {
  addMonths,
  cardDueBy,
  computeCredit,
  confirmLoanPayment,
  creditDates,
  creditDue,
  feeIdOf,
  firstPaymentDate,
  interestIdOf,
  lastOnDay,
  laterInstallmentsMinor,
  loanDueBy,
  nextOnDay,
  payByDate,
  paymentsBetween,
  planOfEntry,
  planTotal,
} from './credit';
import { computeAccountBalances, computeNetWorth } from './ledger';
import { parseTransactionsCsv } from './portability';
import { computeSafeToSpend } from './safeToSpend';

const stamp = { createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' };
const account = (id: string, type: Account['type'], openingBalanceMinor: number, more: Partial<Account> = {}): Account => ({
  id, name: id, type, color: 'blue', openingBalanceMinor, archived: false, ...stamp, ...more,
});
let n = 0;
const entry = (type: Transaction['type'], amountMinor: number, accountId: string, date: string, more: Partial<Transaction> = {}): Transaction => ({
  id: `t${++n}`, type, amountMinor, accountId, date, note: '', source: 'manual', ...stamp, ...more,
});
const plan = (more: Partial<InstallmentPlan> = {}): InstallmentPlan => ({
  id: 'p', accountId: 'card', name: 'Phone', amountMinor: 12_000_000, totalMinor: 12_000_000, months: 12, firstDate: '2026-12-18', ...stamp, ...more,
});
const card = (more: Partial<Account> = {}) =>
  account('card', 'card', 0, { creditLimitMinor: 30_000_000, statementDay: 18, dueDay: 5, ...more });
const pay = (amountMinor: number, date: string) => entry('transfer', amountMinor, 'bank', date, { toAccountId: 'card' });

/** 25,000 of ordinary purchases and a 120,000 phone over 12 months. */
const phone = entry('expense', 12_000_000, 'card', '2026-12-05');
const example = [phone, entry('expense', 2_500_000, 'card', '2026-12-10')];
const cardOn = (today: string, transactions = example, plans = [plan({ transactionId: phone.id })], more: Partial<Account> = {}) =>
  computeCredit([card(more)], transactions, plans, today).cards.card;

test('days of the month: short months, year ends, and the day itself', () => {
  assert.deepEqual([addMonths('2027-01-31', 1), addMonths('2026-12-31', 2), addMonths('2027-02-28', 1, 31)], ['2027-02-28', '2027-02-28', '2027-03-31']);
  assert.deepEqual([lastOnDay(18, '2026-12-18'), lastOnDay(18, '2027-01-17'), lastOnDay(31, '2027-02-28'), lastOnDay(31, '2027-03-30')], ['2026-12-18', '2026-12-18', '2027-02-28', '2027-02-28']);
  assert.deepEqual([nextOnDay(5, '2026-12-18'), nextOnDay(18, '2026-12-18'), nextOnDay(31, '2027-01-31')], ['2027-01-05', '2027-01-18', '2027-02-28']);
  // Bought on the statement day: on that statement. A day later: on the next one.
  const days = { statementDay: 18, dueDay: 5 };
  assert.deepEqual([payByDate(days, '2026-12-18'), payByDate(days, '2026-12-19')], ['2027-01-05', '2027-02-05']);
});

test('the example: 155,000 available, 35,000 due, and the rest later', () => {
  const info = cardOn('2026-12-30');
  assert.equal(info.owedMinor, 14_500_000);
  assert.equal(info.availableMinor, 15_500_000);
  assert.equal(info.statement?.date, '2026-12-18');
  assert.equal(info.statement?.dueDate, '2027-01-05');
  assert.equal(info.statement?.dueMinor, 3_500_000);
  assert.equal(info.laterMinor, 11_000_000);
  assert.deepEqual([info.plans[0].paidCount, info.plans[0].leftMinor, info.plans[0].nextDate], [0, 12_000_000, '2027-01-18']);
});

test('before its statement nothing is due, whatever was bought', () => {
  const info = cardOn('2026-12-17');
  assert.equal(info.statement?.dueMinor, 0);
  assert.deepEqual([info.next?.date, info.next?.dueDate, info.next?.soFarMinor], ['2026-12-18', '2027-01-05', 3_500_000]);
  assert.equal(info.next?.laterMinor, 11_000_000);
  assert.equal(info.availableMinor, 15_500_000, 'the whole purchase uses up the limit at once');
});

test('due now, on the next statement and later always add up to what is owed', () => {
  for (const today of ['2026-12-05', '2026-12-17', '2026-12-18', '2026-12-30', '2027-01-04', '2027-06-20', '2027-11-18', '2027-12-30']) {
    for (const payments of [[], [pay(1_000_000, '2026-12-28')], [pay(3_500_000, '2026-12-28'), entry('expense', 700_000, 'card', '2026-12-29')]]) {
      const { owedMinor, statement, next } = cardOn(today, [...example, ...payments]);
      assert.equal((statement?.dueMinor ?? 0) + (next?.soFarMinor ?? 0) + (next?.laterMinor ?? 0), owedMinor, today);
    }
  }
});

test('payments count towards the statement, in parts, in full and beyond', () => {
  const due = (...payments: Transaction[]) => cardOn('2026-12-30', [...example, ...payments]);
  assert.equal(due(pay(1_000_000, '2026-12-28')).statement?.dueMinor, 2_500_000);
  assert.equal(due(pay(3_500_000, '2026-12-28')).statement?.dueMinor, 0);
  assert.equal(due(pay(3_500_000, '2026-12-28')).plans[0].paidCount, 1);
  assert.equal(due(pay(9_999_999, '2026-12-28')).statement?.dueMinor, 0);
  assert.equal(due(pay(3_500_000, '2026-12-31')).statement?.dueMinor, 3_500_000, 'not made yet');
  assert.equal(due(pay(500_000, '2026-12-18')).statement?.amountMinor, 3_000_000, 'on the statement day it is already on it');
  assert.equal(due(entry('income', 200_000, 'card', '2026-12-29')).statement?.dueMinor, 3_300_000, 'a refund');
  const bought = due(entry('expense', 700_000, 'card', '2026-12-29'));
  assert.deepEqual([bought.statement?.dueMinor, bought.next?.soFarMinor], [3_500_000, 1_700_000], 'a purchase after it, plus the second payment');
});

test('3 of 12 paid, 90,000 left, down to the last cent', () => {
  const paid = ['2026-12-20', '2027-01-20', '2027-02-20'].map((d, i) => pay(i === 0 ? 3_500_000 : 1_000_000, d));
  const info = cardOn('2027-03-01', [...example, ...paid]);
  assert.deepEqual([info.plans[0].paidCount, info.plans[0].leftMinor], [3, 9_000_000]);
  assert.deepEqual([info.statement?.dueMinor, info.availableMinor], [0, 21_000_000]);
  // A purchase that doesn't divide evenly still adds up to itself.
  const uneven = entry('expense', 10_000_000, 'card', '2026-12-05');
  let transactions = [uneven]; let total = 0;
  for (const month of ['2026-12', '2027-01', '2027-02', '2027-03']) {
    const due = cardOn(`${month}-20`, transactions, [plan({ transactionId: uneven.id, amountMinor: 10_000_000, totalMinor: 10_000_000, months: 3 })]).statement?.dueMinor ?? 0;
    total += due; if (due) transactions = [...transactions, pay(due, `${month}-21`)];
  }
  assert.equal(total, 10_000_000);
  const done = cardOn('2027-03-20', transactions, [plan({ transactionId: uneven.id, amountMinor: 10_000_000, totalMinor: 10_000_000, months: 3 })]);
  assert.deepEqual([done.owedMinor, done.plans[0].finished, done.plans[0].leftMinor, done.plans[0].nextDate], [0, true, 0, undefined]);
});

test('what isn’t paid moves on to the next statement', () => {
  assert.equal(cardOn('2027-01-10').statement?.daysUntilDue, -5, 'late');
  const next = cardOn('2027-01-19');
  assert.deepEqual([next.statement?.dueMinor, next.statement?.dueDate], [4_500_000, '2027-02-05']);
});

test('the bank’s own figure counts for its statement only', () => {
  const corrected = { statementDate: '2026-12-18', statementMinor: 3_620_000 };
  const info = cardOn('2026-12-30', [...example, pay(620_000, '2026-12-29')], [plan({ transactionId: phone.id })], corrected);
  assert.deepEqual([info.statement?.corrected, info.statement?.amountMinor, info.statement?.workedOutMinor, info.statement?.dueMinor], [true, 3_620_000, 3_500_000, 3_000_000]);
  assert.equal(cardOn('2027-01-18', undefined, undefined, corrected).statement?.corrected, false);
  assert.equal(cardOn('2026-12-30', undefined, undefined, { ...corrected, statementMinor: 0 }).statement?.dueMinor, 0);
});

test('paying a plan off early asks for the rest at once', () => {
  const ended = [plan({ transactionId: phone.id, endedOn: '2026-12-29' })];
  const before = cardOn('2026-12-30', undefined, ended);
  // It goes on the next statement, like anything else bought now, so nothing is left for later.
  assert.deepEqual([before.statement?.dueMinor, before.next?.soFarMinor, before.laterMinor], [3_500_000, 11_000_000, 0]);
  assert.equal(before.plans[0].nextDate, '2027-01-18');
  assert.equal(cardOn('2027-01-18', undefined, ended).statement?.dueMinor, 14_500_000);
});

test('a card without dates has a limit and no more', () => {
  const plain = cardOn('2026-12-30', undefined, undefined, { statementDay: undefined, dueDay: undefined });
  assert.deepEqual([plain.statement, plain.next, plain.availableMinor], [undefined, undefined, 15_500_000]);
  assert.deepEqual([plain.plans[0].paidCount, plain.laterMinor], [1, 11_000_000]);
  assert.equal(cardOn('2026-12-30', undefined, undefined, { creditLimitMinor: undefined }).availableMinor, undefined);
  assert.equal(cardOn('2026-12-30', [pay(500, '2026-12-01')], []).availableMinor, 30_000_500, 'paid too much');
  assert.equal(cardOn('2026-12-30', [entry('expense', 31_000_000, 'card', '2026-12-29')], []).availableMinor, -1_000_000, 'over the limit');
});

const loan = (more: Partial<Account> = {}) =>
  account('car', 'loan', -90_000_000, { paymentMinor: 3_000_000, interestRateBps: 1200, dueDay: 31, nextDueDate: '2026-12-31', finalDueDate: '2029-08-31', ...more });

test('a loan payment pays the interest first, and the date stays on its day', () => {
  const info = computeCredit([loan()], [], [], '2026-12-30').loans.car;
  assert.deepEqual([info.owedMinor, info.interestMinor, info.nextPaymentMinor, info.paymentsLeft, info.daysUntilDue], [90_000_000, 900_000, 3_000_000, 33, 1]);
  const step = confirmLoanPayment(loan(), { amountMinor: 3_000_000, interestMinor: 900_000, fromAccountId: 'bank', date: '2026-12-31', categoryId: 'c' });
  assert.equal(step.account.nextDueDate, '2027-01-31');
  const entries = step.entries.map((e, i) => ({ ...e, id: `e${i}`, source: 'manual' as const, ...stamp }));
  assert.equal(computeCredit([step.account], entries, [], '2027-01-01').loans.car.owedMinor, 87_900_000);
  let current = step.account; const dates = [];
  for (let i = 0; i < 3; i += 1) { current = confirmLoanPayment(current, { amountMinor: 0, interestMinor: 5, fromAccountId: 'bank', date: '2027-01-01' }).account; dates.push(current.nextDueDate); }
  assert.deepEqual(dates, ['2027-02-28', '2027-03-31', '2027-04-30']);
  assert.deepEqual(confirmLoanPayment(loan(), { amountMinor: 0, interestMinor: 0, fromAccountId: 'bank', date: '2027-01-01' }).entries, [], 'already in the ledger');
  const [interest, ...others] = confirmLoanPayment(loan(), { amountMinor: 0, interestMinor: 5, fromAccountId: 'bank', date: '2027-01-01' }).entries;
  assert.deepEqual([interest.type, interest.amountMinor, others.length], ['expense', 5, 0], 'its interest may still be missing');
});

test('the last payment takes what is left and ends the loan', () => {
  const last = loan({ openingBalanceMinor: -1_000_000, finalDueDate: '2026-12-31' });
  const info = computeCredit([last], [], [], '2026-12-30').loans.car;
  assert.deepEqual([info.nextPaymentMinor, info.paymentsLeft], [1_010_000, 1]);
  assert.equal(confirmLoanPayment(last, { amountMinor: 1, interestMinor: 0, fromAccountId: 'b', date: '2026-12-31' }).account.nextDueDate, undefined);
  assert.equal(computeCredit([loan({ openingBalanceMinor: -1_000_000, interestRateBps: undefined })], [], [], '2026-12-30').loans.car.nextPaymentMinor, 1_000_000);
  assert.equal(loanDueBy(info, '2027-06-30'), 1_010_000);
  assert.equal(paymentsBetween('2026-12-31', '2027-02-28'), 3);
});

test('home shows a card from its statement on, and a loan when it is time', () => {
  const at = (today: string) => {
    const credit = computeCredit([card(), loan(), loan({ id: 'old', archived: true })], example, [], today);
    return [creditDue(credit, today), creditDates(credit)].map((list) => list.map((d) => `${d.account.id} ${d.dueDate}`));
  };
  assert.deepEqual(at('2026-12-27'), [['card 2027-01-05'], ['car 2026-12-31', 'card 2027-01-05']]);
  assert.deepEqual(at('2026-12-28')[0], ['car 2026-12-31', 'card 2027-01-05']);
});

test('safe to spend takes off what is due, not everything that is owed', () => {
  const bank = account('bank', 'bank', 50_000_000);
  const safe = (today: string, accounts = [bank, card()], extra: Parameters<typeof computeSafeToSpend>[1] = []) => {
    const plans = [plan({ transactionId: phone.id })];
    const credit = computeCredit(accounts, example, plans, today);
    const net = computeNetWorth(accounts, computeAccountBalances(accounts, example, today), laterInstallmentsMinor(credit));
    return computeSafeToSpend(net.totalMinor, extra, example, [], today, credit);
  };
  // Due on January 5, so December is untouched and January takes off 35,000.
  assert.equal(safe('2026-12-30').safeMinor, 46_500_000);
  assert.equal(safe('2027-01-02').safeMinor, 46_500_000);
  assert.equal(safe('2027-01-02').cardsDueMinor, 3_500_000);
  // Without dates everything owed now is taken off, and the installments that come up this month.
  const undated = [bank, card({ statementDay: undefined, dueDay: undefined })];
  assert.equal(safe('2026-12-30', undated).safeMinor, 46_500_000);
  assert.deepEqual([safe('2027-01-02', undated).installmentsMinor, safe('2027-01-02', undated).safeMinor], [1_000_000, 45_500_000]);
  // With another card that has dates, the one without them comes to the same.
  const mixed = safe('2027-01-02', [bank, undated[1], card({ id: 'other' })]);
  assert.deepEqual([mixed.balanceMinor, mixed.cardsOwedMinor, mixed.installmentsMinor, mixed.safeMinor], [50_000_000, 4_500_000, 0, 45_500_000]);
  // Statement on the 5th, to be paid on the 25th: the one still to come counts as well.
  const early = computeCredit([card({ statementDay: 5, dueDay: 25 })], example, [plan({ transactionId: phone.id, firstDate: '2027-01-05' })], '2027-01-02').cards.card;
  assert.equal(early.statement?.dueMinor, 12_000_000 - 12_000_000);
  assert.equal(cardDueBy(early, '2027-01-31'), 3_500_000);
  // A bill paid with the card waits for the statement; one from the bank doesn't.
  const bill = { id: 'b', title: 'TV', type: 'expense' as const, amountMinor: 100_000, frequency: 'monthly' as const, nextDueDate: '2027-01-10', reminderDaysBefore: 3, active: true, ...stamp };
  assert.equal(safe('2027-01-02', undefined, [{ ...bill, accountId: 'card' }]).billsMinor, 0);
  assert.equal(safe('2027-01-02', undefined, [{ ...bill, accountId: 'bank' }]).billsMinor, 100_000);
  // A loan payment due this month.
  assert.equal(computeSafeToSpend(10_000_000, [], [], [], '2026-12-30', computeCredit([loan()], [], [], '2026-12-30')).safeMinor, 7_000_000);
});

test('a plan’s payments: rounding isn’t interest, and too little is refused', () => {
  const total = (typed: number | undefined, amount = 10_000_000, months = 12) => planTotal(amount, months, typed, 100);
  assert.deepEqual(total(undefined), { ok: true, totalMinor: 10_000_000 });
  assert.deepEqual([total(833_333), total(833_400), total(833_300)], Array(3).fill({ ok: true, totalMinor: 10_000_000 }));
  assert.deepEqual(total(900_000), { ok: true, totalMinor: 10_800_000 });
  assert.equal(total(800_000).ok, false);
});

test('a plan finds its entries, and starts on the first statement after the purchase', () => {
  const plans = [plan({ transactionId: 'buy' })];
  assert.deepEqual(['buy', interestIdOf('p'), feeIdOf('p'), 'else'].map((id) => planOfEntry(plans, id)?.id), ['p', 'p', 'p', undefined]);
  assert.deepEqual([firstPaymentDate(card(), '2026-12-18'), firstPaymentDate(card(), '2026-12-19'), firstPaymentDate(card({ statementDay: undefined }), '2026-12-31')], ['2026-12-18', '2027-01-18', '2027-01-31']);
});

test('installments still to come stay out of the net balance', () => {
  // 50,000 in the bank and a phone for 120,000, with the first 10,000 on the statement.
  const accounts = [account('bank', 'bank', 5_000_000), card()];
  const worth = (today: string, transactions = [phone], plans = [plan({ transactionId: phone.id })]) => {
    const later = laterInstallmentsMinor(computeCredit(accounts, transactions, plans, today));
    return computeNetWorth(accounts, computeAccountBalances(accounts, transactions, today), later);
  };
  const now = worth('2026-12-30');
  assert.deepEqual([now.totalMinor, now.cardsMinor, now.installmentsMinor, now.allOwedMinor], [4_000_000, -1_000_000, -11_000_000, -7_000_000]);
  assert.equal(now.assetsMinor + now.liabilitiesMinor, now.totalMinor);
  // Bought but not on a statement yet, then paid, then the next statement.
  assert.equal(worth('2026-12-10').totalMinor, 5_000_000);
  const paid = [phone, pay(1_000_000, '2027-01-04')];
  assert.deepEqual([worth('2027-01-05', paid).totalMinor, worth('2027-01-20', paid).totalMinor], [4_000_000, 3_000_000]);
  // Dated later: not owed yet, so there is nothing to leave out either.
  assert.deepEqual([worth('2026-12-04').totalMinor, worth('2026-12-04').installmentsMinor], [5_000_000, 0]);
  // Paid off early: all of it is owed at once.
  assert.equal(worth('2026-12-30', [phone], [plan({ transactionId: phone.id, endedOn: '2026-12-29' })]).totalMinor, -7_000_000);
  // Without a plan nothing is left out.
  assert.deepEqual([worth('2026-12-30', [phone], []).totalMinor, worth('2026-12-30', [phone], []).installmentsMinor], [-7_000_000, 0]);
  // More was paid than is on the statement: never more left out than is owed.
  const ahead = worth('2026-12-30', [phone, pay(11_500_000, '2026-12-28')]);
  assert.deepEqual([ahead.totalMinor, ahead.installmentsMinor], [-6_500_000, -500_000]);
});

test('a CSV row without an account never lands on a loan', () => {
  const accounts = [account('lease', 'loan', -100), account('bank', 'bank', 0)];
  const read = (csv: string) => parseTransactionsCsv(csv, accounts, [], [], [], [], 'LKR');
  const rows = read('Date,Type,Amount,Account,Note\n2026-12-01,expense,5,,Tea\n2026-12-01,expense,5,lease,Interest\n').valid;
  assert.deepEqual(rows.map((r) => r.accountId), ['bank', 'lease']);
});
