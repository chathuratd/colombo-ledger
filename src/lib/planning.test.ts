import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Account, Budget, Category, RecurringRule, SavingsGoal, Transaction } from '../types';
import {
  advanceDueDate,
  budgetsInForce,
  classifyRecurringStatus,
  computeBudgetProgress,
  computeBudgetTotals,
  computeGoalProgress,
  dueDayOf,
  getDueRecurringRules,
  planBudgetChange,
} from './planning';
import { computeSafeToSpend } from './safeToSpend';
import {
  computeAccountFlowSummary,
  computeCategoryBreakdown,
  computeMonthComparison,
  computeMonthlySeries,
  computePeriodAverages,
} from './reports';
import { computeOwedSummary } from './owed';
import {
  listUnknownCategories,
  parseAndValidateBackupJson,
  parseTransactionsCsv,
  serializeBackupJson,
  serializeTransactionsCsv,
} from './portability';

const NOW = '2026-12-28T00:00:00.000Z';

const ACCOUNTS: Account[] = [
  { id: 'a1', name: 'Cash Wallet', type: 'cash', color: 'ochre', openingBalanceMinor: 100000, archived: false, createdAt: NOW, updatedAt: NOW },
  { id: 'a2', name: 'Sampath Bank', type: 'bank', color: 'blue', openingBalanceMinor: 500000, archived: false, createdAt: NOW, updatedAt: NOW },
];

const CATEGORIES: Category[] = [
  { id: 'c-food', name: 'Food & Dining', kind: 'expense', isDefault: true, createdAt: NOW },
  { id: 'c-util', name: 'Bills & Utilities', kind: 'expense', isDefault: true, createdAt: NOW },
  { id: 'c-sal', name: 'Salary', kind: 'income', isDefault: true, createdAt: NOW },
];

const TXS: Transaction[] = [
  { id: 't1', type: 'expense', amountMinor: 85000, accountId: 'a1', categoryId: 'c-food', date: '2026-12-10', note: 'Dinner', createdAt: NOW, updatedAt: NOW },
  { id: 't2', type: 'expense', amountMinor: 60000, accountId: 'a2', categoryId: 'c-util', date: '2026-12-12', note: 'Electric', createdAt: NOW, updatedAt: NOW },
  { id: 't3', type: 'income', amountMinor: 200000, accountId: 'a2', categoryId: 'c-sal', date: '2026-12-05', note: 'Salary', createdAt: NOW, updatedAt: NOW },
  { id: 't4', type: 'transfer', amountMinor: 50000, accountId: 'a2', toAccountId: 'a1', date: '2026-12-15', note: 'ATM withdrawal', createdAt: NOW, updatedAt: NOW },
  { id: 't5', type: 'expense', amountMinor: 40000, accountId: 'a1', categoryId: 'c-food', date: '2026-11-10', note: 'Nov dinner', createdAt: NOW, updatedAt: NOW },
  { id: 't6', type: 'income', amountMinor: 180000, accountId: 'a2', categoryId: 'c-sal', date: '2026-11-05', note: 'Nov salary', createdAt: NOW, updatedAt: NOW },
];

describe('planning helpers', () => {
  it('flags near-limit and over-budget categories accurately', () => {
    const budgets: Budget[] = [
      { id: 'b1', categoryId: 'c-food', month: '2026-12', limitMinor: 80000, createdAt: NOW, updatedAt: NOW },
      { id: 'b2', categoryId: 'c-util', month: '2026-12', limitMinor: 70000, createdAt: NOW, updatedAt: NOW },
    ];
    const rows = computeBudgetProgress(budgets, TXS, CATEGORIES, '2026-12');
    assert.equal(rows[0].categoryName, 'Food & Dining');
    assert.equal(rows[0].status, 'over');
    assert.equal(rows[0].remainingMinor, -5000);
    assert.equal(rows[1].categoryName, 'Bills & Utilities');
    assert.equal(rows[1].status, 'near'); // 600 / 700 = 86%
    const totals = computeBudgetTotals(rows);
    assert.equal(totals.overCount, 1);
    assert.equal(totals.nearCount, 1);
    assert.equal(totals.budgetedMinor, 150000);
    assert.equal(totals.spentMinor, 145000);
  });

  it('clamps month-end dates when advancing monthly and yearly recurring rules', () => {
    assert.equal(advanceDueDate('2026-01-31', 'monthly'), '2026-02-28');
    assert.equal(advanceDueDate('2024-01-31', 'monthly'), '2024-02-29');
    assert.equal(advanceDueDate('2024-02-29', 'yearly'), '2025-02-28');
    assert.equal(advanceDueDate('2026-12-28', 'weekly'), '2027-01-04');
  });

  it('returns to the bill’s own day after a short month', () => {
    const walk = (start: string, frequency: 'monthly' | 'yearly', day: number, steps: number) => {
      const dates = [start];
      for (let i = 0; i < steps; i += 1) dates.push(advanceDueDate(dates[i], frequency, day));
      return dates.slice(1);
    };
    assert.deepEqual(walk('2027-01-31', 'monthly', 31, 4), ['2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
    assert.deepEqual(walk('2027-01-30', 'monthly', 30, 2), ['2027-02-28', '2027-03-30']);
    assert.deepEqual(walk('2026-12-31', 'monthly', 31, 1), ['2027-01-31']);
    assert.deepEqual(walk('2024-02-29', 'yearly', 29, 4), ['2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29']);
    assert.equal(advanceDueDate('2026-12-28', 'weekly', 31), '2027-01-04');
    assert.equal(dueDayOf({ frequency: 'monthly', nextDueDate: '2027-02-28', dueDay: 31 }), 31);
    assert.equal(dueDayOf({ frequency: 'monthly', nextDueDate: '2027-02-28' }), 28);
    assert.equal(dueDayOf({ frequency: 'weekly', nextDueDate: '2027-02-28', dueDay: 31 }), undefined);
  });

  it('classifies overdue, due-today, upcoming, and paused recurring bills', () => {
    const base: RecurringRule = {
      id: 'r1',
      title: 'Water',
      type: 'expense',
      amountMinor: 10000,
      accountId: 'a1',
      frequency: 'monthly',
      nextDueDate: '2026-12-26',
      reminderDaysBefore: 3,
      active: true,
      createdAt: NOW,
      updatedAt: NOW,
    };
    assert.equal(classifyRecurringStatus(base, '2026-12-28').status, 'overdue');
    assert.equal(classifyRecurringStatus({ ...base, nextDueDate: '2026-12-28' }, '2026-12-28').status, 'due-today');
    assert.equal(classifyRecurringStatus({ ...base, nextDueDate: '2026-12-30' }, '2026-12-28').status, 'upcoming');
    assert.equal(classifyRecurringStatus({ ...base, nextDueDate: '2027-01-10' }, '2026-12-28').status, 'scheduled');
    assert.equal(classifyRecurringStatus({ ...base, active: false }, '2026-12-28').status, 'paused');

    const due = getDueRecurringRules(
      [
        { ...base, id: 'r-soon', nextDueDate: '2026-12-30' },
        { ...base, id: 'r-later', nextDueDate: '2027-01-15' },
        { ...base, id: 'r-over', nextDueDate: '2026-12-27' },
      ],
      '2026-12-28',
    );
    assert.deepEqual(
      due.map((d) => d.rule.id),
      ['r-over', 'r-soon'],
    );
  });

  it('computes goal progress and required monthly saving', () => {
    const goal: SavingsGoal = {
      id: 'g1',
      name: 'Trip',
      targetMinor: 100000,
      savedMinor: 40000,
      targetDate: '2027-03-28',
      createdAt: NOW,
      updatedAt: NOW,
    };
    const progress = computeGoalProgress(goal, '2026-12-28');
    assert.equal(progress.percent, 40);
    assert.equal(progress.remainingMinor, 60000);
    assert.equal(progress.completed, false);
    assert.equal(progress.monthsRemaining, 3);
    assert.equal(progress.monthlyNeededMinor, 20000);
  });
});

describe('reports helpers', () => {
  it('computes category breakdown and multi-month trend series', () => {
    const breakdown = computeCategoryBreakdown(TXS, CATEGORIES, '2026-12', 'expense');
    assert.equal(breakdown.length, 2);
    assert.equal(breakdown[0].name, 'Food & Dining');
    assert.equal(breakdown[0].amountMinor, 85000);
    assert.equal(breakdown[0].sharePercent, 59);

    const series = computeMonthlySeries(TXS, '2026-12', 3);
    assert.equal(series.length, 3);
    assert.equal(series[0].monthKey, '2026-10');
    assert.equal(series[1].incomeMinor, 180000);
    assert.equal(series[2].expenseMinor, 145000);
    const avg = computePeriodAverages(series);
    assert.equal(avg.totalIncomeMinor, 380000);
    assert.equal(avg.totalExpenseMinor, 185000);
    assert.equal(avg.avgIncomeMinor, 190000); // 2 active months
  });

  it('tracks transfer inflows and outflows in account flow summary', () => {
    const flows = computeAccountFlowSummary(TXS, ACCOUNTS, '2026-12');
    const cash = flows.find((f) => f.accountId === 'a1')!;
    const bank = flows.find((f) => f.accountId === 'a2')!;
    assert.equal(cash.inflowMinor, 50000);
    assert.equal(cash.outflowMinor, 85000);
    assert.equal(bank.inflowMinor, 200000);
    assert.equal(bank.outflowMinor, 110000); // 60k expense + 50k transfer out
  });
});

describe('portability helpers', () => {
  it('round-trips CSV safely and neutralizes formula injection', () => {
    const txsWithFormula: Transaction[] = [
      ...TXS.slice(0, 4),
      {
        id: 'tx-fx',
        type: 'expense',
        amountMinor: 12500,
        accountId: 'a1',
        categoryId: 'c-food',
        date: '2026-12-20',
        note: '=SUM(A1:A2), spicy',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ];
    const csv = serializeTransactionsCsv(txsWithFormula, ACCOUNTS, CATEGORIES, [], [], 'LKR');
    assert.ok(csv.includes('"\'=SUM(A1:A2), spicy"'));

    const parsed = parseTransactionsCsv(csv, ACCOUNTS, CATEGORIES, [], [], [], 'LKR');
    assert.equal(parsed.errors.length, 0);
    assert.equal(parsed.valid.length, 5);
    assert.equal(parsed.valid[4].note, '=SUM(A1:A2), spicy');
    assert.equal(parsed.valid[4].amountMinor, 12500);
  });

  it('reports invalid CSV rows without inventing missing amounts', () => {
    const badCsv = [
      'date,type,amount,account,to_account,category,note',
      '2026-12-28,expense,,Cash Wallet,,Food & Dining,No amount',
      'bad-date,expense,100,Cash Wallet,,Food & Dining,Bad date',
      '2026-12-28,transfer,200,Cash Wallet,Cash Wallet,,Same account',
    ].join('\n');
    const parsed = parseTransactionsCsv(badCsv, ACCOUNTS, CATEGORIES, [], [], [], 'LKR');
    assert.equal(parsed.valid.length, 0);
    assert.equal(parsed.errors.length, 3);
  });

  it('validates JSON backup files strictly before restore', () => {
    const json = serializeBackupJson({
      institutions: [],
      accounts: ACCOUNTS,
      categories: CATEGORIES,
      transactions: TXS,
      budgets: [],
      recurring: [],
      goals: [],
      people: [],
      investments: [],
      investmentValues: [],
      installmentPlans: [],
      settings: { id: 'app', currency: 'LKR', theme: 'dark', seeded: true },
    });
    const ok = parseAndValidateBackupJson(json);
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.backup.data.transactions.length, 6);
      assert.equal(ok.backup.data.settings.theme, 'dark');
    }

    const bad = parseAndValidateBackupJson('{"app":"other","data":{}}');
    assert.equal(bad.ok, false);

    const badFloat = parseAndValidateBackupJson(
      json.replace('"amountMinor": 85000', '"amountMinor": 85.5'),
    );
    assert.equal(badFloat.ok, false);
  });
});

describe('budgets that carry over', () => {
  const row = (month: string, limitMinor: number, categoryId = 'c-food'): Budget => ({
    id: `${categoryId}-${month}`, categoryId, month, limitMinor, createdAt: NOW, updatedAt: NOW,
  });
  const limits = (budgets: Budget[], months: string[]) =>
    months.map((m) => budgetsInForce(budgets, m).find((b) => b.categoryId === 'c-food')?.limitMinor ?? 0);
  const MONTHS = ['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-06'];
  let nextId = 0;
  const apply = (budgets: Budget[], change: Omit<Parameters<typeof planBudgetChange>[1], 'categoryId'>) => {
    const { put, removeIds } = planBudgetChange(budgets, { categoryId: 'c-food', ...change }, () => `new-${(nextId += 1)}`, NOW);
    const ids = new Set(put.map((b) => b.id));
    return [...budgets.filter((b) => !removeIds.includes(b.id) && !ids.has(b.id)), ...put];
  };

  it('holds a limit until the next one, and 0 ends it', () => {
    const budgets = [row('2026-10', 100), row('2026-12', 150), row('2027-06', 0), row('2026-10', 7, 'c-util')];
    assert.deepEqual(limits(budgets, MONTHS), [0, 100, 100, 150, 150, 0]);
    assert.equal(budgetsInForce(budgets, '2026-11').length, 2);
    assert.equal(computeBudgetProgress([row('2026-10', 100000)], TXS, CATEGORIES, '2026-12')[0].percent, 85);
  });

  it('changes from a month on, without touching earlier months', () => {
    const start = [row('2026-10', 100)];
    assert.deepEqual(limits(apply(start, { month: '2026-12', limitMinor: 200, onlyThisMonth: false }), MONTHS), [0, 100, 100, 200, 200, 200]);
    assert.deepEqual(limits(apply(start, { month: '2026-12', limitMinor: 0, onlyThisMonth: false }), MONTHS), [0, 100, 100, 0, 0, 0]);
  });

  it('changes one month only', () => {
    const start = [row('2026-10', 100)];
    const changed = apply(start, { month: '2026-12', limitMinor: 200, onlyThisMonth: true });
    assert.deepEqual(limits(changed, MONTHS), [0, 100, 100, 200, 100, 100]);
    assert.deepEqual(limits(apply(changed, { month: '2026-12', limitMinor: 300, onlyThisMonth: true }), MONTHS), [0, 100, 100, 300, 100, 100]);
    assert.deepEqual(limits(apply([], { month: '2026-12', limitMinor: 50, onlyThisMonth: true }), MONTHS), [0, 0, 0, 50, 0, 0]);
    const removed = apply([], { month: '2026-12', limitMinor: 50, onlyThisMonth: false });
    assert.deepEqual(apply(removed, { month: '2026-12', limitMinor: 0, onlyThisMonth: false }), []);
    // Ended for good, also after a one-month change has left a row for the month after.
    assert.deepEqual(limits(apply(changed, { month: '2026-12', limitMinor: 0, onlyThisMonth: false }), MONTHS), [0, 100, 100, 0, 0, 0]);
    const once = apply([], { month: '2026-12', limitMinor: 50, onlyThisMonth: true });
    assert.deepEqual(apply(once, { month: '2026-12', limitMinor: 0, onlyThisMonth: false }), []);
  });

  it('never makes two rows for one month', () => {
    let budgets = [row('2026-10', 100)];
    for (const onlyThisMonth of [true, false, true]) {
      for (const month of ['2026-10', '2026-11', '2026-12']) budgets = apply(budgets, { month, limitMinor: 5, onlyThisMonth });
    }
    assert.equal(new Set(budgets.map((b) => b.month)).size, budgets.length);
  });
});

describe('safe to spend', () => {
  const bill = (patch: Partial<RecurringRule>): RecurringRule => ({
    id: 'r', title: 'Bill', type: 'expense', amountMinor: 1000, accountId: 'a1', frequency: 'monthly',
    nextDueDate: '2026-12-20', reminderDaysBefore: 3, active: true, createdAt: NOW, updatedAt: NOW, ...patch,
  });
  const goal = (accountId?: string): SavingsGoal => ({
    id: 'g', name: 'G', targetMinor: 9000, savedMinor: 700, accountId, createdAt: NOW, updatedAt: NOW,
  });
  const tx = (patch: Partial<Transaction>): Transaction => ({ ...TXS[0], amountMinor: 30, ...patch });

  it('takes off bills due this month, later entries and goal savings kept in an account', () => {
    const safe = computeSafeToSpend(
      100000,
      [
        bill({}),
        bill({ frequency: 'weekly', nextDueDate: '2026-12-15', amountMinor: 10 }), // 15, 22, 29
        bill({ nextDueDate: '2027-01-01' }),
        bill({ active: false }),
        bill({ type: 'income' }),
        bill({ type: 'transfer', toAccountId: 'a2' }),
      ],
      [
        tx({ date: '2026-12-10' }),
        tx({ date: '2026-12-31' }),
        tx({ date: '2026-12-30', type: 'gave', personId: 'p' }),
        tx({ date: '2026-12-30', type: 'income', amountMinor: 5000 }),
        tx({ date: '2027-01-01' }),
      ],
      [goal('a2'), goal()],
      '2026-12-13',
    );
    assert.equal(safe.untilIso, '2026-12-31');
    assert.deepEqual([safe.billsMinor, safe.billCount], [1030, 4]);
    assert.equal(safe.upcomingMinor, 60);
    assert.equal(safe.goalsMinor, 700);
    assert.equal(safe.safeMinor, 100000 - 1030 - 60 - 700);
  });

  it('counts an overdue monthly bill for each month it was missed', () => {
    const safe = computeSafeToSpend(0, [bill({ nextDueDate: '2026-10-31', dueDay: 31 })], [], [], '2026-12-28');
    assert.deepEqual([safe.billCount, safe.safeMinor], [3, -3000]);
  });
});

describe('money owed', () => {
  const person = (id: string, openingBalanceMinor = 0) => ({ id, name: id, openingBalanceMinor, createdAt: NOW, updatedAt: NOW });
  const move = (id: string, type: 'gave' | 'got', personId: string, amountMinor: number, date = '2026-12-20'): Transaction => ({
    id, type, amountMinor, accountId: 'a1', personId, date, note: '', createdAt: NOW, updatedAt: NOW,
  });

  it('nets what was given and got, and splits it into who owes whom', () => {
    const txs = [
      move('1', 'gave', 'Nimal', 5000),
      move('2', 'got', 'Nimal', 2000),
      move('3', 'got', 'Ayesha', 900),
      move('4', 'gave', 'Ruwan', 100),
      move('5', 'got', 'Nimal', 3000, '2027-01-05'),
    ];
    const summary = computeOwedSummary([person('Nimal'), person('Ayesha', -100), person('Ruwan', -100), person('Zed')], txs, '2026-12-28');
    assert.deepEqual(summary.open.map((r) => [r.person.name, r.balanceMinor]), [['Nimal', 3000], ['Ayesha', -1000]]);
    assert.deepEqual(summary.settled.map((r) => r.person.name), ['Ruwan', 'Zed']);
    assert.deepEqual([summary.owedToYouMinor, summary.youOweMinor], [3000, 1000]);
    assert.equal(summary.open[0].entryCount, 3);
    assert.equal(summary.open[0].lastDate, '2026-12-20');
  });

  it('is not income or spending, but does move the account', () => {
    const txs = [move('1', 'gave', 'n', 5000), move('2', 'got', 'n', 2000)];
    const [point] = computeMonthlySeries(txs, '2026-12', 1);
    assert.deepEqual([point.incomeMinor, point.expenseMinor], [0, 0]);
    const cash = computeAccountFlowSummary(txs, ACCOUNTS, '2026-12')[0];
    assert.deepEqual([cash.inflowMinor, cash.outflowMinor], [2000, 5000]);
  });
});

describe('comparing with last month', () => {
  it('compares a running month up to the same day, and a finished one in full', () => {
    const early = computeMonthComparison(TXS, '2026-12', 'expense', '2026-12-10');
    assert.deepEqual([early.throughDay, early.totalMinor, early.previousTotalMinor], [10, 85000, 40000]);
    assert.equal(early.changeByCategory.get('c-food'), 45000);
    assert.equal(early.changeByCategory.has('c-util'), false);
    const done = computeMonthComparison(TXS, '2026-12', 'expense', '2027-02-01');
    assert.deepEqual([done.throughDay, done.totalMinor, done.previousTotalMinor], [null, 145000, 40000]);
    assert.equal(computeMonthComparison(TXS, '2026-11', 'expense', '2027-02-01').hasPrevious, false);
  });
});

describe('safer CSV import', () => {
  const PEOPLE = [{ id: 'p1', name: 'Nimal', openingBalanceMinor: 0, createdAt: NOW, updatedAt: NOW }];
  const OWED: Transaction = { id: 'o1', type: 'gave', amountMinor: 500, accountId: 'a1', personId: 'p1', date: '2026-12-20', note: 'Tickets', createdAt: NOW, updatedAt: NOW };
  const read = (csv: string, transactions: Transaction[] = []) =>
    parseTransactionsCsv(csv, ACCOUNTS, CATEGORIES, PEOPLE, [], transactions, 'LKR');

  it('recognises its own export, and only as many times as it is in the ledger', () => {
    const all = [...TXS, OWED];
    const csv = serializeTransactionsCsv(all, ACCOUNTS, CATEGORIES, PEOPLE, [], 'LKR');
    assert.ok(read(csv, all).valid.every((v) => v.isDuplicate));
    assert.ok(read(csv).valid.every((v) => !v.isDuplicate));
    const lines = csv.split('\r\n');
    const twice = read([lines[0], lines[1], lines[1]].join('\n'), all);
    assert.deepEqual(twice.valid.map((v) => v.isDuplicate), [true, false]);
  });

  it('asks about unknown and blank categories instead of guessing', () => {
    const { valid, errors } = read([
      'date,type,amount,account,category',
      '2026-12-01,expense,10,Cash Wallet,Dentist',
      '2026-12-02,expense,20,Cash Wallet,dentist ',
      '2026-12-03,expense,30,Cash Wallet,',
      '2026-12-04,expense,40,Cash Wallet,food & dining',
      '2026-12-05,income,50,Cash Wallet,Dentist',
    ].join('\n'));
    assert.equal(errors.length, 0);
    assert.deepEqual(valid.map((v) => v.categoryId), [undefined, undefined, undefined, 'c-food', undefined]);
    assert.deepEqual(
      listUnknownCategories(valid).map((u) => [u.kind, u.name, u.count]),
      [['expense', '', 1], ['expense', 'Dentist', 2], ['income', 'Dentist', 1]],
    );
  });

  it('reads money owed rows, new people included, and refuses impossible dates', () => {
    const { valid, errors } = read([
      'date,type,amount,account,person,note',
      '2026-12-01,gave,10,Cash Wallet,nimal,',
      '2026-12-01,got,10,Cash Wallet,Kamal,',
      '2026-12-01,got,10,Cash Wallet,,',
      '2026-02-31,expense,10,Cash Wallet,,',
      '2026-12-01,constructor,10,Cash Wallet,,',
    ].join('\n'));
    assert.deepEqual(valid.map((v) => [v.personId, v.personName]), [['p1', 'nimal'], [undefined, 'Kamal']]);
    assert.deepEqual(errors.map((e) => e.rowNumber), [4, 5, 6]);
  });
});

describe('backups from before money owed', () => {
  it('still open, with nobody in them and no account archived', () => {
    const { people: _people, ...data } = { accounts: ACCOUNTS.map(({ archived: _archived, ...a }) => a), categories: CATEGORIES, transactions: TXS, budgets: [], recurring: [], goals: [], people: [], settings: { currency: 'LKR', theme: 'light' } };
    const old = parseAndValidateBackupJson(JSON.stringify({ app: 'colombo-ledger', version: 2, data }));
    assert.ok(old.ok);
    assert.deepEqual(old.backup.data.people, []);
    assert.ok(old.backup.data.accounts.every((a) => a.archived === false));
  });
});
