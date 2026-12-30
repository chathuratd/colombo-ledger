import assert from 'node:assert/strict';
import { test } from 'node:test';
import { needsCode } from './signInLevel.ts';

const token = (details: object) =>
  `x.${Buffer.from(JSON.stringify(details)).toString('base64url')}.x`;
const app = (status: string) => [{ status }];

test('a password alone is enough until an authenticator app is in use', () => {
  assert.equal(needsCode(token({ aal: 'aal1' }), undefined), false);
  assert.equal(needsCode(token({ aal: 'aal1' }), []), false);
  assert.equal(needsCode(token({ aal: 'aal1' }), app('unverified')), false);
});

test('from then on a code is needed, and once is enough', () => {
  assert.equal(needsCode(token({ aal: 'aal1' }), app('verified')), true);
  assert.equal(needsCode(token({ aal: 'aal2', email: 'නිමල්@example.com' }), app('verified')), false);
});

test('a token that can’t be read never counts as one with a code', () => {
  for (const bad of ['', 'x', 'x.%.x', token({}), token({ aal: ['aal2'] })]) {
    assert.equal(needsCode(bad, app('verified')), true, bad);
  }
});
