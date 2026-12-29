import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatMinor } from './money';
import { parseHash, toHash, type AppLocation } from './navigation';

describe('page addresses', () => {
  it('round-trips every page and plan tab', () => {
    const locations: AppLocation[] = [
      { route: 'overview', planTab: 'budgets' },
      { route: 'transactions', planTab: 'budgets' },
      { route: 'accounts', planTab: 'budgets' },
      { route: 'plan', planTab: 'budgets' },
      { route: 'plan', planTab: 'recurring' },
      { route: 'plan', planTab: 'owed' },
      { route: 'plan', planTab: 'goals' },
      { route: 'reports', planTab: 'budgets' },
      { route: 'settings', planTab: 'budgets' },
    ];
    for (const location of locations) {
      assert.deepEqual(parseHash(toHash(location)), location);
    }
  });

  it('opens Home for empty and unknown addresses', () => {
    for (const hash of ['', '#', '#/', '#/nope', '#main-content', '#/constructor']) {
      assert.equal(parseHash(hash).route, 'overview', hash);
    }
  });

  it('opens Budgets when the plan tab is missing or unknown', () => {
    assert.deepEqual(parseHash('#/plan'), { route: 'plan', planTab: 'budgets' });
    assert.deepEqual(parseHash('#/plan/nope'), { route: 'plan', planTab: 'budgets' });
  });
});

describe('formatMinor hideCurrency', () => {
  it('drops the code but keeps sign, grouping and decimals', () => {
    assert.equal(formatMinor(-125050, 'LKR', { hideCurrency: true }), '−1,250.50');
    assert.equal(formatMinor(125050, 'LKR', { hideCurrency: true, showSign: true }), '+1,250.50');
    assert.equal(formatMinor(1200, 'JPY', { hideCurrency: true }), '1,200');
  });

  it('leaves the default format unchanged', () => {
    assert.equal(formatMinor(125050, 'LKR'), 'LKR 1,250.50');
  });
});
