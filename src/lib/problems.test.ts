import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeProblem } from './problems';

describe('What to say when a page can’t be shown', () => {
  it('knows a part that didn’t arrive in Chrome, Firefox and Safari', () => {
    for (const message of [
      'Failed to fetch dynamically imported module: https://ledger.test/assets/ReportsView-1.js',
      'error loading dynamically imported module: https://ledger.test/assets/ReportsView-1.js',
      'Importing a module script failed.',
      'Unable to preload CSS for /assets/index.css',
    ]) {
      assert.equal(describeProblem(new TypeError(message), true).title, 'There’s a newer version', message);
      assert.equal(describeProblem(new TypeError(message), false).title, 'You’re offline', message);
    }
  });

  it('doesn’t blame the connection for anything else', () => {
    for (const error of [new Error('x is undefined'), 'text', null, undefined]) {
      assert.equal(describeProblem(error, false).title, 'Something went wrong');
    }
  });
});
