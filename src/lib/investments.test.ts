import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Account, Category, Investment, Transaction, TransactionDraft, TransactionType } from '../types';
import {
  applyInvestmentUpdates,
  computePortfolio,
  gainPercent,
  withNamedInvestments,
  withNewValue,
  type Holding,
} from './investments';
import {
  computeAccountBalances,
  computeMonthlySummary,
  filterAndSortTransactions,
  validateTransactionDraft,
} from './ledger';
import { investmentRow, prepareForUpload, transactionRow } from './ledgerRows';
import {
  parseAndValidateBackupJson,
  parseTransactionsCsv,
  serializeBackupJson,
  serializeTransactionsCsv,
} from './portability';
import { createSeedData } from './seed';
import {
  fillTrade,
  formatUnitPrice,
  formatUnits,
  lastTyped,
  parseScaled,
  priceOfUnit,
  scaledFromNumber,
  scaledToInputString,
  unitsForAmount,
  valueOfUnits,
  type TradeField,
} from './units';
import { applyInvestmentEdit, findDuplicateMatches, normalizeVoiceItems, validateVoiceDraftItem } from './voice';

const NOW = '2026-12-28T00:00:00.000Z';
const TODAY = '2026-12-28';

const ACCOUNTS: Account[] = [
  { id: 'cash', name: 'Cash', type: 'cash', color: 'ochre', openingBalanceMinor: 0, archived: false, createdAt: NOW, updatedAt: NOW },
  { id: 'bank', name: 'HNB', type: 'bank', color: 'blue', openingBalanceMinor: 10000000, archived: false, createdAt: NOW, updatedAt: NOW },
];
const CATEGORIES: Category[] = [
  { id: 'c-food', name: 'Food', kind: 'expense', isDefault: true, createdAt: NOW },
  { id: 'c-div', name: 'Dividends', kind: 'income', isDefault: false, createdAt: NOW },
];

const fund = (patch: Partial<Investment> = {}): Investment => ({
  id: 'fund', name: 'Growth Fund', kind: 'unit_trust', openingUnitsE4: 0, openingCostMinor: 0, gainMinor: 0, createdAt: NOW, updatedAt: NOW, ...patch,
});
const deposit = (patch: Partial<Investment> = {}): Investment => fund({ id: 'fd', name: 'Deposit', kind: 'fixed_deposit', ...patch });

let nextId = 0;
const entry = (
  type: TransactionType,
  amountMinor: number,
  units?: number,
  date = '2026-12-20',
  investmentId = units === undefined ? 'fd' : 'fund',
): Transaction => ({
  id: `t${(nextId += 1)}`, type, amountMinor, accountId: 'bank', investmentId, unitsE4: units === undefined ? undefined : units * 10000, date, note: '', createdAt: `2026-12-20T00:00:${String(nextId % 60).padStart(2, '0')}.000Z`, updatedAt: NOW,
});
const hold = (investment: Investment, txs: Transaction[] = [], today = TODAY): Holding =>
  computePortfolio([investment], txs, 'LKR', today).byId[investment.id];

describe('units and prices', () => {
  it('reads up to four decimals exactly, and refuses the rest', () => {
    const read = (raw: string) => { const r = parseScaled(raw, 'units'); return r.ok ? r.scaled : r.error; };
    assert.equal(read('1,976.2845'), 19762845);
    assert.equal(read(' 0.0001 '), 1);
    assert.equal(read('.5'), 5000);
    assert.equal(read('5.'), 50000);
    assert.equal(read('1.50000000'), 15000);
    assert.equal(read('900719925474.0991'), Number.MAX_SAFE_INTEGER);
    for (const bad of ['', '0', '1.23456', '-1', '1e5', 'abc', '900719925474.0992', '1.2.3']) assert.equal(typeof read(bad), 'string', bad);
    assert.ok(parseScaled('0', 'a price', { allowZero: true }).ok);
  });

  it('writes them back without losing or adding digits', () => {
    for (const raw of ['1976.2845', '0.0001', '12', '100.5', '900719925474.0991']) {
      const parsed = parseScaled(raw, 'units');
      assert.ok(parsed.ok);
      assert.equal(scaledToInputString(parsed.scaled), raw);
    }
    assert.equal(formatUnits(12505000), '1,250.5 units');
    assert.equal(formatUnits(10000), '1 unit');
    assert.equal(formatUnitPrice(253000, 'LKR'), '25.30');
    assert.equal(formatUnitPrice(253045, 'LKR'), '25.3045');
    assert.equal(formatUnitPrice(250000, 'JPY'), '25');
    assert.equal(scaledFromNumber(1976.2845), 19762845);
    for (const bad of [0, -5, Number.NaN, Infinity, '5', null, 0.00001, 1e300]) assert.equal(scaledFromNumber(bad), null);
  });

  it('multiplies and divides exactly, also far past what a number holds', () => {
    assert.equal(valueOfUnits(19762845, 253045, 'LKR'), 5000889); // 1,976.2845 × 25.3045 = 50,008.89…
    assert.equal(valueOfUnits(10_000_000_0000, 1234_5678, 'LKR'), 1_234_567_800_000);
    assert.equal(valueOfUnits(10000, 250000, 'JPY'), 25);
    assert.equal(priceOfUnit(5000000, 19762845, 'LKR'), 253000);
    assert.equal(unitsForAmount(5000000, 253045, 'LKR'), 19759331);
    assert.equal(valueOfUnits(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 'LKR'), Number.MAX_SAFE_INTEGER);
  });

  it('works out the one of amount, units and price that was typed longest ago', () => {
    const type = (steps: Array<[TradeField, string]>, start = { amountInput: '', unitsInput: '', priceInput: '' }, first: TradeField[] = ['price', 'amount', 'units']) => {
      let order = first;
      let inputs = start;
      for (const [field, value] of steps) {
        order = lastTyped(order, field);
        inputs = fillTrade({ ...inputs, [`${field}Input`]: value }, order, 'LKR');
      }
      return [inputs.amountInput, inputs.unitsInput, inputs.priceInput];
    };
    const priced = { amountInput: '', unitsInput: '', priceInput: '25' };
    assert.deepEqual(type([['amount', '1000']], priced), ['1000', '40', '25']);
    assert.deepEqual(type([['units', '40']], priced), ['1000', '40', '25']);
    // The bank charged a little more, so the price follows and the units stay.
    assert.deepEqual(type([['units', '40'], ['amount', '1010']], priced), ['1010', '40', '25.25']);
    assert.deepEqual(type([['amount', '1000'], ['units', '50']], priced), ['1000', '50', '20']);
    assert.deepEqual(type([['amount', '1000'], ['units', '50']]), ['1000', '50', '20']);
    assert.deepEqual(type([['units', '50'], ['price', '20']]), ['1000', '50', '20']);
    assert.deepEqual(type([['amount', '1000'], ['price', '']], priced), ['1000', '40', ''], 'clearing a field leaves it clear');
    // Editing a saved entry.
    const saved = { amountInput: '1000', unitsInput: '40', priceInput: '25' };
    assert.deepEqual(type([['price', '20']], saved, ['amount', 'units', 'price']), ['1000', '50', '20']);
    assert.deepEqual(type([['amount', '2000']], saved, ['amount', 'units', 'price']), ['2000', '40', '50']);
  });
});

describe('unit trusts and shares', () => {
  it('starts from the opening balance', () => {
    const h = hold(fund({ openingUnitsE4: 1000_0000, openingCostMinor: 2000000, unitPriceE4: 253045, valuedOn: '2026-12-01' }));
    assert.deepEqual([h.unitsE4, h.costMinor, h.valueMinor, h.gainMinor, h.realizedMinor], [10000000, 2000000, 2530450, 530450, 0]);
    assert.ok(h.held && !h.oversold);
    // Without a price there is nothing to gain or lose yet.
    const unpriced = hold(fund({ openingUnitsE4: 1000_0000, openingCostMinor: 2000000 }));
    assert.deepEqual([unpriced.valueMinor, unpriced.gainMinor, unpriced.valuedOn], [2000000, 0, '']);
  });

  it('averages the cost, and splits the gain into taken and still held', () => {
    const start = fund({ openingUnitsE4: 1000_0000, openingCostMinor: 2000000, unitPriceE4: 300000, valuedOn: '2026-12-25' });
    const h = hold(start, [entry('sell', 1400000, 500, '2026-12-22'), entry('buy', 3000000, 1000, '2026-12-21')]);
    // 2,000 units for 50,000 is 25 each. Selling 500 at 28 takes 12,500 of cost for 14,000.
    assert.deepEqual([h.unitsE4, h.costMinor, h.realizedMinor], [15000000, 3750000, 150000]);
    assert.deepEqual([h.valueMinor, h.gainMinor, h.priceE4], [4500000, 750000, 300000]);
    assert.equal(gainPercent(h.gainMinor, h.costMinor), 20);
    assert.equal(h.valueMinor - h.netInMinor, h.gainMinor + h.realizedMinor);
  });

  it('leaves no cost behind once everything is sold', () => {
    const h = hold(fund({ openingUnitsE4: 3_0000, openingCostMinor: 1000 }), [
      entry('sell', 400, 1, '2026-12-01'), entry('sell', 400, 1, '2026-12-02'), entry('sell', 400, 1, '2026-12-03'),
    ]);
    assert.deepEqual([h.unitsE4, h.costMinor, h.valueMinor, h.gainMinor, h.realizedMinor, h.held], [0, 0, 0, 0, 200, false]);
  });

  it('uses the latest price known, entered or paid', () => {
    const start = fund({ openingUnitsE4: 10_0000, openingCostMinor: 10000, unitPriceE4: 120000, valuedOn: '2026-12-10' });
    assert.equal(hold(start, [entry('buy', 11000, 10, '2026-12-05')]).priceE4, 120000);
    assert.equal(hold(start, [entry('buy', 11000, 10, '2026-12-10')]).priceE4, 120000, 'the entered price wins that day');
    const later = hold(start, [entry('buy', 13000, 10, '2026-12-11'), entry('buy', 14000, 10, '2026-12-11')]);
    assert.deepEqual([later.priceE4, later.valuedOn], [140000, '2026-12-11']);
    assert.equal(hold(fund({ unitPriceE4: 0, openingUnitsE4: 10_0000, openingCostMinor: 500, valuedOn: TODAY })).valueMinor, 0, 'worth nothing');
  });

  it('waits for entries dated later, and flags selling more than there was', () => {
    const h = hold(fund(), [entry('buy', 10000, 10, '2026-12-20'), entry('buy', 10000, 10, '2027-01-02')]);
    assert.deepEqual([h.unitsE4, h.entryCount, h.lastDate], [100000, 2, '2026-12-20']);
    const over = hold(fund(), [entry('buy', 10000, 10), entry('sell', 30000, 20)]);
    assert.deepEqual([over.oversold, over.unitsE4, over.costMinor], [true, 0, 0]);
    // Typed in the other way round on the same day.
    assert.equal(hold(fund(), [entry('sell', 5000, 5), entry('buy', 10000, 10)]).oversold, false);
  });
});

describe('fixed deposits and others without units', () => {
  it('follows money in, money out and the latest value', () => {
    const h = hold(deposit({ openingCostMinor: 100000, gainMinor: 8000 }), [entry('buy', 50000), entry('sell', 30000)]);
    assert.deepEqual([h.valueMinor, h.costMinor, h.gainMinor, h.realizedMinor], [128000, 120000, 8000, 0]);
  });

  it('counts what a matured deposit pays on top as a gain', () => {
    for (const gainMinor of [0, 8000]) {
      const h = hold(deposit({ openingCostMinor: 100000, gainMinor }), [entry('sell', 110000)]);
      assert.deepEqual([h.valueMinor, h.held, h.realizedMinor], [0, false, 10000]);
    }
    const partly = hold(deposit({ openingCostMinor: 100000, gainMinor: 30000 }), [entry('sell', 110000)]);
    assert.deepEqual([partly.valueMinor, partly.costMinor, partly.gainMinor, partly.realizedMinor], [20000, 0, 20000, 10000]);
  });

  it('takes a new value, whatever went in and out before', () => {
    for (const txs of [[], [entry('buy', 5000)], [entry('sell', 90000)], [entry('sell', 110000)]]) {
      for (const valueMinor of [0, 1, 250000]) {
        const before = hold(deposit({ openingCostMinor: 100000, gainMinor: 30000 }), txs);
        const updated = withNewValue(before, { valueMinor }, TODAY, NOW);
        const after = hold(updated, txs);
        assert.equal(after.valueMinor, valueMinor);
        assert.equal(after.gainMinor + after.realizedMinor, valueMinor - after.netInMinor);
        assert.equal(updated.valuedOn, TODAY);
      }
    }
    const priced = withNewValue(hold(fund({ openingUnitsE4: 10_0000 })), { priceE4: 270000 }, TODAY, NOW);
    assert.deepEqual([priced.unitPriceE4, priced.gainMinor], [270000, 0]);
  });
});

describe('the whole portfolio', () => {
  it('adds up, and keeps what is sold apart from what is held', () => {
    const items = [
      fund({ openingUnitsE4: 100_0000, openingCostMinor: 100000, unitPriceE4: 110000, valuedOn: '2026-12-01' }),
      deposit({ openingCostMinor: 500000 }),
      fund({ id: 'new', name: 'Just added' }),
      deposit({ id: 'old', name: 'Old deposit', openingCostMinor: 1000 }),
    ];
    const txs = [entry('income', 700, undefined, '2026-12-01', 'fund'), entry('sell', 1200, undefined, '2026-12-01', 'old')];
    const p = computePortfolio(items, txs, 'LKR', TODAY);
    assert.deepEqual(p.open.map((h) => h.investment.id), ['fd', 'fund', 'new']);
    assert.deepEqual(p.closed.map((h) => h.investment.id), ['old']);
    assert.deepEqual([p.valueMinor, p.costMinor, p.gainMinor, p.realizedMinor, p.incomeMinor], [610000, 600000, 10000, 200, 700]);
  });

  it('moves the account, but is not spending or income', () => {
    const txs = [entry('buy', 30000, 10), entry('sell', 5000, 1), entry('income', 700, undefined, '2026-12-20', 'fund')];
    assert.equal(computeAccountBalances(ACCOUNTS, txs, TODAY).bank, 10000000 - 30000 + 5000 + 700);
    const month = computeMonthlySummary(txs, '2026-12');
    assert.deepEqual([month.incomeMinor, month.expenseMinor], [700, 0]);
  });

  it('is found in History by name and by filter', () => {
    const filters = { query: '', type: 'all' as const, accountId: 'all', categoryId: 'all', personId: 'all', investmentId: 'all', month: 'all', sort: 'date-desc' as const };
    const txs = [entry('buy', 30000, 10), entry('buy', 100), { ...entry('expense', 100), investmentId: undefined }];
    const find = (patch: Partial<typeof filters>) =>
      filterAndSortTransactions(txs, { ...filters, ...patch }, {}, {}, {}, 'LKR', { fund: fund(), fd: deposit() }).length;
    assert.deepEqual([find({ query: 'growth' }), find({ investmentId: 'any' }), find({ investmentId: 'fd' }), find({ query: 'investment' }), find({})], [1, 2, 1, 2, 3]);
  });

  it('gives sample data that adds up', () => {
    const seed = createSeedData(TODAY);
    const p = computePortfolio(seed.investments, seed.transactions, 'LKR', TODAY);
    assert.equal(p.open.length, 2);
    assert.ok(p.gainMinor > 0 && p.open.every((h) => h.held && !h.oversold));
  });
});

describe('saving investments', () => {
  const draft: TransactionDraft = { type: 'sell', amountInput: '100', accountId: 'bank', toAccountId: '', categoryId: '', personId: '', investmentId: 'fund', unitsInput: '4', priceInput: '', date: TODAY, note: '' };
  const check = (patch: Partial<TransactionDraft>, investment: Investment | undefined, availableUnitsE4 = 50000) =>
    validateTransactionDraft({ ...draft, ...patch }, 'LKR', new Set(['bank']), new Set(), new Set(), { investment, availableUnitsE4 });

  it('checks the entry form', () => {
    assert.deepEqual(check({}, fund()), { errors: {}, amountMinor: 10000, unitsE4: 40000 });
    assert.match(check({ unitsInput: '6' }, fund()).errors.units ?? '', /only have 5 units/);
    assert.match(check({}, fund(), 0).errors.units ?? '', /opening balance/);
    assert.deepEqual(check({ type: 'buy', unitsInput: '6' }, fund()).errors, {});
    assert.ok(check({ unitsInput: '' }, fund()).errors.units);
    assert.ok(check({}, undefined).errors.investment);
    assert.deepEqual(check({ unitsInput: '' }, deposit()), { errors: {}, amountMinor: 10000, unitsE4: undefined });
  });

  it('never sends the database a shape it refuses', () => {
    const all = fund({ openingUnitsE4: 5, unitPriceE4: 6, gainMinor: 7 });
    assert.deepEqual([investmentRow.to(all).gain_minor, investmentRow.to(all).unit_price], [0, 6]);
    const plain = investmentRow.to({ ...all, kind: 'other' });
    assert.deepEqual([plain.opening_units, plain.unit_price, plain.gain_minor], [0, null, 7]);
    const tx = { ...entry('buy', 5, 2), categoryId: 'c-food', personId: 'p' };
    const sent = (type: TransactionType) => { const r = transactionRow.to({ ...tx, type }); return [r.investment_id, r.units, r.category_id, r.person_id]; };
    assert.deepEqual(sent('buy'), ['fund', 20000, null, null]);
    assert.deepEqual(sent('income'), ['fund', null, 'c-food', null]);
    assert.deepEqual(sent('expense'), [null, null, 'c-food', null]);
    assert.deepEqual(sent('gave'), [null, null, null, 'p']);
  });

  it('names entries whose investment is gone, but keeps the dividend', () => {
    const { data, skipped } = prepareForUpload({ institutions: [], accounts: ACCOUNTS, categories: CATEGORIES, transactions: [entry('buy', 5, 1), { ...entry('income', 5, 1), categoryId: 'c-div' }], budgets: [], recurring: [], goals: [], people: [], investments: [] });
    assert.equal(skipped.length, 1);
    assert.match(skipped[0], /investment no longer exists/);
    assert.deepEqual(data.transactions.map((t) => [t.type, t.investmentId]), [['income', undefined]]);
  });

  it('survives a backup, and older backups still open', () => {
    const data = { ...createSeedData(TODAY), settings: { id: 'app' as const, currency: 'LKR' as const, theme: 'light' as const, seeded: true } };
    const json = serializeBackupJson(data);
    const back = parseAndValidateBackupJson(json);
    assert.ok(back.ok);
    assert.deepEqual(back.backup.data.investments, JSON.parse(JSON.stringify(data.investments)));
    const old = JSON.parse(json);
    old.version = 3;
    delete old.data.investments;
    old.data.transactions = old.data.transactions.filter((t: Transaction) => !t.investmentId);
    const opened = parseAndValidateBackupJson(JSON.stringify(old));
    assert.ok(opened.ok);
    assert.deepEqual(opened.backup.data.investments, []);
    for (const [from, to] of [['"openingUnitsE4": 40000000', '"openingUnitsE4": 4.5'], ['"kind": "unit_trust"', '"kind": "crypto"'], ['"unitsE4": 5000000', '"unitsE4": -1']]) {
      assert.ok(json.includes(from));
      assert.equal(parseAndValidateBackupJson(json.replace(from, to)).ok, false, to);
    }
  });

  it('exports to CSV and reads itself back', () => {
    const items = [fund(), deposit()];
    const txs = [entry('buy', 5000000, 1976.2845), entry('sell', 100), { ...entry('income', 700, undefined, '2026-12-20', 'fund'), categoryId: 'c-div' }];
    const csv = serializeTransactionsCsv(txs, ACCOUNTS, CATEGORIES, [], items, 'LKR');
    const read = (text: string, known = items, ledger: Transaction[] = []) => parseTransactionsCsv(text, ACCOUNTS, CATEGORIES, [], known, ledger, 'LKR');
    assert.ok(read(csv, items, txs).valid.every((v) => v.isDuplicate));
    const fresh = read(csv, []);
    assert.deepEqual(fresh.errors, []);
    assert.deepEqual(fresh.valid.map((v) => [v.type, v.investmentName, v.investmentId, v.unitsE4, v.isDuplicate]), [
      ['buy', 'Growth Fund', undefined, 19762845, false],
      ['sell', 'Deposit', undefined, undefined, false],
      ['income', 'Growth Fund', undefined, undefined, false],
    ]);
    const bad = read(['date,type,amount,account,investment,units', '2026-12-01,buy,10,HNB,,5', '2026-12-01,buy,10,HNB,Growth Fund,', '2026-12-01,buy,10,HNB,Other,2', '2026-12-01,buy,10,HNB,other,'].join('\n'));
    assert.deepEqual(bad.errors.map((e) => e.rowNumber), [2, 3, 5]);
  });
});

describe('approving opening balances and prices', () => {
  const update = (type: 'opening' | 'price', investmentName: string, amountMinor: number, more = {}) => ({ type, investmentName, amountMinor, date: TODAY, ...more });

  it('adds only the investments that are not there yet', () => {
    let made = 0;
    const all = withNamedInvestments([fund()], [{ name: ' growth fund ', kind: 'other' }, { name: 'New ', kind: 'stock' }, { name: 'new', kind: 'other' }, { name: ' ', kind: 'other' }], () => `n${(made += 1)}`, NOW);
    assert.deepEqual(all.map((i) => [i.id, i.name, i.kind]), [['fund', 'Growth Fund', 'unit_trust'], ['n1', 'New', 'stock']]);
  });

  it('sets the opening balance first, whatever was said first', () => {
    const before = [fund(), deposit({ gainMinor: 500 })];
    const bought = [entry('buy', 253000, 100, TODAY), entry('buy', 20000)];
    const after = applyInvestmentUpdates(before, [
      update('price', 'Growth Fund', 0, { priceE4: 261000 }),
      update('price', 'Deposit', 130000),
      update('opening', 'Deposit', 100000),
      update('opening', 'growth fund', 4500000, { unitsE4: 2000_0000 }),
    ], bought, 'LKR', TODAY, NOW);
    const p = computePortfolio(after, bought, 'LKR', TODAY);
    assert.deepEqual([p.byId.fund.unitsE4, p.byId.fund.costMinor, p.byId.fund.valueMinor], [21000000, 4753000, 5481000]);
    assert.deepEqual([p.byId.fd.valueMinor, p.byId.fd.costMinor, p.byId.fd.gainMinor], [130000, 120000, 10000]);
  });

  it('leaves the others as they were', () => {
    const before = [fund(), deposit()];
    const after = applyInvestmentUpdates(before, [update('opening', 'Deposit', 5)], [], 'LKR', TODAY, NOW);
    assert.equal(after[0], before[0]);
    assert.notEqual(after[1], before[1]);
  });
});

describe('investments by voice', () => {
  const investments = [
    fund({ openingUnitsE4: 1000_0000, openingCostMinor: 2000000, unitPriceE4: 250000, valuedOn: '2026-12-01' }),
    deposit({ openingCostMinor: 100000 }),
  ];
  const holdings = Object.values(computePortfolio(investments, [], 'LKR', TODAY).byId);
  const hear = (...items: Array<Record<string, unknown>>) =>
    normalizeVoiceItems(items.map((i) => ({ date: TODAY, note: '', accountId: 'bank', uncertainFields: [], ...i })), ACCOUNTS, CATEGORIES, [], 'LKR', TODAY, holdings);
  const check = (drafts: ReturnType<typeof hear>, i = 0) => validateVoiceDraftItem(drafts[i], 'LKR', ACCOUNTS, CATEGORIES, holdings, drafts);

  it('works out the total from units and price, without calling it missing', () => {
    const drafts = hear({ type: 'buy', investmentName: 'growth fund', units: 100, unitPrice: 25.3, amountMinor: null, uncertainFields: ['amount'], question: null });
    const [d] = drafts;
    assert.deepEqual([d.investmentName, d.amountInput, d.unitsInput, d.priceInput], ['Growth Fund', '2530', '100', '25.3']);
    assert.deepEqual(d.uncertainFields, []);
    assert.deepEqual([check(drafts).ready, check(drafts).amountMinor, check(drafts).unitsE4], [true, 253000, 1000000]);
  });

  it('estimates units from the latest price, and says so', () => {
    const [d] = hear({ type: 'buy', investmentName: 'Growth Fund', amountMinor: 5000000 });
    assert.equal(d.unitsInput, '2000');
    assert.ok(d.uncertainFields.includes('units'));
    assert.match(d.question ?? '', /25\.00/);
    const drafts = hear({ type: 'buy', investmentName: 'Brand New', amountMinor: 5000000 });
    assert.equal(drafts[0].investmentKind, 'unit_trust');
    assert.ok(check(drafts).errors.units);
  });

  it('never makes up the money when only units were said', () => {
    const drafts = hear({ type: 'sell', investmentName: 'Growth Fund', units: 50, amountMinor: null });
    assert.equal(drafts[0].amountInput, '');
    assert.ok(check(drafts).errors.amount);
  });

  it('takes an opening balance, and warns before replacing one', () => {
    const drafts = hear(
      { type: 'opening', investmentName: 'Income Fund', units: 2000, unitPrice: 22.5, accountId: null },
      { type: 'price', investmentName: 'Income Fund', unitPrice: 26, accountId: null },
      { type: 'opening', investmentName: 'Growth Fund', units: 10, amountMinor: 5000, accountId: null },
    );
    assert.equal(drafts[0].amountInput, '45000');
    assert.deepEqual(drafts[0].uncertainFields, []);
    assert.deepEqual([check(drafts, 0).ready, check(drafts, 0).notice], [true, undefined]);
    assert.deepEqual([check(drafts, 1).ready, check(drafts, 1).priceE4], [true, 260000], 'a price for something added in the same note');
    assert.match(check(drafts, 2).notice ?? '', /1,000 units that cost LKR 20,000\.00/);
  });

  it('refuses a price or a sale for something that isn’t there', () => {
    assert.ok(check(hear({ type: 'price', investmentName: 'Nope', unitPrice: 5 })).errors.investment);
    assert.ok(check(hear({ type: 'sell', investmentName: 'Nope', units: 5, amountMinor: 100 })).errors.investment);
    assert.ok(check(hear({ type: 'buy', amountMinor: 100, units: 1 })).errors.investment);
    assert.match(check(hear({ type: 'sell', investmentName: 'Growth Fund', units: 1001, amountMinor: 100 })).errors.units ?? '', /only have 1,000 units/);
    assert.ok(check(hear({ type: 'price', investmentName: 'Growth Fund', unitPrice: 5, date: '2027-01-05' })).errors.date);
  });

  it('understands a total value, with or without units', () => {
    const units = hear({ type: 'price', investmentName: 'Growth Fund', amountMinor: 3000000 });
    assert.deepEqual([units[0].priceInput, check(units).ready, check(units).priceE4], ['30', true, 300000]);
    const plain = hear({ type: 'price', investmentName: 'Deposit', amountMinor: 108000 });
    assert.deepEqual([check(plain).ready, check(plain).amountMinor], [true, 108000]);
  });

  it('puts money in a deposit without asking for units', () => {
    const drafts = hear({ type: 'buy', investmentName: 'deposit', amountMinor: 50000, uncertainFields: ['units'] });
    assert.deepEqual([check(drafts).ready, drafts[0].uncertainFields], [true, []]);
    const fresh = hear({ type: 'buy', investmentName: 'NSB', investmentKind: 'fixed_deposit', amountMinor: 50000 });
    assert.ok(check(fresh).ready);
  });

  it('links a dividend to an investment that is there, and leaves the rest as income', () => {
    const [known, unknown] = hear(
      { type: 'income', investmentName: 'Growth Fund', amountMinor: 700, categoryId: 'c-div' },
      { type: 'income', investmentName: 'Nope', amountMinor: 700, categoryId: 'c-div' },
    );
    assert.deepEqual([known.investmentName, unknown.investmentName], ['Growth Fund', '']);
  });

  it('spots the same purchase twice', () => {
    const [d] = hear({ type: 'buy', investmentName: 'Growth Fund', units: 10, amountMinor: 25000 });
    const same = entry('buy', 25000, 10, TODAY);
    assert.equal(findDuplicateMatches(d, 'LKR', [same], [d], [], investments).length, 1);
    assert.equal(findDuplicateMatches(d, 'LKR', [{ ...same, investmentId: 'fd', accountId: 'cash' }], [d], [], investments).length, 0);
    assert.deepEqual(findDuplicateMatches(hear({ type: 'opening', investmentName: 'X', amountMinor: 25000, units: 1 })[0], 'LKR', [same], [], [], investments), []);
  });

  it('keeps the three figures together while a draft is edited', () => {
    const [d] = hear({ type: 'buy', investmentName: 'Growth Fund', units: 100, unitPrice: 25 });
    const more = applyInvestmentEdit({ ...d, amountInput: '3000' }, { amountInput: '3000' }, 'LKR', investments);
    assert.deepEqual([more.unitsInput, more.priceInput], ['100', '30']);
    const renamed = applyInvestmentEdit({ ...d, investmentName: 'Deposit' }, { investmentName: 'Deposit' }, 'LKR', investments);
    assert.equal(renamed.investmentKind, 'fixed_deposit');
  });
});
