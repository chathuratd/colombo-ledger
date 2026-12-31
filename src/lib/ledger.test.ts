import test from 'node:test';
import assert from 'node:assert/strict';
import { formatMinor, minorToInputString, parseMoneyToMinor } from './money';
import {
  computeAccountBalances,
  computeMonthlySummary,
  computeNetWorth,
  filterAndSortTransactions,
  groupTransactionsByDay,
  validateAccountDraft,
  validateTransactionDraft,
} from './ledger';
import { creditDraftOf } from './creditDraft';
import type { Account, Category, Transaction } from '../types';

test('parseMoneyToMinor parses valid LKR values into exact integer cents', () => {
  assert.deepEqual(parseMoneyToMinor('450', 'LKR'), { ok: true, minor: 45000 });
  assert.deepEqual(parseMoneyToMinor('3,500.50', 'LKR'), { ok: true, minor: 350050 });
  assert.deepEqual(parseMoneyToMinor('12 000.5', 'LKR'), { ok: true, minor: 1200050 });
  assert.deepEqual(parseMoneyToMinor('0.01', 'LKR'), { ok: true, minor: 1 });
  assert.deepEqual(parseMoneyToMinor('-125.25', 'LKR', { allowNegative: true }), {
    ok: true,
    minor: -12525,
  });
});

test('parseMoneyToMinor rejects empty, invalid, zero, and over-precise inputs', () => {
  assert.equal(parseMoneyToMinor('', 'LKR').ok, false);
  assert.equal(parseMoneyToMinor('0', 'LKR').ok, false);
  assert.equal(parseMoneyToMinor('-50', 'LKR').ok, false);
  assert.equal(parseMoneyToMinor('10.123', 'LKR').ok, false);
  assert.equal(parseMoneyToMinor('10.5', 'JPY').ok, false);
  assert.deepEqual(parseMoneyToMinor('500', 'JPY'), { ok: true, minor: 500 });
  assert.deepEqual(parseMoneyToMinor('0', 'LKR', { allowZero: true }), { ok: true, minor: 0 });
});

test('formatMinor and minorToInputString stay aligned with minor units', () => {
  assert.equal(formatMinor(350000, 'LKR'), 'LKR 3,500.00');
  assert.equal(formatMinor(-45000, 'LKR'), '−LKR 450.00');
  assert.equal(formatMinor(200000, 'LKR', { showSign: true }), '+LKR 2,000.00');
  assert.equal(formatMinor(1200, 'JPY'), 'JPY 1,200');
  assert.equal(minorToInputString(350050, 'LKR'), '3500.50');
  assert.equal(minorToInputString(350000, 'LKR'), '3500');
});

const accounts: Account[] = [
  { id: 'cash', name: 'Cash', type: 'cash', color: 'ochre', openingBalanceMinor: 100000, archived: false, createdAt: '', updatedAt: '' },
  { id: 'bank', name: 'Bank', type: 'bank', color: 'blue', openingBalanceMinor: 500000, archived: false, createdAt: '', updatedAt: '' },
  { id: 'card', name: 'Card', type: 'card', color: 'clay', openingBalanceMinor: -50000, archived: false, createdAt: '', updatedAt: '' },
];

const categories: Category[] = [
  { id: 'food', name: 'Food', kind: 'expense', isDefault: true, createdAt: '' },
  { id: 'salary', name: 'Salary', kind: 'income', isDefault: true, createdAt: '' },
];

const transactions: Transaction[] = [
  {
    id: 't1',
    type: 'expense',
    amountMinor: 45000,
    accountId: 'cash',
    categoryId: 'food',
    date: '2026-12-28',
    note: 'Tuk & lunch',
    createdAt: '2026-12-28T08:00:00Z',
    updatedAt: '2026-12-28T08:00:00Z',
  },
  {
    id: 't2',
    type: 'income',
    amountMinor: 200000,
    accountId: 'bank',
    categoryId: 'salary',
    date: '2026-12-27',
    note: 'Bonus',
    createdAt: '2026-12-27T09:00:00Z',
    updatedAt: '2026-12-27T09:00:00Z',
  },
  {
    id: 't3',
    type: 'transfer',
    amountMinor: 100000,
    accountId: 'bank',
    toAccountId: 'cash',
    date: '2026-12-28',
    note: 'ATM withdrawal',
    createdAt: '2026-12-28T07:00:00Z',
    updatedAt: '2026-12-28T07:00:00Z',
  },
  {
    id: 't4',
    type: 'expense',
    amountMinor: 30000,
    accountId: 'bank',
    categoryId: 'food',
    date: '2026-11-30',
    note: 'November dinner',
    createdAt: '2026-11-30T19:00:00Z',
    updatedAt: '2026-11-30T19:00:00Z',
  },
];

test('computeAccountBalances and computeNetWorth handle transfers accurately', () => {
  const balances = computeAccountBalances(accounts, transactions, '2026-12-28');
  // cash: 1000 - 450 + 1000 = 1550
  assert.equal(balances.cash, 155000);
  // bank: 5000 + 2000 - 1000 - 300 = 5700
  assert.equal(balances.bank, 570000);
  // card: -500
  assert.equal(balances.card, -50000);

  const net = computeNetWorth(accounts, balances);
  assert.equal(net.assetsMinor, 725000);
  assert.equal(net.liabilitiesMinor, -50000);
  assert.equal(net.cardsMinor, -50000);
  assert.equal(net.totalMinor, 675000);
});

test('computeMonthlySummary excludes transfers and other months', () => {
  const summary = computeMonthlySummary(transactions, '2026-12');
  assert.equal(summary.incomeMinor, 200000);
  assert.equal(summary.expenseMinor, 45000);
  assert.equal(summary.netMinor, 155000);
  assert.equal(summary.transactionCount, 3);
});

test('filterAndSortTransactions and groupTransactionsByDay work as expected', () => {
  const accountMap = Object.fromEntries(accounts.map((a) => [a.id, a]));
  const categoryMap = Object.fromEntries(categories.map((c) => [c.id, c]));

  const filtered = filterAndSortTransactions(
    transactions,
    {
      query: 'atm',
      type: 'all',
      accountId: 'cash',
      categoryId: 'all',
      personId: 'all', investmentId: 'all',
      month: '2026-12',
      sort: 'date-desc',
    },
    accountMap,
    categoryMap,
    {},
    'LKR',
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 't3');

  const byAmount = filterAndSortTransactions(
    transactions,
    { query: '', type: 'all', accountId: 'all', categoryId: 'all', personId: 'all', investmentId: 'all', month: 'all', sort: 'amount-desc' },
    accountMap,
    categoryMap,
    {},
    'LKR',
  );
  assert.deepEqual(
    byAmount.map((t) => t.id),
    ['t2', 't3', 't1', 't4'],
  );

  const groups = groupTransactionsByDay(
    filterAndSortTransactions(
      transactions,
      { query: '', type: 'all', accountId: 'all', categoryId: 'all', personId: 'all', investmentId: 'all', month: '2026-12', sort: 'date-desc' },
      accountMap,
      categoryMap,
      {},
      'LKR',
    ),
  );
  assert.equal(groups.length, 2);
  assert.equal(groups[0].date, '2026-12-28');
  assert.equal(groups[0].netMinor, -45000);
});

test('validateTransactionDraft prevents missing amounts and same-account transfers', () => {
  const accIds = new Set(['cash', 'bank']);
  const catIds = new Set(['food']);

  const badTransfer = validateTransactionDraft(
    {
      type: 'transfer',
      amountInput: '',
      accountId: 'cash',
      toAccountId: 'cash',
      categoryId: '',
      personId: '', investmentId: '', unitsInput: '', priceInput: '',
      date: '2026-12-28',
      note: '',
    },
    'LKR',
    accIds,
    catIds,
    new Set(['nimal']),
  );
  assert.ok(badTransfer.errors.amount);
  assert.ok(badTransfer.errors.toAccount);

  const validExpense = validateTransactionDraft(
    {
      type: 'expense',
      amountInput: '850',
      accountId: 'cash',
      toAccountId: '',
      categoryId: 'food',
      personId: '', investmentId: '', unitsInput: '', priceInput: '',
      date: '2026-12-28',
      note: 'Lunch',
    },
    'LKR',
    accIds,
    catIds,
    new Set(['nimal']),
  );
  assert.deepEqual(validExpense.errors, {});
  assert.equal(validExpense.amountMinor, 85000);

  const badAcc = validateAccountDraft(
    { name: '   ', type: 'bank', color: 'blue', openingBalanceInput: 'abc', institutionId: '', note: '', credit: creditDraftOf(undefined, 'LKR') },
    'LKR',
  );
  assert.ok(badAcc.errors.name);
  assert.ok(badAcc.errors.openingBalance);
});

test('entries dated later do not count toward today’s balance', () => {
  const later: Transaction = { ...transactions[0], id: 'later', date: '2027-06-01', amountMinor: 100 };
  const today = computeAccountBalances(accounts, [...transactions, later], '2026-12-28');
  assert.equal(today.cash, 155000);
  const june = computeAccountBalances(accounts, [...transactions, later], '2027-06-01');
  assert.equal(june.cash, 154900);
});

test('search finds whole amounts, and still finds words', () => {
  const amounts = [85000, 85050, 850000, 185000, 350050].map((amountMinor, i) => ({
    ...transactions[0],
    id: String(amountMinor),
    amountMinor,
    note: i === 3 ? 'Paid the 850 bill' : '',
  }));
  const search = (query: string) =>
    filterAndSortTransactions(
      amounts,
      { query, type: 'all', accountId: 'all', categoryId: 'all', personId: 'all', investmentId: 'all', month: 'all', sort: 'amount-asc' },
      {},
      {},
      {},
      'LKR',
    ).map((t) => t.id);
  assert.deepEqual(search('850'), ['85000', '85050', '185000']);
  assert.deepEqual(search('850.5'), ['85050']);
  assert.deepEqual(search('3,500'), ['350050']);
  assert.deepEqual(search('3500.50'), ['350050']);
  assert.deepEqual(search('50'), ['185000'], 'only the note with 50 in it');
  assert.deepEqual(search('.'), []);
});

test('money owed entries need a person instead of a category', () => {
  const draft = { type: 'gave' as const, amountInput: '5', accountId: 'cash', toAccountId: '', categoryId: '', personId: '', investmentId: '', unitsInput: '', priceInput: '', date: '2026-12-28', note: '' };
  const check = (patch: object) =>
    validateTransactionDraft({ ...draft, ...patch }, 'LKR', new Set(['cash']), new Set(), new Set(['nimal'])).errors;
  assert.ok(check({}).person);
  assert.deepEqual(check({ personId: 'nimal' }), {});
  assert.ok(check({ personId: 'nimal', date: '2026-02-31' }).date);
});
