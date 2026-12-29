import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Investment, Transaction } from '../types';
import {
  addTerm,
  bpsToInputString,
  confirmClosing,
  confirmInterest,
  confirmRenewal,
  depositInfo,
  depositsDue,
  estimateInterest,
  formatRateBps,
  INTEREST_PLANS,
  interestPlanOf,
  interestUpTo,
  maturityText,
  nextMaturity,
  parseRateToBps,
  termBetween,
  type DepositChange,
} from './fixedDeposits';
import { computePortfolio } from './investments';

const ADDED = '2026-01-01T06:00:00.000Z';
const TODAY = '2026-12-30';

/** 100,000 at 10% for the year up to Jan 1, 2027. */
const fd = (patch: Partial<Investment> = {}): Investment => ({
  id: 'fd',
  name: 'HNB deposit',
  kind: 'fixed_deposit',
  openingUnitsE4: 0,
  openingCostMinor: 10_000_000,
  gainMinor: 0,
  interestRateBps: 1000,
  termValue: 12,
  termUnit: 'months',
  startDate: '2026-01-01',
  maturityDate: '2027-01-01',
  interestMethod: 'simple',
  interestPayout: 'at_maturity',
  createdAt: ADDED,
  updatedAt: ADDED,
  ...patch,
});
const monthly = (patch: Partial<Investment> = {}) => fd({ interestPayout: 'monthly', ...patch });

const income = (date: string, amountMinor: number): Transaction => ({
  id: `in-${date}`,
  type: 'income',
  amountMinor,
  accountId: 'acc',
  investmentId: 'fd',
  date,
  note: '',
  source: 'manual',
  createdAt: ADDED,
  updatedAt: ADDED,
});

const hold = (investment: Investment, transactions: Transaction[] = [], today = TODAY) =>
  computePortfolio([investment], transactions, 'LKR', today).byId.fd;

/** What the ledger holds once a change is saved. */
const after = (change: DepositChange, transactions: Transaction[] = [], today = TODAY) =>
  hold(
    change.investment,
    [
      ...transactions,
      ...change.entries.map((e, n) => ({ ...income(e.date, 0), ...e, id: `new-${n}` })),
    ],
    today,
  );

describe('rates', () => {
  it('reads and writes percentages exactly', () => {
    for (const [raw, bps] of [['12.5', 1250], ['9.25%', 925], ['10', 1000], ['0', 0], ['.5', 50], ['12.5000', 1250], [' 9 ', 900]] as const) {
      assert.deepEqual(parseRateToBps(raw), { ok: true, bps }, raw);
    }
    // A comma for the decimals must not turn 9.5% into 95%.
    for (const bad of ['', 'abc', '-1', '12.345', '1001', '9,5', '1,000']) {
      assert.equal(parseRateToBps(bad).ok, false, bad);
    }
    assert.equal(parseRateToBps('101', 100).ok, false);
    assert.equal(bpsToInputString(1250), '12.5');
    assert.equal(bpsToInputString(1000), '10');
    assert.equal(formatRateBps(905), '9.05%');
  });
});

describe('terms', () => {
  it('ends on the last day of shorter months, and in leap years', () => {
    assert.equal(addTerm('2026-01-31', { value: 1, unit: 'months' }), '2026-02-28');
    assert.equal(addTerm('2028-02-29', { value: 1, unit: 'years' }), '2029-02-28');
    assert.equal(addTerm('2026-10-31', { value: 4, unit: 'months' }), '2027-02-28');
    assert.equal(addTerm('2026-03-01', { value: 100, unit: 'days' }), '2026-06-09');
    assert.equal(addTerm('not a date', { value: 6, unit: 'months' }), '');
  });

  it('works the term back from two days', () => {
    assert.deepEqual(termBetween('2026-01-31', '2026-02-28'), { value: 1, unit: 'months' });
    assert.deepEqual(termBetween('2026-01-10', '2026-07-10'), { value: 6, unit: 'months' });
    assert.deepEqual(termBetween('2026-01-10', '2027-01-10', { value: 1, unit: 'years' }), { value: 1, unit: 'years' });
    assert.deepEqual(termBetween('2026-01-10', '2026-04-20', { value: 1, unit: 'years' }), { value: 100, unit: 'days' });
    assert.equal(termBetween('2026-01-10', '2026-01-10'), undefined);
  });

  it('suggests the same term again from the day it renewed', () => {
    assert.equal(nextMaturity(fd(), '2027-01-01'), '2028-01-01');
    assert.equal(nextMaturity(fd({ termValue: undefined, termUnit: undefined, maturityDate: '2026-07-01' }), '2026-07-01'), '2027-01-01');
    assert.equal(nextMaturity(fd({ termValue: undefined, termUnit: undefined, startDate: undefined }), '2027-01-01'), '2028-01-01');
  });
});

describe('interest estimates', () => {
  const plan = (id: string) => INTEREST_PLANS.find((p) => p.id === id)!;

  it('matches the usual formulas', () => {
    const net = (id: string, tax = 0) => estimateInterest(10_000_000, 1000, 365, plan(id), tax);
    assert.equal(net('at_maturity').netMinor, 1_000_000);
    assert.equal(net('added_monthly').netMinor, 1_047_131);
    assert.equal(net('added_quarterly').netMinor, 1_038_129);
    assert.equal(net('added_annually').netMinor, 1_000_000);
    assert.deepEqual(net('at_maturity', 1000), { grossMinor: 1_000_000, taxMinor: 100_000, netMinor: 900_000 });
    assert.equal(estimateInterest(10_000_000, 0, 365, plan('monthly')).netMinor, 0);
    assert.equal(estimateInterest(10_000_000, 1000, -5, plan('monthly')).netMinor, 0);
  });

  it('stays exact on very large deposits', () => {
    assert.equal(estimateInterest(9_007_199_254_740_991, 1, 365, plan('at_maturity')).netMinor, 900_719_925_474);
  });

  it('reads the old "compound, at maturity" choice the way it was counted', () => {
    assert.equal(interestPlanOf({ interestMethod: 'compound', interestPayout: 'at_maturity' }).id, 'added_monthly');
    assert.equal(interestPlanOf({}).id, 'at_maturity');
  });
});

describe('a deposit that pays at maturity', () => {
  it('stays at what was put in, with the interest shown apart', () => {
    const holding = hold(fd({ interestTaxBps: 1000 }));
    const info = depositInfo(holding, TODAY);
    assert.equal(holding.valueMinor, 10_000_000);
    assert.equal(holding.gainMinor, 0);
    assert.equal(info.interestSoFar?.netMinor, 895_069); // 363 of 365 days, less 10%
    assert.equal(info.next?.kind, 'maturity');
    assert.equal(info.next?.interest?.netMinor, 900_000);
    assert.equal(info.progressPercent, 99);
  });

  it('is brought up before it matures, and until it is dealt with', () => {
    const due = (patch: Partial<Investment>) => depositsDue([hold(fd(patch))], TODAY)[0];
    assert.equal(due({ maturityDate: '2027-01-01' }).step.isDue, false);
    assert.equal(maturityText(due({ maturityDate: '2027-01-01' }).info), 'Matures in 2 days');
    assert.equal(maturityText(due({ maturityDate: '2026-12-31' }).info), 'Matures tomorrow');
    assert.equal(due({ maturityDate: '2026-12-30' }).step.isDue, true);
    assert.equal(maturityText(due({ maturityDate: '2026-12-25' }).info), 'Matured 5 days ago');
    assert.equal(due({ maturityDate: '2027-02-01' }), undefined);
    assert.equal(due({ maturityDate: '2027-02-01', reminderDaysBefore: 60 }).step.isDue, false);
    assert.equal(maturityText(depositInfo(hold(fd({ maturityDate: '2027-06-01' })), TODAY)), 'Matures Jun 1, 2027');
  });

  it('says nothing about interest it can’t work out', () => {
    const info = depositInfo(hold(fd({ interestRateBps: undefined })), TODAY);
    assert.equal(info.interestSoFar, null);
    assert.equal(info.next?.interest, null);
    assert.equal(depositInfo(hold(fd({ maturityDate: undefined })), TODAY).next, null);
    assert.equal(depositInfo(hold(fd({ startDate: undefined, maturityDate: undefined })), TODAY).phase, 'open-ended');
  });
});

describe('a deposit that pays every month', () => {
  it('asks for one payment at a time, and only the last one at maturity', () => {
    let holding = hold(monthly({ maturityDate: '2026-04-01' }));
    const seen: string[] = [];
    const amounts: number[] = [];
    for (let guard = 0; guard < 10; guard += 1) {
      const [due] = depositsDue([holding], TODAY);
      seen.push(`${due.step.kind} ${due.step.date}`);
      amounts.push(due.step.interest!.netMinor);
      if (due.step.kind === 'maturity') break;
      holding = after(confirmInterest(holding, due.step, { amountMinor: 0, accountId: '', date: due.step.date }, undefined));
    }
    assert.deepEqual(seen, ['interest 2026-02-01', 'interest 2026-03-01', 'maturity 2026-04-01']);
    // 31, 28 and 31 days, so nothing is counted twice.
    assert.deepEqual(amounts, [84_932, 76_712, 84_932]);
  });

  it('doesn’t ask for payments from before it was added here', () => {
    const [due] = depositsDue([hold(monthly({ startDate: '2025-01-10', maturityDate: '2028-01-10', createdAt: '2026-11-20T06:00:00.000Z' }))], TODAY);
    assert.equal(due.step.date, '2026-12-10');
    assert.equal(due.step.interest?.netMinor, 82_192); // 30 days, not two years
  });

  it('notices a payment already added by hand, without mixing up the months', () => {
    const paid = monthly({ interestPaidTo: '2026-11-01' });
    const next = (transactions: Transaction[]) => depositInfo(hold(paid, transactions), TODAY).next!;
    assert.equal(next([]).date, '2026-12-01');
    assert.equal(next([income('2026-12-02', 80_000)]).recordedMinor, 80_000);
    // Last month's, paid in a few days late.
    assert.equal(next([income('2026-11-04', 80_000)]).recordedMinor, 0);
  });

  it('saves the payment and moves on', () => {
    const holding = hold(monthly({ interestPaidTo: '2026-11-01' }));
    const { next } = depositInfo(holding, TODAY);
    const change = confirmInterest(holding, next!, { amountMinor: 80_000, accountId: 'acc', date: '2026-12-02' }, 'cat');
    assert.deepEqual(change.entries, [
      { type: 'income', amountMinor: 80_000, accountId: 'acc', categoryId: 'cat', investmentId: 'fd', date: '2026-12-02', note: 'HNB deposit interest' },
    ]);
    const saved = after(change);
    assert.equal(saved.valueMinor, 10_000_000);
    assert.equal(saved.incomeMinor, 80_000);
    assert.equal(depositInfo(saved, TODAY).next?.date, '2027-01-01');
  });
});

describe('renewing and closing', () => {
  const matured = fd({ startDate: '2025-12-20', maturityDate: '2026-12-20', createdAt: '2025-12-20T06:00:00.000Z' });

  it('keeps the interest in the deposit, and counts the next term on all of it', () => {
    const renewed = after(
      confirmRenewal(hold(matured), { date: '2026-12-20', maturityDate: '2027-12-20', rateBps: 900, interestMinor: 1_000_000 }, 'cat'),
    );
    assert.equal(renewed.valueMinor, 11_000_000);
    assert.equal(renewed.gainMinor, 1_000_000);
    assert.equal(renewed.investment.interestRateBps, 900);
    assert.equal(renewed.investment.interestPaidTo, undefined);
    assert.equal(depositInfo(renewed, TODAY).next?.interest?.netMinor, 990_000);
    assert.equal(depositsDue([renewed], TODAY).length, 0);
  });

  it('pays everything out on closing, with the interest kept from earlier terms', () => {
    const renewed = after(
      confirmRenewal(hold(matured), { date: '2026-12-20', maturityDate: '2027-12-20', rateBps: 1000, interestMinor: 1_000_000 }, 'cat'),
    );
    const change = confirmClosing(renewed, { date: '2026-12-30', amountMinor: 30_000, accountId: 'acc' }, 'cat');
    assert.deepEqual(change.entries.map((e) => [e.type, e.amountMinor]), [['sell', 11_000_000], ['income', 30_000]]);
    const closed = after(change);
    assert.equal(closed.held, false);
    assert.equal(closed.valueMinor, 0);
    assert.equal(closed.realizedMinor, 1_000_000);
    assert.equal(depositInfo(closed, TODAY).phase, 'closed');
  });

  it('pays the interest into an account and starts the next term at the same amount', () => {
    const change = confirmRenewal(
      hold(matured),
      { date: '2026-12-20', maturityDate: '2027-06-20', rateBps: 1000, interestMinor: 900_000, accountId: 'acc' },
      undefined,
    );
    assert.deepEqual(change.entries.map((e) => [e.type, e.amountMinor, e.accountId]), [['income', 900_000, 'acc']]);
    const renewed = after(change);
    assert.equal(renewed.valueMinor, 10_000_000);
    assert.deepEqual([renewed.investment.termValue, renewed.investment.termUnit], [6, 'months']);
    // The interest just paid isn't taken for the new term's.
    assert.equal(depositInfo(renewed, TODAY).next?.recordedMinor, 0);
  });

  it('brings up each missed term in turn', () => {
    const old = hold(fd({ termValue: 3, startDate: '2026-03-20', maturityDate: '2026-06-20' }));
    const renewed = after(
      confirmRenewal(old, { date: '2026-06-20', maturityDate: nextMaturity(old.investment, '2026-06-20'), rateBps: 1000, interestMinor: 0 }, undefined),
    );
    assert.equal(depositsDue([renewed], TODAY)[0].step.date, '2026-09-20');
  });

  it('estimates only what was earned when it is closed early', () => {
    assert.equal(interestUpTo(hold(fd()), '2026-07-02')?.netMinor, 498_630); // 182 days
    assert.equal(interestUpTo(hold(fd()), '2030-01-01')?.netMinor, 1_000_000);
  });
});
