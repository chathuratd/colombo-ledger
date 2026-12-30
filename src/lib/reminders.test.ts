import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPushAddress } from '../../server/reminders.ts';
import type { Investment, RecurringRule, Transaction } from '../types.ts';
import { findReminders, toNotification, type ReminderData } from './reminders.ts';

const at = '2026-01-01T00:00:00.000Z';
const stamps = { createdAt: at, updatedAt: at };
const bill = (id: string, nextDueDate: string, extra: Partial<RecurringRule> = {}): RecurringRule => ({
  id, title: id, type: 'expense', amountMinor: 123_456, accountId: 'bank', frequency: 'monthly',
  nextDueDate, reminderDaysBefore: 3, active: true, ...stamps, ...extra,
});
const deposit = (extra: Partial<Investment> = {}): Investment => ({
  id: 'fd', name: 'HNB deposit', kind: 'fixed_deposit', openingUnitsE4: 0, openingCostMinor: 10_000_000,
  gainMinor: 0, interestRateBps: 1000, startDate: '2026-01-10', maturityDate: '2027-01-10',
  interestMethod: 'simple', interestPayout: 'at_maturity', ...stamps, ...extra,
});
const spent = (amountMinor: number, date = '2026-12-05'): Transaction => ({
  id: `t${amountMinor}${date}`, type: 'expense', amountMinor, accountId: 'bank', categoryId: 'food', date,
  note: '', ...stamps,
});
const data = (extra: Partial<ReminderData>): ReminderData => ({
  recurring: [], investments: [], transactions: [],
  categories: [{ id: 'food', name: 'Food', kind: 'expense', isDefault: true, createdAt: at }],
  budgets: [{ id: 'b', categoryId: 'food', month: '2026-10', limitMinor: 1000, ...stamps }],
  ...extra,
});
const texts = (d: Partial<ReminderData>, today: string) => findReminders(data(d), today).map((r) => r.text);
const keys = (d: Partial<ReminderData>, today: string) => findReminders(data(d), today).map((r) => r.key);

test('a bill is mentioned from its own reminder day, on the day, and once it is late', () => {
  const recurring = [bill('Power', '2027-01-04')];
  assert.deepEqual(texts({ recurring }, '2026-12-31'), []);
  assert.deepEqual(texts({ recurring }, '2027-01-01'), ['Power is due in 3 days']);
  assert.deepEqual(texts({ recurring }, '2027-01-03'), ['Power is due tomorrow']);
  assert.deepEqual(texts({ recurring }, '2027-01-04'), ['Power is due today']);
  assert.deepEqual(texts({ recurring }, '2027-01-05'), ['Power was due yesterday']);
  assert.deepEqual(texts({ recurring }, '2027-01-09'), ['Power was due 5 days ago']);
  const days = ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05', '2027-02-05'];
  assert.equal(new Set(days.flatMap((d) => keys({ recurring }, d))).size, 3, 'three notifications in all');
  assert.notDeepEqual(keys({ recurring }, '2027-01-04'), keys({ recurring: [bill('Power', '2027-02-04')] }, '2027-02-04'));
  assert.deepEqual(texts({ recurring: [bill('Off', '2027-01-04', { active: false })] }, '2027-01-04'), []);
});

test('a deposit is mentioned before it matures and when there is something to confirm', () => {
  assert.deepEqual(texts({ investments: [deposit()] }, '2026-12-30'), []);
  assert.deepEqual(texts({ investments: [deposit()] }, '2027-01-08'), ['HNB deposit matures in 2 days']);
  assert.deepEqual(texts({ investments: [deposit()] }, '2027-01-10'), ['HNB deposit matures today']);
  assert.deepEqual(texts({ investments: [deposit()] }, '2027-01-11'), ['HNB deposit matured yesterday']);
  const days = ['2027-01-03', '2027-01-08', '2027-01-10', '2027-01-11', '2027-02-11'];
  assert.equal(new Set(days.flatMap((d) => keys({ investments: [deposit()] }, d))).size, 2);
  const monthly = deposit({ interestPayout: 'monthly', interestPaidTo: '2026-11-10' });
  assert.deepEqual(texts({ investments: [monthly] }, '2026-12-12'), ['HNB deposit has interest to confirm']);
  const closed = { ...spent(0), id: 's', type: 'sell' as const, amountMinor: 10_000_000, categoryId: undefined, investmentId: 'fd', date: '2026-12-01' };
  assert.deepEqual(texts({ investments: [deposit()], transactions: [closed] }, '2027-01-10'), []);
});

test('a budget is mentioned once a month, only when it is passed', () => {
  assert.deepEqual(texts({ transactions: [spent(1000)] }, '2026-12-06'), []);
  assert.deepEqual(texts({ transactions: [spent(1001)] }, '2026-12-06'), ['You’re over your Food budget']);
  assert.deepEqual(keys({ transactions: [spent(1001)] }, '2026-12-06'), keys({ transactions: [spent(9000)] }, '2026-12-30'));
  assert.deepEqual(texts({ transactions: [spent(5000, '2026-11-30')] }, '2026-12-01'), []);
});

test('there is one notification, it opens the right page and never shows an amount', () => {
  const one = toNotification(findReminders(data({ recurring: [bill('Power', '2027-01-04')] }), '2027-01-04'));
  assert.deepEqual(one, { title: 'Power is due today', body: 'Record it once it’s done.', url: '#/plan/bills' });
  const two = toNotification(findReminders(data({ recurring: [bill('A', '2027-01-04'), bill('B', '2027-01-05')] }), '2027-01-04'));
  assert.deepEqual(two, { title: '2 reminders', body: 'A is due today\nB is due tomorrow', url: '#/plan/bills' });
  const mixed = toNotification(findReminders(data({ recurring: [bill('A', '2026-12-30')], transactions: [spent(5000)] }), '2026-12-30'));
  assert.equal(mixed.url, '#/');
  const many = toNotification(findReminders(data({ recurring: 'abcdefg'.split('').map((id) => bill(id, '2027-01-04')) }), '2027-01-04'));
  assert.equal(many.title, '7 reminders');
  assert.equal(many.body.split('\n').length, 5);
  assert.match(many.body, /and 3 more$/);
  assert.doesNotMatch(JSON.stringify([one, two, mixed, many]), /1,?234|50\.00|LKR/);
});

test('notifications only ever go to the browser makers', () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/w/1', 'https://web.push.apple.com/a', 'https://wns2-pn1p.notify.windows.com/w/?token=a']) assert.ok(isPushAddress(ok), ok);
  for (const no of ['http://fcm.googleapis.com/x', 'https://evilgoogleapis.com/x', 'https://fcm.googleapis.com.evil.test/x', 'https://127.0.0.1/x', 'https://169.254.169.254/latest', 'https://fcm.googleapis.com:8443/x', 'https://user@evil.test/fcm.googleapis.com', 'x', '']) assert.ok(!isPushAddress(no), no);
});
