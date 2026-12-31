import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findDuplicateMatches,
  normalizeVoiceItems,
  recordingProblem,
  splitTranscriptByPhrase,
  validateVoiceDraftItem,
  type RawServerVoiceItem,
  type VoiceDraftItem,
} from './voice';
import type { Account, Category, Person, Transaction } from '../types';

const accounts: Account[] = [
  { id: 'acc-cash', name: 'Cash Wallet', type: 'cash', color: 'ochre', openingBalanceMinor: 0, archived: false, createdAt: '', updatedAt: '' },
  { id: 'acc-bank', name: 'Sampath Bank', type: 'bank', color: 'blue', openingBalanceMinor: 0, archived: false, createdAt: '', updatedAt: '' },
];

const categories: Category[] = [
  { id: 'cat-food', name: 'Food', kind: 'expense', isDefault: true, createdAt: '' },
  { id: 'cat-transport', name: 'Transport', kind: 'expense', isDefault: true, createdAt: '' },
  { id: 'cat-repay', name: 'Repayment', kind: 'income', isDefault: true, createdAt: '' },
];

const people: Person[] = [
  { id: 'p-nimal', name: 'Nimal', openingBalanceMinor: 0, createdAt: '', updatedAt: '' },
];

test('normalizeVoiceItems never invents a missing amount and flags uncertain fields', () => {
  const items = normalizeVoiceItems(
    [
      {
        type: 'expense',
        amountMinor: null,
        accountId: null,
        toAccountId: null,
        categoryId: 'cat-food',
        date: '2026-12-28',
        note: 'Groceries',
        sourcePhrase: 'bought some groceries',
        uncertainFields: ['amount'],
        question: 'How much were the groceries?',
      },
      {
        type: 'income',
        amountMinor: 200000,
        accountId: 'acc-cash',
        toAccountId: null,
        categoryId: 'cat-repay',
        date: '2026-12-27',
        note: 'Nimal repayment',
        sourcePhrase: 'Nimal gave me back 2,000',
        uncertainFields: [],
        question: null,
      },
    ],
    accounts,
    categories,
    people,
    'LKR',
    '2026-12-28',
  );

  assert.equal(items.length, 2);
  assert.equal(items[0].amountInput, '');
  assert.ok(items[0].uncertainFields.includes('amount'));
  assert.ok(items[0].uncertainFields.includes('account'));
  assert.equal(items[0].question, 'How much were the groceries?');

  assert.equal(items[1].amountInput, '2000');
  assert.equal(items[1].categoryId, 'cat-repay');
  assert.deepEqual(items[1].uncertainFields, []);

  // Approval guard blocks missing amount item.
  const check0 = validateVoiceDraftItem(items[0], 'LKR', accounts, categories);
  assert.equal(check0.ready, false);
  assert.ok(check0.errors.amount);

  const check1 = validateVoiceDraftItem(items[1], 'LKR', accounts, categories);
  assert.equal(check1.ready, true);
  assert.equal(check1.amountMinor, 200000);
});

test('findDuplicateMatches warns on matching ledger entries and same-batch duplicates', () => {
  const existing: Transaction[] = [
    {
      id: 'tx-1',
      type: 'expense',
      amountMinor: 45000,
      accountId: 'acc-cash',
      categoryId: 'cat-transport',
      date: '2026-12-28',
      note: 'Tuk to work',
      createdAt: '',
      updatedAt: '',
    },
  ];

  const [d1, d2] = normalizeVoiceItems(
    [
      {
        type: 'expense',
        amountMinor: 45000,
        accountId: 'acc-cash',
        categoryId: 'cat-transport',
        date: '2026-12-28',
        note: 'Tuk ride to office',
        sourcePhrase: 'tuk for 450',
        uncertainFields: [],
      },
      {
        type: 'expense',
        amountMinor: 45000,
        accountId: 'acc-cash',
        categoryId: 'cat-transport',
        date: '2026-12-27',
        note: 'Morning tuk',
        sourcePhrase: 'morning tuk 450',
        uncertainFields: [],
      },
    ],
    accounts,
    categories,
    people,
    'LKR',
    '2026-12-28',
  );

  const matches = findDuplicateMatches(d1, 'LKR', existing, [d1, d2], people);
  assert.equal(matches.length, 2);
  assert.equal(matches[0].source, 'ledger');
  assert.equal(matches[1].source, 'batch');
});

test('splitTranscriptByPhrase safely slices exact substring matches', () => {
  const transcript = 'Took a tuk to work for 450, had lunch for 800.';
  const segs = splitTranscriptByPhrase(transcript, 'had lunch for 800');
  assert.deepEqual(segs, [
    { text: 'Took a tuk to work for 450, ', highlighted: false },
    { text: 'had lunch for 800', highlighted: true },
    { text: '.', highlighted: false },
  ]);

  const missing = splitTranscriptByPhrase(transcript, 'not present');
  assert.deepEqual(missing, [{ text: transcript, highlighted: false }]);
});

test('splitTranscriptByPhrase and findDuplicateMatches support Sinhala Unicode and ZWJ sequences', () => {
  const siTranscript =
    'අද උදේ ත්‍රීවීල් එකට 450ක් ගියා, බැංකුවෙන් 3,500 විදුලි බිල ගෙව්වා.';
  const segs = splitTranscriptByPhrase(siTranscript, 'ත්‍රීවීල් එකට 450ක් ගියා');
  assert.equal(segs.length, 3);
  assert.equal(segs[1].highlighted, true);
  assert.equal(segs[1].text, 'ත්‍රීවීල් එකට 450ක් ගියා');

  const existing: Transaction[] = [
    {
      id: 'tx-si-1',
      type: 'expense',
      amountMinor: 350000,
      accountId: 'acc-bank',
      categoryId: 'cat-food',
      date: '2026-12-28',
      note: 'විදුලි බිල',
      createdAt: '',
      updatedAt: '',
    },
  ];
  const [siDraft] = normalizeVoiceItems(
    [
      {
        type: 'expense',
        amountMinor: 350000,
        accountId: 'acc-bank',
        categoryId: 'cat-transport', // Different category to prove Sinhala note tokens trigger match
        date: '2026-12-28',
        note: 'නිවසේ විදුලි බිල',
        sourcePhrase: 'විදුලි බිල ගෙව්වා',
        uncertainFields: [],
      },
    ],
    accounts,
    categories,
    people,
    'LKR',
    '2026-12-28',
  );
  const matches = findDuplicateMatches(siDraft, 'LKR', existing, [siDraft], people);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].id, 'tx-si-1');
});


test('money owed names a person instead of a category', () => {
  const base = { amountMinor: 200000, accountId: 'acc-cash', categoryId: null, date: '2026-12-28', note: '', uncertainFields: ['category'] };
  const [known, fresh, unnamed, odd] = normalizeVoiceItems(
    [
      { ...base, type: 'got', personName: ' nimal ' },
      { ...base, type: 'gave', personName: 'Kamal' },
      { ...base, type: 'gave', personName: null },
      { ...base, type: 'toString', date: '2026-02-31' },
    ],
    accounts,
    categories,
    people,
    'LKR',
    '2026-12-28',
  );
  assert.deepEqual([known.personName, known.categoryId, known.uncertainFields], ['Nimal', '', []]);
  assert.equal(fresh.personName, 'Kamal');
  assert.equal(validateVoiceDraftItem(known, 'LKR', accounts, categories).ready, true);
  assert.ok(unnamed.uncertainFields.includes('person'));
  assert.ok(validateVoiceDraftItem(unnamed, 'LKR', accounts, categories).errors.person);
  assert.deepEqual([odd.type, odd.date], ['expense', '2026-12-28']);

  const saved = { id: 't', type: 'got' as const, amountMinor: 200000, accountId: 'acc-cash', personId: 'p-nimal', date: '2026-12-28', note: '', createdAt: '', updatedAt: '' };
  assert.equal(findDuplicateMatches(known, 'LKR', [saved], [], people).length, 1);
  assert.equal(findDuplicateMatches(fresh, 'LKR', [{ ...saved, type: 'gave' }], [], people).length, 0);
});

test('a recording with no sound in it is never sent', () => {
  // What a browser saves when the microphone stops straight away: a header and nothing else.
  assert.match(recordingProblem(110, 2000) ?? '', /No sound/);
  assert.match(recordingProblem(110, 50) ?? '', /too short/);
  assert.match(recordingProblem(9000, 300) ?? '', /too short/);
  assert.equal(recordingProblem(32174, 2000), null);
});

test('installments are only for something bought on a card', () => {
  const withCard: Account[] = [
    { ...accounts[1], id: 'acc-loan', name: 'Car lease', type: 'loan', openingBalanceMinor: -5_000_000 },
    ...accounts,
    { ...accounts[1], id: 'acc-card', name: 'Visa', type: 'card' },
  ];
  const say = (extra: RawServerVoiceItem) =>
    normalizeVoiceItems(
      [{ type: 'expense', amountMinor: 12_000_000, accountId: 'acc-card', categoryId: 'cat-food', date: '2026-12-28', note: 'Phone', installmentMonths: 12, ...extra }],
      withCard, categories, people, 'LKR', '2026-12-28',
    )[0];
  const check = (draft: VoiceDraftItem) => validateVoiceDraftItem(draft, 'LKR', withCard, categories);

  assert.equal(check(say({})).months, 12);
  assert.equal(check(say({ accountId: 'acc-bank' })).months, undefined);
  assert.equal(check(say({ type: 'income', categoryId: 'cat-repay' })).months, undefined);
  for (const odd of [1, 0, -3, 2.5, 1000, '12', null]) assert.equal(say({ installmentMonths: odd }).monthsInput, '');
  assert.match(check({ ...say({}), monthsInput: 'abc' }).errors.months ?? '', /months, or leave it blank/);
  assert.ok(check({ ...say({}), monthsInput: '' }).ready);
});

test('nothing is spent from a loan, but it can be paid', () => {
  const loan: Account = { ...accounts[1], id: 'acc-loan', name: 'Car lease', type: 'loan', openingBalanceMinor: -5_000_000 };
  const all = [loan, ...accounts];
  const say = (raw: RawServerVoiceItem) =>
    normalizeVoiceItems([{ amountMinor: 3_400_000, date: '2026-12-28', note: 'Lease', ...raw }], all, categories, people, 'LKR', '2026-12-28')[0];

  const spent = say({ type: 'expense', accountId: 'acc-loan', categoryId: 'cat-food' });
  assert.equal(spent.accountId, 'acc-cash');
  assert.ok(spent.uncertainFields.includes('account'));
  assert.equal(validateVoiceDraftItem({ ...spent, accountId: 'acc-loan' }, 'LKR', all, categories).errors.account, 'Choose an account.');

  const paid = say({ type: 'transfer', accountId: 'acc-bank', toAccountId: 'acc-loan' });
  assert.deepEqual([paid.accountId, paid.toAccountId], ['acc-bank', 'acc-loan']);
  assert.ok(validateVoiceDraftItem(paid, 'LKR', all, categories).ready);
  // Where it was paid from wasn't said.
  const half = say({ type: 'transfer', toAccountId: 'acc-loan' });
  assert.deepEqual([half.accountId, half.toAccountId], ['acc-cash', 'acc-loan']);
  assert.ok(half.uncertainFields.includes('account'));
});
