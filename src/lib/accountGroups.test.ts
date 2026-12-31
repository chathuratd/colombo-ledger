import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AccountType } from '../types';
import { accountFieldLabel, accountNoun, countAccounts, groupAccounts, netBalanceParts, splitAccounts } from './accountGroups';
import { computeNetWorth } from './ledger';

const list = (...types: AccountType[]) => types.map((type, i) => ({ id: `${type}${i}`, type }));
const ids = (items: Array<{ id: string }>) => items.map((a) => a.id);

test('cards and loans are listed apart from accounts, in the order they came', () => {
  const mixed = list('card', 'bank', 'loan', 'cash', 'card', 'wallet');
  const { accounts, cards, loans } = splitAccounts(mixed);
  assert.deepEqual([ids(accounts), ids(cards), ids(loans)], [['bank1', 'cash3', 'wallet5'], ['card0', 'card4'], ['loan2']]);
  assert.deepEqual(groupAccounts(mixed).map((g) => g.label), ['Accounts', 'Credit cards', 'Loans and leases']);
  assert.deepEqual(groupAccounts(list('card')).map((g) => g.kind), ['cards']);
  assert.deepEqual(groupAccounts([]), []);
});

test('a card is not counted or named as an account', () => {
  assert.deepEqual(countAccounts(list('bank', 'card')), ['1 account', '1 card']);
  assert.deepEqual(countAccounts(list('bank', 'cash', 'card', 'card', 'loan', 'loan')), ['2 accounts', '2 cards', '2 loans']);
  assert.deepEqual(countAccounts([]), []);
  assert.deepEqual(list('bank', 'wallet', 'card', 'loan').map(accountNoun), ['account', 'account', 'card', 'loan']);
  assert.equal(accountFieldLabel(list('bank', 'loan')), 'Account');
  assert.equal(accountFieldLabel(list('bank', 'card')), 'Account or card');
});

test('the two parts always add up to the net balance', () => {
  const stamps = { color: 'blue' as const, openingBalanceMinor: 0, archived: false, createdAt: '', updatedAt: '' };
  const accounts = list('bank', 'cash', 'card', 'card', 'loan').map((a) => ({ ...a, name: a.id, ...stamps }));
  // One account overdrawn and one card overpaid.
  const net = computeNetWorth(accounts, { bank0: 10_000, cash1: -500, card2: -2_500, card3: 100, loan4: -90_000 });
  assert.equal(net.totalMinor, 7_100);
  assert.deepEqual(netBalanceParts(net, true).map((p) => [p.label, p.minor]), [['Accounts', 9_500], ['Cards', -2_400]]);
  for (const hasCards of [true, false]) {
    assert.equal(netBalanceParts(net, hasCards).reduce((sum, p) => sum + p.minor, 0), net.totalMinor);
  }
});
