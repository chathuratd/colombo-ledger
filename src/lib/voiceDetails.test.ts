import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Account, Category, Institution, Investment, Transaction } from '../types';
import { termStart } from './fixedDeposits';
import { matchInstitution } from './institutions';
import { computePortfolio, withInvestmentDetails, withNamedInvestments } from './investments';
import {
  applyInvestmentEdit,
  findDuplicateMatches,
  normalizeVoiceItems,
  validateVoiceDraftItem,
  type RawServerVoiceItem,
} from './voice';

const TODAY = '2026-12-30';
const ACCOUNTS = [{ id: 'a', name: 'HNB', type: 'bank' }] as Account[];
const CATEGORIES = [{ id: 'c', name: 'Food', kind: 'expense' }] as Category[];
const BANKS = ['Sampath Bank', 'HNB', 'NDB Wealth', 'NDB Bank'].map((name, i) => ({ id: `b${i}`, name }) as Institution);
const deposit = (patch: Partial<Investment> = {}): Investment => ({
  id: 'fd', name: 'Sampath Bank fixed deposit', kind: 'fixed_deposit', openingUnitsE4: 0, openingCostMinor: 100_000_00,
  gainMinor: 0, institutionId: 'b0', createdAt: '2026-01-01T00:00:00Z', updatedAt: '', ...patch,
});
const read = (raws: RawServerVoiceItem[], investments: Investment[] = []) => {
  const holdings = Object.values(computePortfolio(investments, [], 'LKR', TODAY).byId);
  const drafts = normalizeVoiceItems(raws, ACCOUNTS, CATEGORIES, [], 'LKR', TODAY, holdings, BANKS);
  const checks = drafts.map((d) => validateVoiceDraftItem(d, 'LKR', ACCOUNTS, CATEGORIES, holdings, drafts));
  return { drafts, checks };
};
/** "I opened a fixed deposit with 500,000 at Sampath for one year at 10%, with 5% tax" */
const OPENED: RawServerVoiceItem = {
  type: 'buy', amountMinor: 500_000_00, accountId: 'a', investmentName: null, investmentKind: 'fixed_deposit',
  institutionName: 'Sampath', interestRate: 10, interestTax: 5, termValue: 1, termUnit: 'years', date: TODAY,
  uncertainFields: ['investment'], note: 'Fixed deposit', sourcePhrase: '',
};

describe('Voice: fixed deposits', () => {
  it('fills in everything that was said in one sentence', () => {
    const { drafts: [draft], checks: [check] } = read([OPENED]);
    assert.equal(draft.investmentName, 'Sampath Bank fixed deposit');
    assert.equal(draft.institutionName, 'Sampath Bank');
    assert.deepEqual(draft.uncertainFields, []);
    assert.equal(check.ready, true);
    assert.deepEqual(check.terms, {
      interestRateBps: 1000, interestTaxBps: 500, startDate: TODAY, maturityDate: '2027-12-30', termValue: 12,
      termUnit: 'months', interestMethod: undefined, interestPayout: undefined,
    });
  });

  it('never mixes a new deposit with one that is already there', () => {
    const { drafts } = read([OPENED, OPENED, { ...OPENED, investmentName: 'sampath bank fixed deposit' }], [deposit()]);
    assert.deepEqual(drafts.map((d) => d.investmentName), [
      'Sampath Bank fixed deposit 2', 'Sampath Bank fixed deposit 3', 'sampath bank fixed deposit 4',
    ]);
  });

  it('still adds to one that is there when no terms were said', () => {
    const plain = { type: 'buy', amountMinor: 5_000_00, accountId: 'a', investmentName: 'Sampath Bank fixed deposit', investmentKind: 'fixed_deposit', date: TODAY };
    const { drafts: [draft], checks: [check] } = read([plain], [deposit({ interestRateBps: 900 })]);
    assert.equal(draft.investmentName, 'Sampath Bank fixed deposit');
    assert.equal(check.ready, true);
    assert.equal(check.terms, undefined);
  });

  it('works out the start of one that is already held, or asks for it', () => {
    const held = { ...OPENED, type: 'opening', accountId: null, maturityDate: '2027-03-30', termValue: 6, termUnit: 'months' };
    assert.equal(read([held]).drafts[0].startDate, '2026-09-30');
    const { drafts: [unknown], checks: [check] } = read([{ ...held, maturityDate: null }]);
    assert.equal(unknown.startDate, '');
    assert.match(unknown.question ?? '', /When did it start/);
    assert.equal(check.ready, true);
    const answered = applyInvestmentEdit(unknown, { startDate: '2026-10-05' }, 'LKR', []);
    assert.equal(answered.maturityDate, '2027-04-05');
  });

  it('keeps what is known about one when only its opening balance is said', () => {
    const known = deposit({ interestRateBps: 950, startDate: '2026-06-01', maturityDate: '2027-06-01', interestMethod: 'simple', interestPayout: 'monthly' });
    const said = { type: 'opening', amountMinor: 120_000_00, investmentName: known.name, investmentKind: 'fixed_deposit', interestTax: 10, date: TODAY };
    const { checks: [check], drafts: [draft] } = read([said], [known]);
    assert.equal(draft.institutionName, 'Sampath Bank');
    assert.equal(check.terms?.interestRateBps, 950);
    assert.equal(check.terms?.interestTaxBps, 1000);
    assert.equal(check.terms?.maturityDate, '2027-06-01');
    assert.equal(check.terms?.interestPayout, 'monthly');
    assert.match(check.notice ?? '', /replaces the opening balance/);
  });

  it('keeps the days in step while editing', () => {
    const { drafts: [draft] } = read([OPENED]);
    const yesterday = applyInvestmentEdit(draft, { date: '2026-12-29' }, 'LKR', []);
    assert.deepEqual([yesterday.startDate, yesterday.maturityDate], ['2026-12-29', '2027-12-29']);
    const longer = applyInvestmentEdit(draft, { maturityDate: '2028-06-30' }, 'LKR', []);
    assert.deepEqual([longer.startDate, longer.term], [TODAY, { value: 18, unit: 'months' }]);
    const ownStart = applyInvestmentEdit(applyInvestmentEdit(draft, { startDate: '2027-01-02' }, 'LKR', []), { date: '2026-12-28' }, 'LKR', []);
    assert.equal(ownStart.startDate, '2027-01-02');
    assert.equal(ownStart.maturityDate, '2028-01-02');
  });

  it('refuses impossible terms, whoever wrote them', () => {
    const { drafts: [draft], checks: [check] } = read([{ ...OPENED, interestRate: 9.125, interestTax: 150, termValue: null, maturityDate: '2026-01-01' }]);
    assert.equal(check.ready, false);
    assert.deepEqual(Object.keys(check.errors).sort(), ['maturity', 'rate', 'tax']);
    assert.equal(draft.rateInput, '9.125');
    const odd = read([{ ...OPENED, interestRate: 'ten', interestTax: -4, termValue: 1.5, startDate: '2026-02-31', interestPlan: 'weekly' }]);
    assert.equal(odd.checks[0].ready, true);
    assert.equal(odd.checks[0].terms?.interestRateBps, undefined);
    assert.equal(odd.checks[0].terms?.startDate, TODAY);
  });

  it('puts the details on the new investment only, and never clears any', () => {
    const terms = read([OPENED]).checks[0].terms;
    const all = withNamedInvestments([deposit({ interestRateBps: 800 })], [{ name: 'New one', kind: 'fixed_deposit' }], () => 'new', '');
    const [old, added] = withInvestmentDetails(all, [{ investmentName: 'new ONE', details: { institutionId: 'b1', ...terms } }], 'now');
    assert.equal(old, all[0]);
    assert.equal(added.interestRateBps, 1000);
    assert.equal(added.institutionId, 'b1');
    assert.equal(added.interestMethod, undefined);
    const [same] = withInvestmentDetails(all, [{ investmentName: old.name, details: { institutionId: undefined } }], 'now');
    assert.equal(same, all[0]);
  });
});

describe('Voice: banks and new accounts', () => {
  it('finds the bank people mean, and doesn’t guess between two', () => {
    assert.equal(matchInstitution(BANKS, 'sampath')?.name, 'Sampath Bank');
    assert.equal(matchInstitution(BANKS, 'HNB Bank')?.name, 'HNB');
    assert.equal(matchInstitution(BANKS, 'NDB'), undefined);
    assert.equal(matchInstitution(BANKS, 'Samp'), undefined);
    assert.equal(matchInstitution(BANKS, ' '), undefined);
  });

  it('reads a new account, with or without a balance', () => {
    const { drafts, checks } = read([
      { type: 'account', newAccountName: 'Sampath savings', newAccountType: 'bank', institutionName: 'Sampath', amountMinor: 20_000_00, accountId: 'a' },
      { type: 'account', newAccountName: null, newAccountType: 'spaceship', institutionName: 'DFCC', amountMinor: null },
    ]);
    assert.deepEqual(drafts.map((d) => [d.accountName, d.accountType, d.institutionName]), [
      ['Sampath savings', 'bank', 'Sampath Bank'], ['DFCC', 'bank', 'DFCC'],
    ]);
    assert.deepEqual(drafts.map((d) => d.uncertainFields), [[], []]);
    assert.deepEqual(checks.map((c) => [c.ready, c.amountMinor]), [[true, 20_000_00], [true, 0]]);
    assert.deepEqual(findDuplicateMatches(drafts[0], 'LKR', [{ type: 'expense', amountMinor: 20_000_00 } as Transaction], drafts, []), []);
  });

  it('refuses a name that is taken', () => {
    const { checks } = read([
      { type: 'account', newAccountName: 'hnb' }, { type: 'account', newAccountName: 'Twice' }, { type: 'account', newAccountName: 'twice' }, { type: 'account' },
    ]);
    assert.deepEqual(checks.map((c) => Boolean(c.errors.accountName)), [true, true, true, true]);
  });

  it('keeps the company of a new unit trust, but not of one that is already there', () => {
    const buy = { type: 'buy', amountMinor: 2_530_00, units: 100, investmentName: 'Growth', investmentKind: 'unit_trust', institutionName: 'NDB Wealth', accountId: 'a', date: TODAY };
    assert.equal(read([buy]).drafts[0].institutionName, 'NDB Wealth');
    assert.equal(read([buy]).checks[0].terms, undefined);
  });
});

describe('The first day of a term', () => {
  it('is only given when it fits exactly', () => {
    assert.equal(termStart('2027-03-05', { value: 1, unit: 'years' }), '2026-03-05');
    assert.equal(termStart('2027-03-05', { value: 90, unit: 'days' }), '2026-12-05');
    assert.equal(termStart('2026-08-31', { value: 6, unit: 'months' }), '');
    assert.equal(termStart('', { value: 1, unit: 'years' }), '');
  });
});
