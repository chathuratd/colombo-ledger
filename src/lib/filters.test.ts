import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TransactionFilters } from '../types';
import { DEFAULT_FILTERS, filtersFromParams, filtersToParams } from './filters';
import { parseHash, parseStartAction, toHash } from './navigation';

describe('History filters in the address', () => {
  const everything: TransactionFilters = {
    query: 'rent & "gas" 50% ?#/ෙගෙදර',
    type: 'income',
    accountId: 'acc-1',
    categoryId: 'cat-food',
    personId: 'any',
    investmentId: 'inv-2',
    month: '2026-12',
    sort: 'amount-desc',
  };

  it('come back exactly as they were', () => {
    assert.deepEqual(filtersFromParams(filtersToParams(everything)), everything);
    const hash = toHash({ route: 'transactions', planTab: 'budgets', filters: everything });
    // The way a browser hands it back.
    assert.deepEqual(parseHash(new URL(hash, 'https://ledger.test/').hash).filters, everything);
  });

  it('only name what is on', () => {
    assert.equal(filtersToParams(DEFAULT_FILTERS), '');
    assert.equal(
      filtersToParams({ ...DEFAULT_FILTERS, query: 'rent', month: '2026-12' }),
      'q=rent&month=2026-12',
    );
    assert.equal(toHash({ route: 'transactions', planTab: 'budgets', filters: DEFAULT_FILTERS }), '#/history');
  });

  it('leave out anything unknown or impossible', () => {
    for (const text of ['type=banana', 'month=2026-13', 'month=all', 'sort=toString', 'account=', 'x=1', '%%%']) {
      assert.deepEqual(filtersFromParams(text), DEFAULT_FILTERS, text);
    }
    assert.equal(filtersFromParams('type=banana&sort=date-asc').sort, 'date-asc');
  });

  it('belong to History alone', () => {
    assert.equal(toHash({ route: 'reports', planTab: 'budgets', filters: everything }), '#/reports');
    assert.deepEqual(parseHash('#/plan/bills?type=income'), { route: 'plan', planTab: 'recurring' });
    assert.equal(parseHash('#/history').filters, undefined);
  });
});

describe('shortcuts on the app’s icon', () => {
  it('open a form on top of Home', () => {
    assert.equal(parseStartAction('#/add'), 'add');
    assert.equal(parseStartAction('#/voice'), 'voice');
    for (const hash of ['', '#/', '#/history', '#/add/1', '#/addition']) {
      assert.equal(parseStartAction(hash), undefined, hash);
    }
    assert.equal(parseHash('#/add').route, 'overview');
  });
});
