import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Account, AccountType, Institution, Investment, Person, Transaction } from '../types';
import { summarizeHome } from './homeSummary';
import { groupByInstitution } from './institutions';
import { computePortfolio } from './investments';
import { computeAccountBalances, computeNetWorth } from './ledger';
import { computeOwedSummary } from './owed';

const NOW = '2026-12-30T00:00:00.000Z';
const TODAY = '2026-12-30';
const stamps = { createdAt: NOW, updatedAt: NOW };

const account = (id: string, type: AccountType, openingBalanceMinor: number, more: Partial<Account> = {}): Account => ({
  id, name: id, type, color: 'teal', openingBalanceMinor, note: '', archived: false, ...stamps, ...more,
});
const bank = (name: string): Institution => ({ id: name, name, ...stamps });

function summarize({
  accounts = [],
  institutions = [],
  investments = [],
  people = [],
  transactions = [],
  laterMinor = 0,
}: {
  accounts?: Account[];
  institutions?: Institution[];
  investments?: Investment[];
  people?: Person[];
  transactions?: Transaction[];
  laterMinor?: number;
}) {
  const balances = computeAccountBalances(accounts, transactions, TODAY);
  const netWorth = computeNetWorth(accounts, balances, laterMinor);
  const portfolio = computePortfolio(investments, transactions, 'LKR', TODAY);
  const rows = summarizeHome(
    {
      accounts,
      balances,
      netWorth,
      portfolio,
      owed: computeOwedSummary(people, transactions, TODAY),
      banks: groupByInstitution(institutions, accounts, portfolio.open, balances),
    },
    'LKR',
  );
  return { rows, totalWorthMinor: netWorth.allOwedMinor + portfolio.valueMinor };
}

describe('What you have and owe, on Home', () => {
  it('adds up to the total worth', () => {
    const { rows, totalWorthMinor } = summarize({
      accounts: [
        account('Wallet', 'cash', 5_000_00),
        account('Savings', 'bank', 200_000_00, { institutionId: 'HNB' }),
        account('Visa', 'card', -80_000_00, { institutionId: 'HNB' }),
        account('Lease', 'loan', -900_000_00, { institutionId: 'LOLC' }),
      ],
      institutions: [bank('HNB'), bank('LOLC')],
      laterMinor: 72_000_00,
    });
    assert.deepEqual(
      rows.map(({ kind, note, minor }) => [kind, note.replaceAll('\u00a0', ' '), minor]),
      [
        ['accounts', '2 accounts', 205_000_00],
        ['cards', '1 card · 72,000.00 in later installments', -80_000_00],
        ['loans', '1 loan', -900_000_00],
        ['investments', 'Add what you hold', undefined],
        ['banks', 'HNB and LOLC', undefined],
      ],
    );
    assert.equal(rows.reduce((sum, row) => sum + (row.minor ?? 0), 0), totalWorthMinor);
  });

  it('counts an archived account only while something is left in it', () => {
    const { rows } = summarize({
      accounts: [
        account('Wallet', 'cash', 5_000_00),
        account('Old', 'bank', 1_000_00, { archived: true }),
        account('Older', 'bank', 0, { archived: true }),
      ],
    });
    assert.deepEqual([rows[0].note, rows[0].minor], ['2 accounts', 6_000_00]);
  });

  it('names two banks and counts the rest', () => {
    const names = ['HNB', 'LOLC', 'NDB', 'BOC'];
    const { rows } = summarize({
      accounts: names.map((name, i) => account(name, 'bank', (10 - i) * 1_000_00, { institutionId: name })),
      institutions: names.map(bank),
    });
    assert.equal(rows.find((row) => row.kind === 'banks')?.note, 'HNB, LOLC and 2 more');
  });

  it('says who owes whom', () => {
    const person = (name: string): Person => ({ id: name, name, openingBalanceMinor: 0, ...stamps });
    const entry = (type: 'gave' | 'got', personId: string, amountMinor: number): Transaction => ({
      id: personId, type, amountMinor, accountId: 'Wallet', personId, date: TODAY, note: '', source: 'manual', ...stamps,
    });
    const { rows } = summarize({
      accounts: [account('Wallet', 'cash', 5_000_00)],
      people: [person('Amal'), person('Nimal')],
      transactions: [entry('gave', 'Amal', 1_000_00), entry('got', 'Nimal', 400_00)],
    });
    const owed = rows.find((row) => row.kind === 'owed');
    assert.deepEqual([owed?.note, owed?.minor], ['1 owes you, you owe 1', 600_00]);
  });

  it('has no Banks line when there is only cash', () => {
    const { rows } = summarize({ accounts: [account('Wallet', 'cash', 5_000_00)] });
    assert.deepEqual(rows.map((row) => row.kind), ['accounts', 'investments']);
  });
});
