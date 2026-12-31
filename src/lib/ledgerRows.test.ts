import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Account } from '../types';
import { ACCOUNT_COLORS, accountColorOf, nextAccountColor } from './accountColors';
import {
  accountRow,
  budgetRow,
  categoryRow,
  goalRow,
  investmentRow,
  personRow,
  prepareForUpload,
  recurringRow,
  toLedgerPayload,
  transactionRow,
  type LedgerData,
} from './ledgerRows';
import { createSeedData } from './seed';

const NOW = '2026-12-28T10:00:00.000Z';

describe('database rows', () => {
  it('returns the same ledger after a round trip through the database format', () => {
    const seed = createSeedData('2026-12-28');
    // JSON, like the real request, so undefined and null behave as they will in use.
    const sent = JSON.parse(JSON.stringify(toLedgerPayload(seed))) as ReturnType<typeof toLedgerPayload>;
    const plain = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown;
    assert.deepEqual(plain(sent.accounts.map(accountRow.from)), plain(seed.accounts));
    assert.deepEqual(plain(sent.categories.map(categoryRow.from)), plain(seed.categories));
    assert.deepEqual(
      plain(sent.transactions.map(transactionRow.from)),
      plain(seed.transactions.map((t) => ({ ...t, source: t.source ?? 'manual' }))),
    );
    assert.deepEqual(plain(sent.budgets.map(budgetRow.from)), plain(seed.budgets));
    assert.deepEqual(plain(sent.recurring_rules.map(recurringRow.from)), plain(seed.recurring));
    assert.deepEqual(plain(sent.goals.map(goalRow.from)), plain(seed.goals));
    assert.deepEqual(plain(sent.people.map(personRow.from)), plain(seed.people));
    assert.deepEqual(plain(sent.investments.map(investmentRow.from)), plain(seed.investments));
  });

  it('gives every timestamp one format, so sorting them as text works', () => {
    const [cat] = createSeedData().categories;
    const fromDb = categoryRow.from({ ...categoryRow.to(cat), created_at: '2026-12-28T15:30:00.12+05:30' });
    assert.equal(fromDb.createdAt, '2026-12-28T10:00:00.120Z');
  });

  it('clears fields that do not belong to the entry type', () => {
    const base = { id: 't', amountMinor: 1, accountId: 'a', toAccountId: 'b', categoryId: 'c', personId: 'p', date: '2026-12-28', note: '', createdAt: NOW, updatedAt: NOW };
    assert.equal(transactionRow.to({ ...base, type: 'expense' }).to_account_id, null);
    assert.equal(transactionRow.to({ ...base, type: 'transfer' }).category_id, null);
    assert.equal(transactionRow.to({ ...base, type: 'income' }).person_id, null);
    const gave = transactionRow.to({ ...base, type: 'gave' });
    assert.deepEqual([gave.person_id, gave.category_id, gave.to_account_id], ['p', null, null]);
  });
});

describe('preparing old data for upload', () => {
  const seed = createSeedData('2026-12-28');

  it('changes nothing when everything still exists', () => {
    const { data, skipped } = prepareForUpload(seed);
    assert.deepEqual(skipped, []);
    assert.deepEqual(toLedgerPayload(data), toLedgerPayload(seed));
  });

  it('names what has to be left out, and keeps the rest', () => {
    const accounts = seed.accounts.filter((a) => a.id !== 'acc-card');
    const broken: LedgerData = {
      ...seed,
      accounts,
      categories: seed.categories.filter((c) => c.id !== 'cat-food'),
      goals: seed.goals.map((g) => ({ ...g, accountId: 'acc-card' })),
      transactions: [
        ...seed.transactions,
        { id: 'bad-date', type: 'expense', amountMinor: 5, accountId: 'acc-cash', date: '2026-02-31', note: 'Bad date', createdAt: NOW, updatedAt: NOW },
      ],
    };
    const { data, skipped } = prepareForUpload(broken);
    const lost = broken.transactions.length - data.transactions.length;
    assert.equal(lost, 1 + seed.transactions.filter((t) => t.accountId === 'acc-card' || t.toAccountId === 'acc-card').length);
    assert.equal(
      skipped.length,
      lost + (broken.recurring.length - data.recurring.length) + (broken.budgets.length - data.budgets.length) + broken.installmentPlans.length,
    );
    assert.ok(skipped.some((line) => line.includes('Bad date')));
    assert.ok(data.transactions.every((t) => t.categoryId !== 'cat-food' && t.accountId !== 'acc-card'));
    assert.ok(data.goals.length === seed.goals.length && data.goals.every((g) => !g.accountId));
  });

  it('leaves out money owed entries whose person is gone', () => {
    const { data, skipped } = prepareForUpload({ ...seed, people: [] });
    assert.equal(skipped.length, 2);
    assert.ok(data.transactions.every((t) => !t.personId));
  });

  it('keeps the latest of two budgets for the same category and month', () => {
    const [budget] = seed.budgets;
    const newer = { ...budget, id: 'newer', limitMinor: 1, updatedAt: '2099-01-01T00:00:00.000Z' };
    const { data } = prepareForUpload({ ...seed, budgets: [newer, budget] });
    assert.deepEqual(data.budgets.map((b) => b.id), ['newer']);
  });
});

describe('account colours', () => {
  const account = (type: Account['type'], color?: string) => ({ type, color });

  it('fits a colour to accounts saved before colours existed', () => {
    assert.equal(accountColorOf(account('bank')), 'blue');
    assert.equal(accountColorOf(account('card', 'not-a-colour')), 'clay');
    assert.equal(accountColorOf(account('card', 'plum')), 'plum');
  });

  it('offers an unused colour first', () => {
    const accounts = createSeedData().accounts;
    const next = nextAccountColor(accounts);
    assert.ok(!accounts.some((a) => a.color === next));
    const all = ACCOUNT_COLORS.map((c) => ({ ...accounts[0], color: c.value }));
    assert.ok(ACCOUNT_COLORS.some((c) => c.value === nextAccountColor(all)));
  });
});
