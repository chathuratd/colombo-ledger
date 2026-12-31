import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Account, Investment, Transaction } from '../types';
import { averageCostE4, computePortfolio } from './investments';
import { describeEntry } from './investmentText';
import { lowBalanceText } from './lowBalance';
import { findLowBalances, type VoiceDraftItem } from './voice';

const bank = { name: 'HNB', type: 'bank' as const };

describe('Low balance warning', () => {
  it('says how far below zero an account would go, and nothing when it’s covered', () => {
    assert.equal(lowBalanceText(bank, 12_300_00, 12_300_00, 'LKR'), '');
    assert.equal(
      lowBalanceText(bank, 12_300_00, 15_000_00, 'LKR').replaceAll('\u00a0', ' '),
      'HNB only has LKR 12,300.00. This would put it LKR 2,700.00 below zero.',
    );
    assert.match(lowBalanceText(bank, 0, 5_00, 'LKR'), /^HNB is empty\. .*5\.00 below zero\.$/);
    assert.match(lowBalanceText(bank, -100_00, 50_00, 'LKR'), /already below zero\. This would make it .*150\.00 below\.$/);
  });
  it('leaves out cards and unknown accounts', () => {
    assert.equal(lowBalanceText({ name: 'Visa', type: 'card' }, 0, 5_00, 'LKR'), '');
    assert.equal(lowBalanceText(undefined, 0, 5_00, 'LKR'), '');
    assert.equal(lowBalanceText(bank, undefined, 5_00, 'LKR'), '');
  });

  it('warns when a card would go over its limit, and never for a loan', () => {
    const visa = { name: 'Visa', type: 'card' as const, creditLimitMinor: 300_000_00 };
    const say = (balance: number, amount: number) =>
      lowBalanceText(visa, balance, amount, 'LKR').replaceAll('\u00a0', ' ');
    assert.equal(say(-145_000_00, 155_000_00), '');
    assert.equal(
      say(-145_000_00, 160_000_00),
      'Visa only has LKR 155,000.00 left of its limit. This would go LKR 5,000.00 over.',
    );
    assert.match(say(-300_000_00, 1_00), /at its limit\. .*1\.00 over\.$/);
    assert.match(say(-301_000_00, 1_000_00), /already over its limit\. .*2,000\.00 over\.$/);
    assert.equal(lowBalanceText({ name: 'Lease', type: 'loan' }, -5, 5_00, 'LKR'), '');
  });

  it('adds up the drafts of one voice note', () => {
    const accounts = ['a', 'b'].map((id) => ({ id, name: id.toUpperCase(), type: 'bank' }) as Account);
    const draft = (id: string, type: VoiceDraftItem['type'], amountInput: string, accountId = 'a', toAccountId = '') =>
      ({ id, type, amountInput, accountId, toAccountId, date: '2026-04-01' }) as VoiceDraftItem;
    const balances: Record<string, number> = { a: 1000_00, b: 0 };
    const check = (drafts: VoiceDraftItem[]) =>
      Object.keys(findLowBalances(drafts, accounts, (id) => balances[id], 'LKR'));

    assert.deepEqual(check([draft('1', 'expense', '600'), draft('2', 'expense', '600')]), ['2']);
    assert.deepEqual(check([draft('1', 'expense', '1500'), draft('2', 'income', '500')]), []);
    assert.deepEqual(check([draft('1', 'transfer', '400', 'a', 'b'), draft('2', 'buy', '401', 'b')]), ['2']);
    // No amount yet, and nothing that moves money.
    assert.deepEqual(check([draft('1', 'expense', ''), draft('2', 'opening', '99999'), draft('3', 'got', '9999')]), []);
  });
});

describe('Average price of a unit', () => {
  const fund: Investment = {
    id: 'f', name: 'Fund', kind: 'unit_trust', openingUnitsE4: 1_000_0000, openingCostMinor: 20_000_00,
    gainMinor: 0, createdAt: '', updatedAt: '',
  };
  const trade = (type: 'buy' | 'sell', date: string, amountMinor: number, unitsE4: number) =>
    ({ id: date, type, date, amountMinor, unitsE4, investmentId: 'f', accountId: 'a', note: '', createdAt: date }) as Transaction;
  const holding = (transactions: Transaction[], investment = fund) =>
    computePortfolio([investment], transactions, 'LKR', '2026-12-31').byId.f;

  it('is everything paid divided by every unit, so months with more units weigh more', () => {
    // 1,000 at 20, 100 at 25 and 400 at 30: 34,500 for 1,500 units. The average of the prices is 25.
    const held = holding([trade('buy', '2026-02-01', 2_500_00, 100_0000), trade('buy', '2026-03-01', 12_000_00, 400_0000)]);
    assert.equal(averageCostE4(held, 'LKR'), 23_0000);
  });
  it('stays the same after selling, whatever the price', () => {
    const held = holding([trade('buy', '2026-02-01', 30_000_00, 1_000_0000), trade('sell', '2026-03-01', 80_000_00, 500_0000)]);
    assert.equal(averageCostE4(held, 'LKR'), 25_0000);
    assert.equal(held.costMinor, 37_500_00);
  });
  it('is nothing without units or a cost', () => {
    assert.equal(averageCostE4(holding([], { ...fund, openingUnitsE4: 0, openingCostMinor: 0 }), 'LKR'), null);
    assert.equal(averageCostE4(holding([], { ...fund, openingCostMinor: 0 }), 'LKR'), null);
    assert.equal(averageCostE4(holding([], { ...fund, kind: 'other', openingUnitsE4: 0 }), 'LKR'), null);
  });
  it('is behind each purchase, with the price paid that day', () => {
    assert.equal(describeEntry({ type: 'buy', unitsE4: 100_0000, amountMinor: 2_530_00, note: '' }, 'LKR'), 'Bought 100 units at 25.30');
    assert.equal(describeEntry({ type: 'sell', amountMinor: 100, note: '' }, 'LKR'), 'Taken out');
    assert.equal(describeEntry({ type: 'income', amountMinor: 100, note: '' }, 'LKR'), 'Dividend or interest');
  });
});
