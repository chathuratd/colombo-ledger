import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isPushAddress } from '../../server/reminders.ts';
import type { Account, InstallmentPlan, Investment, RecurringRule, Transaction } from '../types.ts';
import {
  comingReminders, findReminders, nextCheck, reminderChoicesRow, SEND_HOUR_UTC, toNotification, USUAL_CHOICES,
  type ReminderChoices, type ReminderData,
} from './reminders.ts';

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
  recurring: [], accounts: [], installmentPlans: [], investments: [], transactions: [],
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

test('a budget is mentioned once when it is nearly used and once when it is passed', () => {
  assert.deepEqual(texts({ transactions: [spent(790)] }, '2026-12-06'), []);
  assert.deepEqual(texts({ transactions: [spent(800)] }, '2026-12-06'), ['You’re close to your Food budget']);
  assert.deepEqual(texts({ transactions: [spent(1000)] }, '2026-12-06'), ['You’re close to your Food budget']);
  assert.notDeepEqual(keys({ transactions: [spent(800)] }, '2026-12-06'), keys({ transactions: [spent(1001)] }, '2026-12-06'));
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

const choose = (extra: Partial<ReminderChoices>): ReminderChoices => ({ ...USUAL_CHOICES, ...extra });

test('only what was chosen is mentioned', () => {
  const all = data({
    recurring: [bill('Power', '2027-01-10')], investments: [deposit()],
    categories: ['food', 'fun'].map((id) => ({ id, name: id, kind: 'expense' as const, isDefault: true, createdAt: at })),
    budgets: ['food', 'fun'].map((categoryId) => ({ id: categoryId, categoryId, month: '2026-10', limitMinor: 1000, ...stamps })),
    transactions: [spent(1500, '2027-01-02'), { ...spent(900, '2027-01-02'), categoryId: 'fun' }],
  });
  const kinds = (extra: Partial<ReminderChoices>) => findReminders(all, '2027-01-10', choose(extra)).map((r) => r.kind);
  assert.deepEqual(kinds({}), ['bills', 'deposits', 'budgetsOver', 'budgetsNear']);
  assert.deepEqual(kinds({ bills: false }), ['deposits', 'budgetsOver', 'budgetsNear']);
  assert.deepEqual(kinds({ deposits: false, budgetsNear: false }), ['bills', 'budgetsOver']);
  assert.deepEqual(kinds({ bills: false, deposits: false, budgetsNear: false, budgetsOver: false }), []);
  const changed = choose({ budgetsNear: false, sendAt: 'evening' });
  assert.deepEqual(reminderChoicesRow.from(reminderChoicesRow.to(changed)), changed);
  assert.deepEqual([reminderChoicesRow.from(null), reminderChoicesRow.from(undefined)], [USUAL_CHOICES, USUAL_CHOICES]);
});

test('the next check is today until an hour after it starts', () => {
  const next = (sendAt: 'morning' | 'evening', now: string) => nextCheck(sendAt, new Date(now)).toISOString().slice(0, 13);
  assert.equal(next('morning', '2026-12-30T01:00:00Z'), '2026-12-30T02');
  assert.equal(next('morning', '2026-12-30T02:59:00Z'), '2026-12-30T02');
  assert.equal(next('morning', '2026-12-30T03:00:00Z'), '2026-12-31T02');
  assert.equal(next('evening', '2026-12-30T03:00:00Z'), '2026-12-30T14');
  assert.equal(next('evening', '2026-12-31T20:00:00Z'), '2027-01-01T14');
});

test('the hosts check at the hours the app shows', () => {
  const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const { crons } = JSON.parse(read('vercel.json')) as { crons: Array<{ path: string; schedule: string }> };
  assert.deepEqual(crons, [
    { path: '/api/reminders/daily', schedule: `0 ${SEND_HOUR_UTC.morning} * * *` },
    { path: '/api/reminders/evening', schedule: `0 ${SEND_HOUR_UTC.evening} * * *` },
  ]);
  for (const [file, sendAt] of [['daily', 'morning'], ['evening', 'evening']] as const) {
    assert.match(read(`api/reminders/${file}.ts`), new RegExp(`handleDailyRequest\\(request, '${sendAt}'\\)`));
    const netlify = read(`netlify/functions/reminders-${file}.ts`);
    assert.ok(netlify.includes(`schedule: '0 ${SEND_HOUR_UTC[sendAt]} * * *'`) && netlify.includes(`, '${sendAt}')`));
  }
});

test('coming up lists each thing once, on the day the check will send it', () => {
  const now = new Date(2026, 11, 30, 12, 0);
  const list = (d: Partial<ReminderData>, sent: string[] = [], extra: Partial<ReminderChoices> = {}) =>
    comingReminders(data(d), choose(extra), new Set(sent), now).map(({ date, reminder }) => `${date} ${reminder.name}: ${[reminder.about, reminder.dueDate].filter(Boolean).join(' ')}`);
  const first = nextCheck('morning', now).getTime() > now.getTime() ? '2026-12-31' : '2026-12-30';
  assert.deepEqual(list({ recurring: [bill('Power', '2027-01-10'), bill('Rent', '2027-01-02')] }), [
    `${first} Rent: due 2027-01-02`, '2027-01-07 Power: due 2027-01-10']);
  const rent = [bill('Rent', '2027-01-02')];
  assert.deepEqual(list({ recurring: rent }, ['bill:Rent:2027-01-02:upcoming']), ['2027-01-02 Rent: due 2027-01-02'], 'then on the day itself');
  assert.deepEqual(list({ recurring: rent }, ['bill:Rent:2027-01-02:upcoming', 'bill:Rent:2027-01-02:due-today']), [], 'being late is not planned');
  const late = [bill('Water', '2026-12-28')];
  assert.deepEqual(list({ recurring: late }), [`${first} Water: due 2026-12-28`]);
  assert.deepEqual(list({ recurring: late }, ['bill:Water:2026-12-28:overdue']), []);
  assert.deepEqual(list({ investments: [deposit()] }), ['2027-01-03 HNB deposit: matures 2027-01-10']);
  assert.deepEqual(list({ investments: [deposit()] }, [], { deposits: false }), []);
  assert.deepEqual(list({ recurring: [bill('Far', '2027-06-01')] }), []);
  assert.deepEqual(list({ transactions: [spent(900)] }), [`${first} Food budget: close to its limit`]);
  assert.deepEqual(list({ transactions: [spent(900)] }, ['budget:food:2026-12:near']), []);
});

test('coming up says exactly what the daily checks then send', () => {
  const ledger = data({
    recurring: [bill('A', '2027-01-04'), bill('B', '2027-01-20', { reminderDaysBefore: 0 }), bill('C', '2026-12-25')],
    investments: [deposit()], transactions: [spent(900), spent(5000, '2027-01-15')],
  });
  const now = new Date(Date.UTC(2026, 11, 30, 8)); const sent = new Set<string>(); const heard = new Map<string, string>();
  const promised = comingReminders(ledger, USUAL_CHOICES, sent, now).map(({ date, reminder }) => `${date} ${reminder.key}`);
  for (let day = 0; day < 30; day += 1) {
    const check = new Date(nextCheck('morning', now).getTime() + day * 86_400_000);
    const date = new Intl.DateTimeFormat('sv-SE').format(check);
    for (const r of findReminders(ledger, date)) {
      if (sent.has(r.key)) continue;
      sent.add(r.key);
      if (!heard.has(r.subject)) heard.set(r.subject, `${date} ${r.key}`);
    }
  }
  assert.deepEqual(promised, [...heard.values()]);
  assert.equal(promised.length, 6);
});

test('notifications only ever go to the browser makers', () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/w/1', 'https://web.push.apple.com/a', 'https://wns2-pn1p.notify.windows.com/w/?token=a']) assert.ok(isPushAddress(ok), ok);
  for (const no of ['http://fcm.googleapis.com/x', 'https://evilgoogleapis.com/x', 'https://fcm.googleapis.com.evil.test/x', 'https://127.0.0.1/x', 'https://169.254.169.254/latest', 'https://fcm.googleapis.com:8443/x', 'https://user@evil.test/fcm.googleapis.com', 'x', '']) assert.ok(!isPushAddress(no), no);
});

test('a card is mentioned while its statement is unpaid, and a loan before its payment', () => {
  const visa: Account = {
    id: 'visa', name: 'Visa', type: 'card', color: 'blue', openingBalanceMinor: 0, archived: false,
    creditLimitMinor: 30_000_000, statementDay: 18, dueDay: 5, reminderDaysBefore: 3, ...stamps,
  };
  const lease: Account = {
    id: 'lease', name: 'Car lease', type: 'loan', color: 'plum', openingBalanceMinor: -90_000_000, archived: false,
    paymentMinor: 3_400_000, nextDueDate: '2027-01-10', dueDay: 10, reminderDaysBefore: 2, ...stamps,
  };
  const bought: Transaction = { ...spent(2_500_000, '2026-12-10'), id: 'buy', accountId: 'visa' };
  const paid: Transaction = {
    id: 'paid', type: 'transfer', amountMinor: 2_500_000, accountId: 'bank', toAccountId: 'visa',
    date: '2027-01-03', note: '', ...stamps,
  };
  const card = { accounts: [visa], transactions: [bought] };
  assert.deepEqual(texts(card, '2027-01-01'), []);
  assert.deepEqual(texts(card, '2027-01-02'), ['Visa payment is due in 3 days']);
  assert.deepEqual(texts(card, '2027-01-05'), ['Visa payment is due today']);
  assert.deepEqual(texts(card, '2027-01-07'), ['Visa payment was due 2 days ago']);
  assert.deepEqual(texts({ accounts: [visa], transactions: [bought, paid] }, '2027-01-05'), []);
  assert.deepEqual(texts({ accounts: [{ ...visa, archived: true }], transactions: [bought] }, '2027-01-05'), []);
  const days = ['2027-01-02', '2027-01-03', '2027-01-05', '2027-01-06', '2027-01-07'];
  assert.equal(new Set(days.flatMap((d) => keys(card, d))).size, 3, 'three notifications in all');

  // Only this month's part of a purchase in installments is asked for.
  const plan: InstallmentPlan = {
    id: 'p', accountId: 'visa', transactionId: 'buy', name: 'Phone', amountMinor: 2_500_000, totalMinor: 2_500_000,
    months: 5, firstDate: '2027-01-18', ...stamps,
  };
  assert.deepEqual(texts({ ...card, installmentPlans: [plan] }, '2027-01-05'), []);
  assert.deepEqual(texts({ ...card, installmentPlans: [plan] }, '2027-02-05'), ['Visa payment is due today']);

  assert.deepEqual(texts({ accounts: [lease] }, '2027-01-07'), []);
  assert.deepEqual(texts({ accounts: [lease] }, '2027-01-08'), ['Car lease payment is due in 2 days']);

  const off = { ...USUAL_CHOICES, cards: false };
  assert.deepEqual(findReminders(data(card), '2027-01-05', off), []);
  const [found] = findReminders(data(card), '2027-01-05');
  assert.doesNotMatch(JSON.stringify(toNotification([found])), /25,?000|2500000/, 'no amounts on a locked phone');
});

test('coming reminders include card and loan payments', () => {
  const visa: Account = {
    id: 'visa', name: 'Visa', type: 'card', color: 'blue', openingBalanceMinor: -1_000_000, archived: false,
    statementDay: 18, dueDay: 5, reminderDaysBefore: 3, ...stamps,
  };
  const now = new Date(2026, 11, 30, 20);
  const coming = comingReminders(data({ accounts: [visa] }), USUAL_CHOICES, new Set(), now);
  assert.deepEqual(
    coming.map(({ date, reminder }) => [date, reminder.name, reminder.dueDate]),
    [['2027-01-02', 'Visa', '2027-01-05']],
  );
});

test('choices saved before cards could be chosen still include them', () => {
  const row = { bills: false, deposits: true, budgets_near: true, budgets_over: true, send_at: 'morning' as const };
  assert.equal(reminderChoicesRow.from(row).cards, true);
  assert.equal(reminderChoicesRow.from({ ...row, cards: false }).cards, false);
});
