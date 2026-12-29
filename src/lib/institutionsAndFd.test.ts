import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Account, Institution, Investment } from '../types';
import {
  bpsToInputString,
  calculateInterestMinor,
  computeFdEstimate,
  computeMaturityDate,
  formatFdTerm,
  formatRateBps,
  getDueFixedDeposits,
  nextFdMaturityDate,
  parseRateToBps,
  planAutoRenewals,
} from './fixedDeposits';
import {
  countInstitutionUse,
  findInstitutionByName,
  groupByBankInstitution,
  groupByInvestmentInstitution,
  institutionsOfKind,
} from './institutions';
import { computePortfolio } from './investments';
import { accountRow, investmentRow, prepareForUpload } from './ledgerRows';
import { parseAndValidateBackupJson, serializeBackupJson } from './portability';
import { createSeedData } from './seed';

const NOW = '2026-12-30T00:00:00.000Z';
const TODAY = '2026-12-30';

const BANK_HNB: Institution = { id: 'ins-hnb', name: 'HNB', kind: 'bank', createdAt: NOW, updatedAt: NOW };
const BANK_SAMPATH: Institution = { id: 'ins-sampath', name: 'Sampath Bank', kind: 'bank', createdAt: NOW, updatedAt: NOW };
const INV_CAL: Institution = { id: 'ins-cal', name: 'CAL', kind: 'investment', createdAt: NOW, updatedAt: NOW };
const INV_NDB: Institution = { id: 'ins-ndb', name: 'NDB Wealth', kind: 'investment', createdAt: NOW, updatedAt: NOW };
const INSTITUTIONS = [BANK_HNB, BANK_SAMPATH, INV_CAL, INV_NDB];

const ACCOUNTS: Account[] = [
  { id: 'acc-hnb-sav', name: 'HNB Savings', type: 'bank', color: 'blue', openingBalanceMinor: 10000000, institutionId: 'ins-hnb', archived: false, createdAt: NOW, updatedAt: NOW },
  { id: 'acc-hnb-card', name: 'HNB Credit Card', type: 'card', color: 'clay', openingBalanceMinor: -2000000, institutionId: 'ins-hnb', archived: false, createdAt: NOW, updatedAt: NOW },
  { id: 'acc-cash', name: 'Cash', type: 'cash', color: 'ochre', openingBalanceMinor: 500000, archived: false, createdAt: NOW, updatedAt: NOW },
];

const fd = (patch: Partial<Investment> = {}): Investment => ({
  id: 'inv-fd',
  name: 'HNB 1-Year FD',
  kind: 'fixed_deposit',
  openingUnitsE4: 0,
  openingCostMinor: 10000000, // LKR 100,000
  gainMinor: 0,
  institutionId: 'ins-hnb',
  interestRateBps: 1000, // 10%
  termValue: 12,
  termUnit: 'months',
  startDate: '2026-01-01',
  maturityDate: '2027-01-01',
  interestMethod: 'simple',
  interestPayout: 'at_maturity',
  reminderDaysBefore: 7,
  renewalMode: 'manual',
  maturityAccountId: 'acc-hnb-sav',
  createdAt: NOW,
  updatedAt: NOW,
  ...patch,
});

const ut = (patch: Partial<Investment> = {}): Investment => ({
  id: 'inv-ut',
  name: 'CAL Income Fund',
  kind: 'unit_trust',
  openingUnitsE4: 1000000,
  openingCostMinor: 5000000,
  unitPriceE4: 550000,
  gainMinor: 0,
  institutionId: 'ins-cal',
  createdAt: NOW,
  updatedAt: NOW,
  ...patch,
});

describe('fixed deposit rates and terms', () => {
  it('parses and formats basis-point rates exactly', () => {
    const ok = (raw: string) => {
      const r = parseRateToBps(raw);
      assert.ok(r.ok, raw);
      return r.bps;
    };
    assert.equal(ok('12.5'), 1250);
    assert.equal(ok('9.25%'), 925);
    assert.equal(ok('10'), 1000);
    assert.equal(ok('0'), 0);
    assert.equal(ok('.5'), 50);
    assert.equal(ok('12.5000'), 1250);
    for (const bad of ['', 'abc', '-1', '12.345', '1001']) {
      assert.equal(parseRateToBps(bad).ok, false, bad);
    }
    assert.equal(bpsToInputString(1250), '12.5');
    assert.equal(bpsToInputString(1000), '10');
    assert.equal(formatRateBps(925), '9.25%');
    assert.equal(formatFdTerm(1, 'years'), '1 year');
    assert.equal(formatFdTerm(12, 'months'), '12 months');
    assert.equal(formatFdTerm(100, 'days'), '100 days');
  });

  it('computes maturity dates with month-end and leap-year clamping', () => {
    assert.equal(computeMaturityDate('2026-01-31', 1, 'months'), '2026-02-28');
    assert.equal(computeMaturityDate('2024-02-29', 1, 'years'), '2025-02-28');
    assert.equal(computeMaturityDate('2026-03-01', 100, 'days'), '2026-06-09');
    assert.equal(computeMaturityDate('2026-06-15', 6, 'months'), '2026-12-15');
    assert.equal(computeMaturityDate('bad-date', 6, 'months'), '');
  });

  it('calculates simple and compound interest estimates accurately', () => {
    // 100,000 LKR at 10% for 365 days
    assert.equal(calculateInterestMinor(10000000, 1000, 365, 'simple', 'at_maturity'), 1000000);
    // Monthly compounding at 10%: 100,000 * ((1 + 0.1/12)^12 - 1) = 10,471.31 LKR
    assert.equal(calculateInterestMinor(10000000, 1000, 365, 'compound', 'monthly'), 1047131);
    assert.equal(calculateInterestMinor(10000000, 1000, 365, 'compound', 'at_maturity'), 1047131);
    // Quarterly compounding at 10%: 10,381.29 LKR
    assert.equal(calculateInterestMinor(10000000, 1000, 365, 'compound', 'quarterly'), 1038129);
    // Annual compounding at 10%: 10,000.00 LKR
    assert.equal(calculateInterestMinor(10000000, 1000, 365, 'compound', 'annually'), 1000000);
    assert.equal(calculateInterestMinor(10000000, 0, 365, 'simple', 'at_maturity'), 0);
    assert.equal(calculateInterestMinor(0, 1000, 365, 'simple', 'at_maturity'), 0);
  });
});

describe('FD estimates, reminders, and auto-renewal', () => {
  it('classifies maturing-soon, active, and matured deposits', () => {
    const soon = fd({ id: 'soon', maturityDate: '2027-01-01', reminderDaysBefore: 7 });
    const later = fd({ id: 'later', maturityDate: '2027-06-01', reminderDaysBefore: 7 });
    const past = fd({ id: 'past', maturityDate: '2026-12-25', startDate: '2025-12-25', reminderDaysBefore: 7 });
    const portfolio = computePortfolio([soon, later, past], [], 'LKR', TODAY);

    const soonEst = computeFdEstimate(portfolio.byId.soon, TODAY);
    assert.equal(soonEst.status, 'maturing-soon');
    assert.equal(soonEst.statusLabel, 'Matures in 2 days');
    assert.equal(soonEst.daysUntilMaturity, 2);
    assert.equal(soonEst.progressPercent, 99);
    assert.equal(soonEst.estimatedTotalInterestMinor, 1000000);

    assert.equal(computeFdEstimate(portfolio.byId.later, TODAY).status, 'active');

    const pastEst = computeFdEstimate(portfolio.byId.past, TODAY);
    assert.equal(pastEst.status, 'matured');
    assert.equal(pastEst.statusLabel, 'Matured 5 days ago');

    const due = getDueFixedDeposits(portfolio.open, TODAY);
    assert.deepEqual(due.map((d) => d.holding.investment.id), ['past', 'soon']);
  });

  it('auto-renews matured deposits according to renewalMode and leaves manual alone', () => {
    const manualFd = fd({ id: 'm', startDate: '2025-12-01', maturityDate: '2026-12-01', renewalMode: 'manual' });
    const principalFd = fd({ id: 'p', startDate: '2025-12-01', maturityDate: '2026-12-01', renewalMode: 'auto_principal' });
    const compoundFd = fd({
      id: 'c',
      startDate: '2025-12-01',
      maturityDate: '2026-12-01',
      interestMethod: 'simple',
      renewalMode: 'auto_principal_interest',
    });
    const portfolio = computePortfolio([manualFd, principalFd, compoundFd], [], 'LKR', TODAY);
    const plan = planAutoRenewals(portfolio.open, TODAY, NOW);

    assert.deepEqual(plan.updated.map((i) => i.id).sort(), ['c', 'p']);
    const renewedP = plan.updated.find((i) => i.id === 'p')!;
    assert.equal(renewedP.startDate, '2026-12-01');
    assert.equal(renewedP.maturityDate, '2027-12-01');
    assert.equal(renewedP.gainMinor, 0);
    assert.equal(plan.renewals.find((r) => r.investment.id === 'p')!.payoutInterestMinor, 1000000);

    const renewedC = plan.updated.find((i) => i.id === 'c')!;
    assert.equal(renewedC.startDate, '2026-12-01');
    assert.equal(renewedC.maturityDate, '2027-12-01');
    assert.equal(renewedC.gainMinor, 1000000);
    assert.equal(nextFdMaturityDate(renewedC), '2028-12-01');
  });

  it('rolls multiple missed terms cleanly up to today', () => {
    const quarterly = fd({
      id: 'q',
      termValue: 3,
      termUnit: 'months',
      startDate: '2026-01-01',
      maturityDate: '2026-04-01',
      renewalMode: 'auto_principal',
    });
    const portfolio = computePortfolio([quarterly], [], 'LKR', TODAY);
    const plan = planAutoRenewals(portfolio.open, TODAY, NOW);
    assert.equal(plan.renewals[0].termsRolled, 3); // Apr->Jul, Jul->Oct, Oct->Jan 2027
    assert.equal(plan.updated[0].maturityDate, '2027-01-01');
  });
});

describe('institutions separation and grouping', () => {
  it('keeps bank and investment institutions separate and groups correctly', () => {
    assert.deepEqual(institutionsOfKind(INSTITUTIONS, 'bank').map((i) => i.name), ['HNB', 'Sampath Bank']);
    assert.deepEqual(institutionsOfKind(INSTITUTIONS, 'investment').map((i) => i.name), ['CAL', 'NDB Wealth']);
    assert.equal(findInstitutionByName(INSTITUTIONS, 'cal', 'investment')?.id, 'ins-cal');
    assert.equal(findInstitutionByName(INSTITUTIONS, 'cal', 'bank'), undefined);

    const invs = [fd(), ut()];
    const portfolio = computePortfolio(invs, [], 'LKR', TODAY);
    const balances = { 'acc-hnb-sav': 10000000, 'acc-hnb-card': -2000000, 'acc-cash': 500000 };

    const bankGrouped = groupByBankInstitution(ACCOUNTS, portfolio.open, balances, INSTITUTIONS);
    assert.equal(bankGrouped.groups.length, 1);
    assert.equal(bankGrouped.groups[0].institution.id, 'ins-hnb');
    assert.equal(bankGrouped.groups[0].accountsBalanceMinor, 8000000);
    assert.equal(bankGrouped.groups[0].fdValueMinor, 10000000);
    assert.equal(bankGrouped.groups[0].totalMinor, 18000000);
    assert.deepEqual(bankGrouped.ungroupedAccounts.map((a) => a.id), ['acc-cash']);

    const invGrouped = groupByInvestmentInstitution(portfolio.open, INSTITUTIONS);
    assert.equal(invGrouped.groups.length, 1);
    assert.equal(invGrouped.groups[0].institution.id, 'ins-cal');
    assert.equal(invGrouped.ungrouped.length, 0);

    const hnbUse = countInstitutionUse('ins-hnb', ACCOUNTS, invs);
    assert.deepEqual(hnbUse, { accounts: 2, investments: 1, total: 3 });
  });
});

describe('database row sanitization and backups', () => {
  it('clears mismatched institutions and FD-only fields when uploading', () => {
    const cashWithBank: Account = { ...ACCOUNTS[2], institutionId: 'ins-hnb' };
    const bankWithInvInst: Account = { ...ACCOUNTS[0], institutionId: 'ins-cal' };
    const utWithBankAndFdFields = ut({
      institutionId: 'ins-hnb',
      interestRateBps: 900,
      maturityDate: '2027-01-01',
    });
    const badFdDates = fd({ startDate: '2027-05-01', maturityDate: '2027-01-01', termValue: 6, termUnit: undefined });

    assert.equal(accountRow.to(cashWithBank).institution_id, null);
    assert.equal(investmentRow.to(utWithBankAndFdFields).interest_rate_bps, null);

    const { data } = prepareForUpload({
      institutions: INSTITUTIONS,
      accounts: [cashWithBank, bankWithInvInst],
      categories: [],
      transactions: [],
      budgets: [],
      recurring: [],
      goals: [],
      people: [],
      investments: [utWithBankAndFdFields, badFdDates],
    });
    assert.equal(data.accounts[0].institutionId, undefined);
    assert.equal(data.accounts[1].institutionId, undefined);
    assert.equal(data.investments[0].institutionId, undefined);
    assert.equal(data.investments[0].interestRateBps, undefined);
    assert.equal(data.investments[1].maturityDate, undefined);
    assert.equal(data.investments[1].termValue, undefined);
  });

  it('round-trips version 5 backups and stays compatible with version 4 backups', () => {
    const seed = {
      ...createSeedData(TODAY),
      settings: { id: 'app' as const, currency: 'LKR' as const, theme: 'light' as const, seeded: true },
    };
    const json = serializeBackupJson(seed);
    const parsed = parseAndValidateBackupJson(json);
    assert.ok(parsed.ok);
    assert.equal(parsed.backup.version, 5);
    assert.deepEqual(parsed.backup.data.institutions, seed.institutions);
    assert.deepEqual(parsed.backup.data.investments, seed.investments);

    const v4 = JSON.parse(json);
    v4.version = 4;
    delete v4.data.institutions;
    const openedV4 = parseAndValidateBackupJson(JSON.stringify(v4));
    assert.ok(openedV4.ok);
    assert.deepEqual(openedV4.backup.data.institutions, []);

    const badRate = parseAndValidateBackupJson(json.replace('"interestRateBps": 950', '"interestRateBps": 9.5'));
    assert.equal(badRate.ok, false);
  });
});
