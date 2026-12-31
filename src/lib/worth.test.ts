import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Account, Investment, InvestmentValue, SavingsGoal, Transaction, TransactionType } from '../types';
import { computePortfolio } from './investments';
import { computeAccountBalances, computeNetWorth } from './ledger';
import { goalPlaceProblem, withFollowedAmounts } from './planning';
import { computeWorthSeries, withLatestValues } from './worth';

const at = (date: string) => new Date(`${date}T12:00:00`).toISOString();

const account = (id: string, openingBalanceMinor: number, created = '2026-01-10'): Account => ({
  id, name: id, type: 'bank', color: 'blue', openingBalanceMinor, archived: false,
  createdAt: at(created), updatedAt: at(created),
});
const investment = (id: string, patch: Partial<Investment> = {}): Investment => ({
  id, name: id, kind: 'unit_trust', openingUnitsE4: 0, openingCostMinor: 0, gainMinor: 0,
  createdAt: at('2026-01-10'), updatedAt: at('2026-01-10'), ...patch,
});
let next = 0;
const entry = (type: TransactionType, date: string, amountMinor: number, patch: Partial<Transaction> = {}): Transaction => ({
  id: `t${(next += 1)}`, type, date, amountMinor, accountId: 'bank', note: '', source: 'manual',
  createdAt: at(date), updatedAt: at(date), ...patch,
} as Transaction);
const value = (investmentId: string, date: string, unitPriceE4?: number, gainMinor = 0): InvestmentValue => ({
  id: `${investmentId}:${date}`, investmentId, date, unitPriceE4, gainMinor,
});

const series = (patch: Partial<Parameters<typeof computeWorthSeries>[0]>) =>
  computeWorthSeries({
    accounts: [account('bank', 100_000)], investments: [], values: [], transactions: [], installmentPlans: [],
    currency: 'LKR', endMonthKey: '2026-04', monthCount: 6, todayIso: '2026-04-15', ...patch,
  });

describe('Total worth over time', () => {
  it('starts with the first month there is anything from and never shows a later month', () => {
    assert.deepEqual(series({}).map((p) => p.monthKey), ['2026-01', '2026-02', '2026-03', '2026-04']);
    assert.deepEqual(series({ endMonthKey: '2026-09' }).at(-1)?.monthKey, '2026-04');
    assert.deepEqual(series({ endMonthKey: '2025-06' }), []);
  });

  it('keeps installments still to come out of the net balance, and in the total', () => {
    const card: Account = { ...account('card', 0), type: 'card', statementDay: 18, dueDay: 5 };
    const phone = entry('expense', '2026-02-10', 12_000, { accountId: 'card' });
    const plan = {
      id: 'p', accountId: 'card', transactionId: phone.id, name: 'Phone', amountMinor: 12_000, totalMinor: 12_000,
      months: 12, firstDate: '2026-02-18', createdAt: at('2026-02-10'), updatedAt: at('2026-02-10'),
    };
    const points = series({
      accounts: [account('bank', 100_000), card],
      // March's payment covers February's statement.
      transactions: [phone, entry('transfer', '2026-03-04', 1_000, { toAccountId: 'card' })],
      installmentPlans: [plan],
    });
    assert.deepEqual(points.map((p) => p.accountsMinor), [100_000, 99_000, 98_000, 98_000]);
    assert.deepEqual(points.map((p) => p.installmentsMinor), [0, -11_000, -10_000, -10_000]);
    assert.deepEqual(points.map((p) => p.totalMinor), [100_000, 88_000, 88_000, 88_000]);
    points.forEach((p) => assert.equal(p.totalMinor, p.accountsMinor + p.investmentsMinor + p.loansMinor + p.installmentsMinor));
    // All of it is spending in the month it was bought, and none of it after that.
    assert.deepEqual(points.map((p) => p.change.totalMinor), [0, -12_000, 0, 0]);
  });

  it('takes off what is owed on a loan, and counts only its interest as spending', () => {
    const loan: Account = { ...account('lease', -500_000), type: 'loan' };
    const points = series({
      accounts: [account('bank', 100_000), loan],
      transactions: [
        entry('transfer', '2026-02-10', 30_000, { toAccountId: 'lease' }),
        entry('expense', '2026-02-10', 5_000, { accountId: 'lease' }),
      ],
    });
    assert.deepEqual(points.map((p) => p.accountsMinor), [100_000, 70_000, 70_000, 70_000]);
    assert.deepEqual(points.map((p) => p.loansMinor), [-500_000, -475_000, -475_000, -475_000]);
    assert.deepEqual(points.map((p) => p.totalMinor), [-400_000, -405_000, -405_000, -405_000]);
    assert.equal(points[1].change.leftOverMinor, -5_000);
  });

  it('counts entries in the month they happened, and none dated later than today', () => {
    const points = series({
      transactions: [
        entry('income', '2026-02-28', 50_000),
        entry('expense', '2026-03-01', 20_000),
        entry('expense', '2026-04-20', 70_000),
      ],
    });
    assert.deepEqual(points.map((p) => p.totalMinor), [100_000, 150_000, 130_000, 130_000]);
    assert.deepEqual(points.map((p) => p.change.leftOverMinor), [0, 50_000, -20_000, 0]);
  });

  it('uses the price known at the end of each month, and today’s for this one', () => {
    const fund = investment('fund', { unitPriceE4: 300_000, valuedOn: '2026-04-10' });
    const points = series({
      investments: [fund],
      values: [value('fund', '2026-02-20', 200_000), value('fund', '2026-03-31', 250_000), value('fund', '2026-04-10', 300_000)],
      // 10 units for 180.00
      transactions: [entry('buy', '2026-02-05', 18_000, { investmentId: 'fund', unitsE4: 100_000 })],
    });
    assert.deepEqual(points.map((p) => p.investmentsMinor), [0, 20_000, 25_000, 30_000]);
    assert.deepEqual(points.map((p) => p.accountsMinor), [100_000, 82_000, 82_000, 82_000]);
    assert.deepEqual(points.map((p) => p.change.investmentsMinor), [0, 2_000, 5_000, 5_000]);
  });

  it('falls back to the price paid when no price was entered by then', () => {
    const fund = investment('fund', { unitPriceE4: 300_000, valuedOn: '2026-04-10' });
    const points = series({
      investments: [fund],
      values: [value('fund', '2026-04-10', 300_000)],
      transactions: [
        entry('buy', '2026-02-05', 18_000, { investmentId: 'fund', unitsE4: 100_000 }),
        entry('buy', '2026-03-05', 22_000, { investmentId: 'fund', unitsE4: 100_000 }),
      ],
    });
    // 10 units at 18.00, then 20 at the 22.00 paid that month, then 20 at 30.00.
    assert.deepEqual(points.map((p) => p.investmentsMinor), [0, 18_000, 44_000, 60_000]);
  });

  it('does not show a gain that was there when the investment was added as made that month', () => {
    const fund = investment('fund', {
      openingUnitsE4: 1_000_000, openingCostMinor: 100_000, unitPriceE4: 150_000, valuedOn: '2026-04-10',
      createdAt: at('2026-03-05'),
    });
    const points = series({
      investments: [fund],
      values: [value('fund', '2026-03-05', 140_000), value('fund', '2026-04-10', 150_000)],
    });
    assert.deepEqual(points.map((p) => p.investmentsMinor), [140_000, 140_000, 140_000, 150_000]);
    assert.equal(points[2].change.investmentsMinor, 0);
    assert.equal(points[3].change.investmentsMinor, 10_000);
  });

  it('always adds up: every change is explained by its three parts', () => {
    const points = series({
      accounts: [account('bank', 500_000), account('cash', 20_000)],
      investments: [
        investment('fund', { openingUnitsE4: 100_000, openingCostMinor: 9_000, unitPriceE4: 110_000, valuedOn: '2026-04-01' }),
        investment('other', { kind: 'other', openingCostMinor: 40_000, gainMinor: 3_000, valuedOn: '2026-03-20' }),
      ],
      values: [value('fund', '2026-02-11', 95_000), value('fund', '2026-04-01', 110_000), value('other', '2026-02-01', undefined, -1_000), value('other', '2026-03-20', undefined, 3_000)],
      transactions: [
        entry('income', '2026-01-25', 90_000),
        entry('expense', '2026-02-03', 30_000),
        entry('transfer', '2026-02-04', 10_000, { toAccountId: 'cash' }),
        entry('gave', '2026-02-06', 15_000),
        entry('got', '2026-03-06', 5_000),
        entry('buy', '2026-02-10', 20_000, { investmentId: 'fund', unitsE4: 200_000 }),
        entry('sell', '2026-03-12', 12_000, { investmentId: 'fund', unitsE4: 100_000 }),
        entry('buy', '2026-03-14', 7_000, { investmentId: 'other' }),
        entry('income', '2026-04-02', 1_500, { investmentId: 'fund' }),
      ],
    });
    points.forEach(({ change }) =>
      assert.equal(change.totalMinor, change.leftOverMinor + change.owedMinor + change.investmentsMinor),
    );
    points.slice(1).forEach((p, i) => assert.equal(p.change.totalMinor, p.totalMinor - points[i].totalMinor));
    assert.equal(points[1].change.owedMinor, -15_000);
  });

  it('shows the same as Home for today', () => {
    const accounts = [account('bank', 500_000)];
    const investments = [investment('fund', { openingUnitsE4: 123_456, openingCostMinor: 9_000, unitPriceE4: 110_077, valuedOn: '2026-04-01' })];
    const transactions = [entry('buy', '2026-04-10', 20_000, { investmentId: 'fund', unitsE4: 200_000 })];
    const last = series({ accounts, investments, transactions }).at(-1)!;
    assert.equal(last.investmentsMinor, computePortfolio(investments, transactions, 'LKR', '2026-04-15').valueMinor);
    assert.equal(
      last.accountsMinor,
      computeNetWorth(accounts, computeAccountBalances(accounts, transactions, '2026-04-15')).totalMinor,
    );
  });
});

describe('Keeping prices over time, like the database', () => {
  const fund = investment('fund', { unitPriceE4: 200_000, valuedOn: '2026-03-01' });
  const saved = [value('fund', '2026-02-01', 180_000), value('fund', '2026-03-01', 200_000)];

  it('changes nothing when nothing changed', () => {
    assert.equal(withLatestValues(saved, [fund]), saved);
    assert.equal(withLatestValues([], [investment('new')]).length, 0);
  });
  it('adds a new day, and replaces the price of the same day', () => {
    const later = withLatestValues(saved, [{ ...fund, unitPriceE4: 210_000, valuedOn: '2026-03-09' }]);
    assert.deepEqual(later.map((v) => [v.date, v.unitPriceE4]), [['2026-02-01', 180_000], ['2026-03-01', 200_000], ['2026-03-09', 210_000]]);
    const same = withLatestValues(saved, [{ ...fund, unitPriceE4: 205_000 }]);
    assert.deepEqual(same.map((v) => v.unitPriceE4), [180_000, 205_000]);
  });
  it('drops later ones on undo, and all of them with the investment', () => {
    const undone = withLatestValues(saved, [{ ...fund, unitPriceE4: 180_000, valuedOn: '2026-02-01' }]);
    assert.deepEqual(undone.map((v) => v.date), ['2026-02-01']);
    assert.deepEqual(withLatestValues(saved, [{ ...fund, unitPriceE4: undefined, valuedOn: undefined }]), []);
    assert.deepEqual(withLatestValues(saved, []), []);
  });
});

describe('Goals that follow an account or investment', () => {
  const goal = (id: string, patch: Partial<SavingsGoal>): SavingsGoal => ({
    id, name: id, targetMinor: 1000, savedMinor: 5, createdAt: '', updatedAt: '', ...patch,
  });

  it('count what is in it now, and leave the others alone', () => {
    const goals = withFollowedAmounts(
      [
        goal('typed', { accountId: 'bank' }),
        goal('account', { accountId: 'bank', followsBalance: true }),
        goal('overdrawn', { accountId: 'cash', followsBalance: true }),
        goal('deposit', { investmentId: 'fd', followsBalance: true }),
        goal('closed', { investmentId: 'gone', followsBalance: true }),
      ],
      { bank: 700, cash: -50 },
      { fd: { valueMinor: 900 } },
    );
    assert.deepEqual(goals.map((g) => g.savedMinor), [5, 700, 0, 900, 0]);
  });
  it('never count the same money twice', () => {
    const goals = [goal('typed', { accountId: 'bank' }), goal('all', { accountId: 'cash', followsBalance: true }), goal('fd', { investmentId: 'fd', followsBalance: true })];
    assert.equal(goalPlaceProblem(goals, { accountId: 'bank', followsBalance: false }), '');
    assert.match(goalPlaceProblem(goals, { accountId: 'bank', followsBalance: true }), /“typed” is kept there too/);
    assert.match(goalPlaceProblem(goals, { accountId: 'cash', followsBalance: false }), /“all” already counts/);
    assert.match(goalPlaceProblem(goals, { investmentId: 'fd', followsBalance: true }), /“fd” already counts/);
    assert.equal(goalPlaceProblem(goals, { id: 'fd', investmentId: 'fd', followsBalance: true }), '');
  });
});
