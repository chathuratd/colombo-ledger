import type { LedgerData } from './ledgerRows';
import type {
  Account,
  Budget,
  Category,
  InstallmentPlan,
  Institution,
  Investment,
  InvestmentValue,
  Person,
  RecurringRule,
  SavingsGoal,
  Transaction,
} from '../types';
import { monthEndIso, shiftIsoDate, shiftMonthKey, toLocalIsoDate } from './dates';
import { addMonths, nextOnDay } from './credit';
import { dueDayOf } from './planning';

export function createSeedData(todayIso: string = toLocalIsoDate()): LedgerData {
  const now = new Date().toISOString();
  const currentMonth = todayIso.slice(0, 7);
  const prevMonth = shiftMonthKey(currentMonth, -1);
  const twoMonthsAgo = shiftMonthKey(currentMonth, -2);

  const institutions: Institution[] = [
    {
      id: 'inst-sampath',
      name: 'Sampath Bank',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'inst-commercial',
      name: 'Commercial Bank',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'inst-ndb-wealth',
      name: 'NDB Wealth',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const accounts: Account[] = [
    {
      id: 'acc-cash',
      name: 'Cash Wallet',
      type: 'cash',
      color: 'ochre',
      openingBalanceMinor: 1850000, // LKR 18,500.00
      note: 'Everyday notes and coins',
      archived: false,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'acc-sampath',
      name: 'Sampath Salary',
      type: 'bank',
      color: 'blue',
      openingBalanceMinor: 24500000, // LKR 245,000.00
      note: 'Primary salary checking',
      archived: false,
      institutionId: 'inst-sampath',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'acc-card',
      name: 'Commercial Card',
      type: 'card',
      color: 'clay',
      openingBalanceMinor: -1240000, // -LKR 12,400.00
      archived: false,
      institutionId: 'inst-commercial',
      creditLimitMinor: 25000000, // LKR 250,000
      statementDay: 18,
      dueDay: 5,
      reminderDaysBefore: 3,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'acc-frimi',
      name: 'FriMi Wallet',
      type: 'wallet',
      color: 'violet',
      openingBalanceMinor: 3200000, // LKR 32,000.00
      note: 'Quick QR & bills',
      archived: false,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'acc-lease',
      name: 'Car lease',
      type: 'loan',
      color: 'plum',
      openingBalanceMinor: -96000000, // LKR 960,000 still to pay
      archived: false,
      institutionId: 'inst-commercial',
      paymentMinor: 3400000, // LKR 34,000 a month
      interestRateBps: 1450,
      dueDay: 25,
      nextDueDate: nextOnDay(25, todayIso),
      finalDueDate: addMonths(nextOnDay(25, todayIso), 33),
      reminderDaysBefore: 3,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const people: Person[] = [
    { id: 'per-nimal', name: 'Nimal', openingBalanceMinor: 0, createdAt: now, updatedAt: now },
    {
      id: 'per-ayesha',
      name: 'Ayesha',
      openingBalanceMinor: -150000, // You owe LKR 1,500
      note: 'My share of the birthday gift',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const categories: Category[] = [
    { id: 'cat-food', name: 'Food & Dining', kind: 'expense', isDefault: true, createdAt: now },
    { id: 'cat-transport', name: 'Transport', kind: 'expense', isDefault: true, createdAt: now },
    { id: 'cat-utilities', name: 'Bills & Utilities', kind: 'expense', isDefault: true, createdAt: now },
    { id: 'cat-groceries', name: 'Groceries', kind: 'expense', isDefault: true, createdAt: now },
    { id: 'cat-housing', name: 'Rent & Housing', kind: 'expense', isDefault: true, createdAt: now },
    { id: 'cat-health', name: 'Health', kind: 'expense', isDefault: true, createdAt: now },
    { id: 'cat-shopping', name: 'Shopping', kind: 'expense', isDefault: true, createdAt: now },
    { id: 'cat-other-exp', name: 'Other Expense', kind: 'expense', isDefault: true, createdAt: now },
    { id: 'cat-salary', name: 'Salary', kind: 'income', isDefault: true, createdAt: now },
    { id: 'cat-freelance', name: 'Freelance', kind: 'income', isDefault: true, createdAt: now },
    { id: 'cat-other-inc', name: 'Other Income', kind: 'income', isDefault: true, createdAt: now },
  ];

  const transactions: Transaction[] = [
    {
      id: 'tx-invest',
      type: 'buy',
      amountMinor: 1322500, // LKR 13,225
      accountId: 'acc-sampath',
      investmentId: 'inv-growth',
      unitsE4: 5000000, // 500 units at LKR 26.45
      date: shiftIsoDate(todayIso, -9),
      note: '',
      source: 'manual',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'tx-seed-1',
      type: 'expense',
      amountMinor: 45000,
      accountId: 'acc-cash',
      categoryId: 'cat-transport',
      date: todayIso,
      note: 'Tuk to work',
      source: 'manual',
      createdAt: `${todayIso}T08:15:00.000Z`,
      updatedAt: `${todayIso}T08:15:00.000Z`,
    },
    {
      id: 'tx-seed-2',
      type: 'expense',
      amountMinor: 85000,
      accountId: 'acc-cash',
      categoryId: 'cat-food',
      date: todayIso,
      note: 'Rice & curry lunch',
      source: 'manual',
      createdAt: `${todayIso}T12:40:00.000Z`,
      updatedAt: `${todayIso}T12:40:00.000Z`,
    },
    {
      id: 'tx-seed-3',
      type: 'expense',
      amountMinor: 350000,
      accountId: 'acc-sampath',
      categoryId: 'cat-utilities',
      date: shiftIsoDate(todayIso, -1),
      note: 'CEB electricity bill',
      source: 'manual',
      createdAt: `${shiftIsoDate(todayIso, -1)}T09:10:00.000Z`,
      updatedAt: `${shiftIsoDate(todayIso, -1)}T09:10:00.000Z`,
    },
    {
      id: 'tx-seed-4',
      type: 'got',
      amountMinor: 200000,
      accountId: 'acc-cash',
      personId: 'per-nimal',
      date: shiftIsoDate(todayIso, -1),
      note: 'Part of the concert tickets',
      source: 'manual',
      createdAt: `${shiftIsoDate(todayIso, -1)}T18:20:00.000Z`,
      updatedAt: `${shiftIsoDate(todayIso, -1)}T18:20:00.000Z`,
    },
    {
      id: 'tx-seed-5',
      type: 'transfer',
      amountMinor: 1000000,
      accountId: 'acc-sampath',
      toAccountId: 'acc-frimi',
      date: shiftIsoDate(todayIso, -2),
      note: 'Top up FriMi wallet',
      source: 'manual',
      createdAt: `${shiftIsoDate(todayIso, -2)}T10:00:00.000Z`,
      updatedAt: `${shiftIsoDate(todayIso, -2)}T10:00:00.000Z`,
    },
    {
      id: 'tx-seed-6',
      type: 'expense',
      amountMinor: 642000,
      accountId: 'acc-card',
      categoryId: 'cat-groceries',
      date: shiftIsoDate(todayIso, -3),
      note: 'Keells weekly groceries',
      source: 'manual',
      createdAt: `${shiftIsoDate(todayIso, -3)}T17:30:00.000Z`,
      updatedAt: `${shiftIsoDate(todayIso, -3)}T17:30:00.000Z`,
    },
    {
      id: 'tx-seed-7',
      type: 'expense',
      amountMinor: 280000,
      accountId: 'acc-frimi',
      categoryId: 'cat-utilities',
      date: shiftIsoDate(todayIso, -4),
      note: 'Dialog fiber broadband',
      source: 'manual',
      createdAt: `${shiftIsoDate(todayIso, -4)}T11:05:00.000Z`,
      updatedAt: `${shiftIsoDate(todayIso, -4)}T11:05:00.000Z`,
    },
    {
      id: 'tx-seed-8',
      type: 'income',
      amountMinor: 18500000,
      accountId: 'acc-sampath',
      categoryId: 'cat-salary',
      date: shiftIsoDate(todayIso, -6),
      note: 'Monthly salary',
      source: 'manual',
      createdAt: `${shiftIsoDate(todayIso, -6)}T09:00:00.000Z`,
      updatedAt: `${shiftIsoDate(todayIso, -6)}T09:00:00.000Z`,
    },
    {
      id: 'tx-seed-9',
      type: 'expense',
      amountMinor: 4200000,
      accountId: 'acc-sampath',
      categoryId: 'cat-housing',
      date: shiftIsoDate(todayIso, -7),
      note: 'Apartment rent',
      source: 'manual',
      createdAt: `${shiftIsoDate(todayIso, -7)}T08:00:00.000Z`,
      updatedAt: `${shiftIsoDate(todayIso, -7)}T08:00:00.000Z`,
    },
    {
      id: 'tx-seed-10',
      type: 'expense',
      amountMinor: 165000,
      accountId: 'acc-frimi',
      categoryId: 'cat-health',
      date: shiftIsoDate(todayIso, -9),
      note: 'Pharmacy essentials',
      source: 'manual',
      createdAt: `${shiftIsoDate(todayIso, -9)}T16:45:00.000Z`,
      updatedAt: `${shiftIsoDate(todayIso, -9)}T16:45:00.000Z`,
    },
    {
      id: 'tx-seed-11',
      type: 'gave',
      amountMinor: 500000,
      accountId: 'acc-frimi',
      personId: 'per-nimal',
      date: shiftIsoDate(todayIso, -5),
      note: 'Concert tickets',
      source: 'manual',
      createdAt: `${shiftIsoDate(todayIso, -5)}T19:30:00.000Z`,
      updatedAt: `${shiftIsoDate(todayIso, -5)}T19:30:00.000Z`,
    },
    // Prior month history for multi-month trend reports
    {
      id: 'tx-seed-p1',
      type: 'income',
      amountMinor: 18500000,
      accountId: 'acc-sampath',
      categoryId: 'cat-salary',
      date: `${prevMonth}-20`,
      note: 'Monthly salary',
      source: 'manual',
      createdAt: `${prevMonth}-20T09:00:00.000Z`,
      updatedAt: `${prevMonth}-20T09:00:00.000Z`,
    },
    {
      id: 'tx-seed-p2',
      type: 'expense',
      amountMinor: 4200000,
      accountId: 'acc-sampath',
      categoryId: 'cat-housing',
      date: `${prevMonth}-02`,
      note: 'Apartment rent',
      source: 'manual',
      createdAt: `${prevMonth}-02T08:30:00.000Z`,
      updatedAt: `${prevMonth}-02T08:30:00.000Z`,
    },
    {
      id: 'tx-seed-p3',
      type: 'expense',
      amountMinor: 1840000,
      accountId: 'acc-card',
      categoryId: 'cat-groceries',
      date: `${prevMonth}-14`,
      note: 'Monthly groceries',
      source: 'manual',
      createdAt: `${prevMonth}-14T18:00:00.000Z`,
      updatedAt: `${prevMonth}-14T18:00:00.000Z`,
    },
    {
      id: 'tx-seed-p4',
      type: 'expense',
      amountMinor: 920000,
      accountId: 'acc-cash',
      categoryId: 'cat-food',
      date: `${prevMonth}-18`,
      note: 'Dining out & lunches',
      source: 'manual',
      createdAt: `${prevMonth}-18T13:15:00.000Z`,
      updatedAt: `${prevMonth}-18T13:15:00.000Z`,
    },
    {
      id: 'tx-seed-p5',
      type: 'expense',
      amountMinor: 615000,
      accountId: 'acc-frimi',
      categoryId: 'cat-utilities',
      date: `${prevMonth}-24`,
      note: 'Electricity & broadband',
      source: 'manual',
      createdAt: `${prevMonth}-24T10:00:00.000Z`,
      updatedAt: `${prevMonth}-24T10:00:00.000Z`,
    },
    {
      id: 'tx-seed-p6',
      type: 'income',
      amountMinor: 2500000,
      accountId: 'acc-sampath',
      categoryId: 'cat-freelance',
      date: `${prevMonth}-26`,
      note: 'UI consulting milestone',
      source: 'manual',
      createdAt: `${prevMonth}-26T15:00:00.000Z`,
      updatedAt: `${prevMonth}-26T15:00:00.000Z`,
    },
    // Two months ago history
    {
      id: 'tx-seed-p7',
      type: 'income',
      amountMinor: 18000000,
      accountId: 'acc-sampath',
      categoryId: 'cat-salary',
      date: `${twoMonthsAgo}-21`,
      note: 'Monthly salary',
      source: 'manual',
      createdAt: `${twoMonthsAgo}-21T09:00:00.000Z`,
      updatedAt: `${twoMonthsAgo}-21T09:00:00.000Z`,
    },
    {
      id: 'tx-seed-p8',
      type: 'expense',
      amountMinor: 4200000,
      accountId: 'acc-sampath',
      categoryId: 'cat-housing',
      date: `${twoMonthsAgo}-03`,
      note: 'Apartment rent',
      source: 'manual',
      createdAt: `${twoMonthsAgo}-03T08:30:00.000Z`,
      updatedAt: `${twoMonthsAgo}-03T08:30:00.000Z`,
    },
    {
      id: 'tx-seed-p9',
      type: 'expense',
      amountMinor: 1520000,
      accountId: 'acc-card',
      categoryId: 'cat-groceries',
      date: `${twoMonthsAgo}-15`,
      note: 'Supermarket runs',
      source: 'manual',
      createdAt: `${twoMonthsAgo}-15T18:00:00.000Z`,
      updatedAt: `${twoMonthsAgo}-15T18:00:00.000Z`,
    },
    {
      id: 'tx-seed-p10',
      type: 'expense',
      amountMinor: 1180000,
      accountId: 'acc-card',
      categoryId: 'cat-shopping',
      date: `${twoMonthsAgo}-22`,
      note: 'Clothing & household',
      source: 'manual',
      createdAt: `${twoMonthsAgo}-22T14:20:00.000Z`,
      updatedAt: `${twoMonthsAgo}-22T14:20:00.000Z`,
    },
    {
      id: 'tx-seed-laptop',
      type: 'expense',
      amountMinor: 9600000,
      accountId: 'acc-card',
      categoryId: 'cat-shopping',
      date: `${twoMonthsAgo}-08`,
      note: 'Laptop',
      source: 'manual',
      createdAt: `${twoMonthsAgo}-08T09:00:00.000Z`,
      updatedAt: `${twoMonthsAgo}-08T09:00:00.000Z`,
    },
    {
      id: 'tx-seed-card1',
      type: 'transfer',
      amountMinor: 3560000,
      accountId: 'acc-sampath',
      toAccountId: 'acc-card',
      date: `${prevMonth}-04`,
      note: 'Commercial Card payment',
      source: 'manual',
      createdAt: `${prevMonth}-04T09:00:00.000Z`,
      updatedAt: `${prevMonth}-04T09:00:00.000Z`,
    },
  ];  // Last month's statement is paid once its day in this month has come.
  if (todayIso >= `${currentMonth}-04`) {
    transactions.push({
      id: 'tx-seed-card2',
      type: 'transfer',
      amountMinor: 3820000,
      accountId: 'acc-sampath',
      toAccountId: 'acc-card',
      date: `${currentMonth}-04`,
      note: 'Commercial Card payment',
      source: 'manual',
      createdAt: `${currentMonth}-04T09:00:00.000Z`,
      updatedAt: `${currentMonth}-04T09:00:00.000Z`,
    });
  }

  const installmentPlans: InstallmentPlan[] = [
    {
      id: 'plan-laptop',
      accountId: 'acc-card',
      transactionId: 'tx-seed-laptop',
      name: 'Laptop',
      amountMinor: 9600000,
      totalMinor: 9600000,
      months: 12,
      firstDate: `${twoMonthsAgo}-18`,
      createdAt: now,
      updatedAt: now,
    },
  ];


  // Current month category budgets (Bills & Utilities intentionally near-limit at 90%)
  const budgets: Budget[] = [
    {
      id: 'bud-utilities',
      categoryId: 'cat-utilities',
      month: currentMonth,
      limitMinor: 700000, // LKR 7,000 limit vs LKR 6,300 spent -> 90% Near limit
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'bud-groceries',
      categoryId: 'cat-groceries',
      month: currentMonth,
      limitMinor: 2000000, // LKR 20,000 limit vs LKR 6,420 spent
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'bud-food',
      categoryId: 'cat-food',
      month: currentMonth,
      limitMinor: 1200000, // LKR 12,000
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'bud-transport',
      categoryId: 'cat-transport',
      month: currentMonth,
      limitMinor: 800000, // LKR 8,000
      createdAt: now,
      updatedAt: now,
    },
  ];

  const recurring: RecurringRule[] = [
    {
      id: 'rec-water',
      title: 'NWSDB water bill',
      type: 'expense',
      amountMinor: 185000, // LKR 1,850
      accountId: 'acc-frimi',
      categoryId: 'cat-utilities',
      frequency: 'monthly',
      nextDueDate: shiftIsoDate(todayIso, 2),
      reminderDaysBefore: 5,
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'rec-mobile',
      title: 'Mobitel postpaid plan',
      type: 'expense',
      amountMinor: 245000, // LKR 2,450
      accountId: 'acc-card',
      categoryId: 'cat-utilities',
      frequency: 'monthly',
      nextDueDate: todayIso,
      reminderDaysBefore: 3,
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'rec-rent',
      title: 'Apartment rent',
      type: 'expense',
      amountMinor: 4200000, // LKR 42,000
      accountId: 'acc-sampath',
      categoryId: 'cat-housing',
      frequency: 'monthly',
      nextDueDate: shiftIsoDate(todayIso, 18),
      reminderDaysBefore: 5,
      active: true,
      lastPostedDate: shiftIsoDate(todayIso, -7),
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'rec-salary',
      title: 'Monthly salary',
      type: 'income',
      amountMinor: 18500000, // LKR 185,000
      accountId: 'acc-sampath',
      categoryId: 'cat-salary',
      frequency: 'monthly',
      nextDueDate: shiftIsoDate(todayIso, 24),
      reminderDaysBefore: 2,
      active: true,
      lastPostedDate: shiftIsoDate(todayIso, -6),
      createdAt: now,
      updatedAt: now,
    },
  ];

  const goals: SavingsGoal[] = [
    {
      id: 'goal-emergency',
      name: 'Emergency fund',
      targetMinor: 50000000, // LKR 500,000
      savedMinor: 21500000, // LKR 215,000
      targetDate: `${shiftMonthKey(currentMonth, 10)}-01`,
      accountId: 'acc-sampath',
      note: 'Six months of core expenses',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'goal-ella',
      name: 'Ella weekend trip',
      targetMinor: 6500000, // LKR 65,000
      savedMinor: 4200000, // LKR 42,000
      targetDate: `${shiftMonthKey(currentMonth, 2)}-15`,
      accountId: 'acc-frimi',
      note: 'Train tickets, stay, and hikes',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const investments: Investment[] = [
    {
      id: 'inv-growth',
      name: 'Growth Unit Trust',
      kind: 'unit_trust',
      openingUnitsE4: 40000000, // 4,000 units
      openingCostMinor: 9200000, // LKR 92,000
      unitPriceE4: 268450, // LKR 26.845
      gainMinor: 0,
      valuedOn: shiftIsoDate(todayIso, -1),
      note: 'Long-term savings',
      institutionId: 'inst-ndb-wealth',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'inv-deposit',
      name: 'One-year fixed deposit',
      kind: 'fixed_deposit',
      openingUnitsE4: 0,
      openingCostMinor: 10000000, // LKR 100,000
      gainMinor: 0,
      institutionId: 'inst-sampath',
      interestRateBps: 950, // 9.50%
      termValue: 12,
      termUnit: 'months',
      startDate: shiftIsoDate(todayIso, -180),
      maturityDate: shiftIsoDate(todayIso, 185),
      interestMethod: 'simple',
      interestPayout: 'at_maturity',
      interestTaxBps: 1000, // 10%
      reminderDaysBefore: 7,
      renewalMode: 'manual',
      maturityAccountId: 'acc-sampath',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const investmentValues: InvestmentValue[] = [
    { date: monthEndIso(twoMonthsAgo), unitPriceE4: 251200 },
    { date: monthEndIso(prevMonth), unitPriceE4: 259800 },
  ]
    // On the first of the month, yesterday's price above is the one for the month before.
    .filter(({ date }) => date < shiftIsoDate(todayIso, -1))
    .map((value) => ({ ...value, id: `inv-growth:${value.date}`, investmentId: 'inv-growth', gainMinor: 0 }));

  return {
    institutions,
    accounts,
    categories,
    transactions,
    budgets,
    recurring: recurring.map((rule) => ({ ...rule, dueDay: dueDayOf(rule) })),
    goals,
    people,
    investments,
    investmentValues,
    installmentPlans,
  };
}
