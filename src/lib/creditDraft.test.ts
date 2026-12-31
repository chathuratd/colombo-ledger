import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Account, CreditDraft } from '../types';
import { creditDraftOf, readCreditDraft } from './creditDraft';

const stamps = { createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' };
const blank = creditDraftOf(undefined, 'LKR');
const read = (type: Account['type'], draft: Partial<CreditDraft>, existing?: Account) =>
  readCreditDraft(type, { ...blank, ...draft }, 'LKR', existing);
const visa: Account = {
  id: 'visa', name: 'Visa', type: 'card', color: 'blue', openingBalanceMinor: 0, archived: false,
  creditLimitMinor: 30_000_000, statementDay: 18, dueDay: 5, reminderDaysBefore: 4,
  statementDate: '2026-12-18', statementMinor: 3_512_345, ...stamps,
};
const lease: Account = {
  id: 'lease', name: 'Lease', type: 'loan', color: 'plum', openingBalanceMinor: -90_000_000, archived: false,
  paymentMinor: 3_400_000, interestRateBps: 1250, nextDueDate: '2027-02-28', dueDay: 31, finalDueDate: '2027-07-31',
  reminderDaysBefore: 3, ...stamps,
};

test('opening and saving a card or a loan changes nothing', () => {
  for (const account of [visa, lease]) {
    const { details, errors } = readCreditDraft(account.type, creditDraftOf(account, 'LKR'), 'LKR', account);
    assert.deepEqual(errors, {});
    for (const [field, value] of Object.entries(details)) {
      assert.equal(value, account[field as keyof Account], `${account.name} ${field}`);
    }
  }
});

test('everything about a card and a loan is optional', () => {
  for (const type of ['card', 'loan'] as const) {
    const { details, errors } = read(type, {});
    assert.deepEqual(errors, {});
    assert.ok(Object.values(details).every((value) => value === undefined), type);
  }
  assert.deepEqual(read('bank', { limit: 'abc', payment: 'abc' }), { details: {}, errors: {} });
});

test('a card needs both of its days, and a corrected statement goes with its day', () => {
  assert.deepEqual(Object.keys(read('card', { statementDay: '18' }).errors), ['dueDay']);
  assert.deepEqual(Object.keys(read('card', { dueDay: '5' }).errors), ['statementDay']);
  assert.equal(read('card', { limit: '0' }).details.creditLimitMinor, undefined);
  assert.ok(read('card', { limit: '-5' }).errors.limit);
  const moved = readCreditDraft('card', { ...creditDraftOf(visa, 'LKR'), statementDay: '20' }, 'LKR', visa);
  assert.equal(moved.details.statementMinor, undefined);
  assert.equal(moved.details.statementDate, undefined);
});

test('a loan works out its last day and names what is missing', () => {
  const { details, errors } = read('loan', { payment: '34,000', rate: '12.5', nextDueDate: '2027-01-31', paymentsLeft: '3' });
  assert.deepEqual(errors, {});
  assert.deepEqual(
    [details.paymentMinor, details.interestRateBps, details.dueDay, details.finalDueDate],
    [3_400_000, 1250, 31, '2027-03-31'],
  );
  assert.deepEqual(Object.keys(read('loan', { nextDueDate: '2027-01-31' }).errors), ['payment']);
  assert.deepEqual(Object.keys(read('loan', { paymentsLeft: '3' }).errors), ['nextDueDate']);
  const wrong = read('loan', { payment: '1', nextDueDate: '2027-01-31', paymentsLeft: '0', reminderDays: '31' }).errors;
  assert.deepEqual(Object.keys(wrong).sort(), ['paymentsLeft', 'reminderDays']);
});
