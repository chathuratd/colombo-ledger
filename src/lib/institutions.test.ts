import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Account, Institution, Investment } from '../types';
import {
  describeContents,
  findInstitutionByName,
  groupByInstitution,
  initialsOf,
  joinSameNames,
  linkedTo,
} from './institutions';
import { computePortfolio } from './investments';
import { accountRow, investmentRow, prepareForUpload, type LedgerData } from './ledgerRows';
import { parseAndValidateBackupJson, serializeBackupJson } from './portability';
import { createSeedData } from './seed';

const NOW = '2026-12-30T00:00:00.000Z';
const TODAY = '2026-12-30';
const stamps = { createdAt: NOW, updatedAt: NOW };

const HNB: Institution = { id: 'hnb', name: 'HNB', ...stamps };
const NDB: Institution = { id: 'ndb', name: 'NDB', ...stamps };
const EMPTY: Institution = { id: 'cal', name: 'CAL', ...stamps };

const account = (id: string, patch: Partial<Account> = {}): Account => ({
  id, name: id, type: 'bank', color: 'blue', openingBalanceMinor: 0, archived: false, ...stamps, ...patch,
});
const investment = (id: string, patch: Partial<Investment> = {}): Investment => ({
  id, name: id, kind: 'fixed_deposit', openingUnitsE4: 0, openingCostMinor: 10_000_000, gainMinor: 0, ...stamps, ...patch,
});

const ACCOUNTS = [
  account('savings', { institutionId: 'hnb' }),
  account('card', { type: 'card', institutionId: 'hnb' }),
  account('old', { institutionId: 'hnb', archived: true }),
  account('wallet', { type: 'wallet' }),
  account('cash', { type: 'cash' }),
];
const INVESTMENTS = [
  investment('deposit', { institutionId: 'hnb' }),
  investment('fund', { kind: 'unit_trust', openingUnitsE4: 1_000_000, openingCostMinor: 5_000_000, unitPriceE4: 550_000, institutionId: 'ndb' }),
  investment('gold', { kind: 'other', openingCostMinor: 1000, institutionId: 'deleted-elsewhere' }),
];
const BALANCES = { savings: 10_000_000, card: -2_000_000, old: 999, wallet: 500, cash: 700 };

describe('one list of institutions', () => {
  const holdings = computePortfolio(INVESTMENTS, [], 'LKR', TODAY).open;

  it('adds up everything held at each one, largest first', () => {
    const { groups, unlinkedAccounts, unlinkedHoldings } = groupByInstitution([EMPTY, NDB, HNB], ACCOUNTS, holdings, BALANCES);
    assert.deepEqual(
      groups.map((g) => [g.institution.name, g.accountsMinor, g.cardsMinor, g.investmentsMinor, g.totalMinor]),
      [
        ['HNB', 10_000_000, -2_000_000, 10_000_000, 18_000_000],
        ['NDB', 0, 0, 550_000, 550_000],
        ['CAL', 0, 0, 0, 0],
      ],
    );
    // Cash can't be with a bank, so it isn't offered. A bank deleted elsewhere counts as none.
    assert.deepEqual(unlinkedAccounts.map((a) => a.id), ['wallet']);
    assert.deepEqual(unlinkedHoldings.map((h) => h.investment.id), ['gold']);
  });

  it('counts archived accounts before letting one be deleted', () => {
    assert.deepEqual(linkedTo('hnb', ACCOUNTS, INVESTMENTS).accounts.map((a) => a.id), ['savings', 'card', 'old']);
  });

  it('finds names whatever the capitals, and says what is inside', () => {
    assert.equal(findInstitutionByName([HNB, NDB], ' hnb ')?.id, 'hnb');
    assert.equal(findInstitutionByName([HNB], 'NDB'), undefined);
    assert.equal(describeContents([{ type: 'bank' }, { type: 'card' }, { type: 'loan' }], INVESTMENTS), '1 account · 1 card · 1 loan · 1 deposit · 2 investments');
    assert.equal(describeContents([], []), '');
    for (const [name, initials] of [['HNB', 'HNB'], ['Sampath Bank', 'SB'], ['commercial', 'C'], ['Bank of Ceylon', 'BO'], ['  NDB Wealth ', 'NW']]) {
      assert.equal(initialsOf(name), initials, name);
    }
  });

  it('joins the same name from the two old lists', () => {
    const twin: Institution = { id: 'hnb-2', name: 'hnb ', ...stamps };
    const { institutions, keptId } = joinSameNames([HNB, twin, NDB]);
    assert.deepEqual(institutions.map((i) => i.id), ['hnb', 'ndb']);
    assert.deepEqual([keptId('hnb-2'), keptId('ndb'), keptId('gone'), keptId(undefined)], ['hnb', 'ndb', undefined, undefined]);
  });
});

describe('saving and backups', () => {
  const ledger = (patch: Partial<LedgerData>): LedgerData => ({
    institutions: [], accounts: [], categories: [], transactions: [], budgets: [], recurring: [], goals: [], people: [], investments: [], investmentValues: [], installmentPlans: [], ...patch,
  });

  it('clears what the database would refuse', () => {
    assert.equal(accountRow.to(account('cash', { type: 'cash', institutionId: 'hnb' })).institution_id, null);
    assert.equal(accountRow.to(account('w', { type: 'wallet', institutionId: 'hnb' })).institution_id, 'hnb');
    const fund = investment('fund', { kind: 'unit_trust', interestRateBps: 900, interestTaxBps: 1000, interestPaidTo: TODAY, maturityDate: TODAY });
    const row = investmentRow.to(fund);
    assert.deepEqual([row.interest_rate_bps, row.interest_tax_bps, row.interest_paid_to, row.maturity_date], [null, null, null, null]);

    const { data } = prepareForUpload(
      ledger({
        institutions: [HNB, { ...HNB, id: 'hnb-2' }],
        accounts: [account('a', { institutionId: 'hnb-2' }), account('b', { institutionId: 'gone' })],
        investments: [
          fund,
          investment('d', { startDate: '2027-05-01', maturityDate: '2027-01-01', termValue: 6, maturityAccountId: 'gone', institutionId: 'hnb-2', interestPaidTo: 'soon' }),
        ],
      }),
    );
    assert.deepEqual(data.institutions.map((i) => i.id), ['hnb']);
    assert.deepEqual(data.accounts.map((a) => a.institutionId), ['hnb', undefined]);
    assert.equal(data.investments[0].interestTaxBps, undefined);
    const deposit = data.investments[1];
    assert.deepEqual(
      [deposit.institutionId, deposit.maturityDate, deposit.termValue, deposit.maturityAccountId, deposit.interestPaidTo],
      ['hnb', undefined, undefined, undefined, undefined],
    );
  });

  it('keeps every deposit detail between the app and the database', () => {
    const full = investment('d', {
      institutionId: 'hnb', interestRateBps: 1125, interestTaxBps: 1000, interestPaidTo: '2026-12-01', termValue: 12, termUnit: 'months',
      startDate: '2026-01-01', maturityDate: '2027-01-01', interestMethod: 'simple', interestPayout: 'monthly', reminderDaysBefore: 7,
      renewalMode: 'auto_principal', maturityAccountId: 'savings',
    });
    const back = investmentRow.from(investmentRow.to(full));
    assert.deepEqual(JSON.parse(JSON.stringify(back)), full);
  });

  it('round-trips backups, and opens ones from older versions', () => {
    const seed = {
      ...createSeedData(TODAY),
      settings: { id: 'app' as const, currency: 'LKR' as const, theme: 'light' as const, seeded: true },
    };
    const json = serializeBackupJson(seed);
    const open = (change: (raw: any) => void) => {
      const raw = JSON.parse(json);
      change(raw);
      return parseAndValidateBackupJson(JSON.stringify(raw));
    };

    const same = open(() => {});
    assert.ok(same.ok);
    assert.equal(same.backup.version, 8);
    assert.deepEqual(same.backup.data.institutions, seed.institutions);
    assert.deepEqual(same.backup.data.investments, seed.investments);

    assert.deepEqual(same.backup.data.investmentValues, seed.investmentValues);

    const v6 = open((raw) => {
      raw.version = 6;
      delete raw.data.investmentValues;
    });
    assert.ok(v6.ok);
    assert.deepEqual(v6.backup.data.investmentValues, []);

    const v5 = open((raw) => {
      raw.version = 5;
      for (const inst of raw.data.institutions) inst.kind = 'bank';
    });
    assert.ok(v5.ok);
    assert.deepEqual(v5.backup.data.institutions, seed.institutions);

    const v4 = open((raw) => {
      raw.version = 4;
      delete raw.data.institutions;
    });
    assert.ok(v4.ok);
    assert.deepEqual(v4.backup.data.institutions, []);

    const rate = (bps: unknown) => (raw: any) => {
      raw.data.investments.find((i: any) => i.kind === 'fixed_deposit').interestTaxBps = bps;
    };
    assert.equal(open(rate(9.5)).ok, false);
    assert.equal(open(rate(10_001)).ok, false);
  });
});
