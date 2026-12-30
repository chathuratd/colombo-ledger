import type { FdInterestMethod, FdInterestPayout, FdTermUnit, Investment, Transaction } from '../types.ts';
import { formatDateWithYear, isCalendarDate, shiftIsoDate, toLocalIsoDate } from './dates.ts';
import type { Holding } from './investments.ts';
import { diffDaysIso } from './planning.ts';
import { mulDiv } from './units.ts';

export const DEFAULT_REMINDER_DAYS = 7;
export const MAX_TERM = 36_500;

/* ---------- Rates ---------- */

export type ParseRateResult = { ok: true; bps: number } | { ok: false; error: string };

/** Reads a percentage into exact basis points: "12.5" is 1250. */
export function parseRateToBps(raw: string, maxPercent = 1000): ParseRateResult {
  const cleaned = raw.replace(/\s/g, '').replace(/%$/, '');
  const match = /^(\d+)(?:\.(\d*))?$|^\.(\d+)$/.exec(cleaned);
  // A comma could mean 9.5 or 95, so it isn't guessed at.
  if (!match) return { ok: false, error: 'Enter a percentage, like 9.5.' };
  const fraction = (match[2] ?? match[3] ?? '').replace(/0+$/, '');
  if (fraction.length > 2) return { ok: false, error: 'Use at most 2 decimal places.' };
  const bps = Number(match[1] ?? '0') * 100 + Number(fraction.padEnd(2, '0'));
  if (bps > maxPercent * 100) return { ok: false, error: `Enter ${maxPercent}% or less.` };
  return { ok: true, bps };
}

export function bpsToInputString(bps: number): string {
  const fraction = String(bps % 100).padStart(2, '0').replace(/0+$/, '');
  return `${Math.floor(bps / 100)}${fraction && `.${fraction}`}`;
}

export const formatRateBps = (bps: number) => `${bpsToInputString(bps)}%`;

/* ---------- How interest is paid ---------- */

export interface InterestPlan {
  id: string;
  label: string;
  method: FdInterestMethod;
  payout: FdInterestPayout;
}

/** One choice instead of two that depend on each other. */
export const INTEREST_PLANS: InterestPlan[] = [
  { id: 'at_maturity', label: 'Paid at maturity', method: 'simple', payout: 'at_maturity' },
  { id: 'monthly', label: 'Paid every month', method: 'simple', payout: 'monthly' },
  { id: 'quarterly', label: 'Paid every 3 months', method: 'simple', payout: 'quarterly' },
  { id: 'annually', label: 'Paid every year', method: 'simple', payout: 'annually' },
  { id: 'added_monthly', label: 'Added every month', method: 'compound', payout: 'monthly' },
  { id: 'added_quarterly', label: 'Added every 3 months', method: 'compound', payout: 'quarterly' },
  { id: 'added_annually', label: 'Added every year', method: 'compound', payout: 'annually' },
];

export function interestPlanOf({
  interestMethod = 'simple',
  interestPayout = 'at_maturity',
}: Pick<Investment, 'interestMethod' | 'interestPayout'>): InterestPlan {
  return (
    INTEREST_PLANS.find((p) => p.method === interestMethod && p.payout === interestPayout) ??
    // "Compound, at maturity" was once a choice, and counted as added every month.
    INTEREST_PLANS.find((p) => p.id === 'added_monthly')!
  );
}

const MONTHS_BETWEEN: Record<FdInterestPayout, number> = {
  at_maturity: 0,
  monthly: 1,
  quarterly: 3,
  annually: 12,
};

/** Months between payments into an account, or 0 when nothing is paid before maturity. */
function payoutMonths(investment: Investment): number {
  const plan = interestPlanOf(investment);
  return plan.method === 'simple' ? MONTHS_BETWEEN[plan.payout] : 0;
}

/* ---------- Terms ---------- */

export interface Term {
  value: number;
  unit: FdTermUnit;
}

/** The day a term ends. Shorter months use their last day, so Jan 31 plus a month is Feb 28. */
export function addTerm(startIso: string, { value, unit }: Term): string {
  if (!isCalendarDate(startIso) || !Number.isInteger(value) || value < 1) return '';
  if (unit === 'days') return shiftIsoDate(startIso, value);
  const [year, month, day] = startIso.split('-').map(Number);
  const months = month - 1 + (unit === 'years' ? value * 12 : value);
  const lastDay = new Date(year, months + 1, 0).getDate();
  return toLocalIsoDate(new Date(year, months, Math.min(day, lastDay)));
}

/** The day a term that ends on `endIso` began, or an empty string when no day fits exactly. */
export function termStart(endIso: string, { value, unit }: Term): string {
  if (!isCalendarDate(endIso) || !Number.isInteger(value) || value < 1) return '';
  if (unit === 'days') return shiftIsoDate(endIso, -value);
  const [year, month, day] = endIso.split('-').map(Number);
  const start = toLocalIsoDate(new Date(year, month - 1 - (unit === 'years' ? value * 12 : value), day));
  return addTerm(start, { value, unit }) === endIso ? start : '';
}

/** The term between two days: the current one while it still fits, else whole months, else days. */
export function termBetween(startIso: string, endIso: string, current?: Term): Term | undefined {
  if (!isCalendarDate(startIso) || !isCalendarDate(endIso) || endIso <= startIso) return undefined;
  if (current && addTerm(startIso, current) === endIso) return current;
  const [y1, m1] = startIso.split('-').map(Number);
  const [y2, m2] = endIso.split('-').map(Number);
  const inMonths: Term = { value: (y2 - y1) * 12 + m2 - m1, unit: 'months' };
  if (addTerm(startIso, inMonths) === endIso) return inMonths;
  return { value: diffDaysIso(startIso, endIso), unit: 'days' };
}

const termOf = ({ termValue, termUnit }: Investment): Term | undefined =>
  termValue && termUnit ? { value: termValue, unit: termUnit } : undefined;

const datesOf = (investment: Investment) => ({
  start: isCalendarDate(investment.startDate) ? investment.startDate : '',
  maturity: isCalendarDate(investment.maturityDate) ? investment.maturityDate : '',
});

/** When it would mature again if it renewed on `dateIso`: the same term, or a year. */
export function nextMaturity(investment: Investment, dateIso: string): string {
  const { start, maturity } = datesOf(investment);
  const term = termBetween(start, maturity, termOf(investment)) ?? termOf(investment);
  return addTerm(dateIso, term ?? { value: 1, unit: 'years' });
}

/* ---------- Interest ---------- */

export interface Interest {
  grossMinor: number;
  taxMinor: number;
  /** What reaches the person. */
  netMinor: number;
}

/** An estimate. Banks count days in their own ways, so the person can always change the amount. */
export function estimateInterest(
  principalMinor: number,
  rateBps: number,
  days: number,
  plan: Pick<InterestPlan, 'method' | 'payout'>,
  taxBps = 0,
): Interest {
  let grossMinor = 0;
  if (principalMinor > 0 && rateBps > 0 && days > 0) {
    if (plan.method === 'simple') {
      grossMinor = mulDiv(principalMinor, rateBps * days, 10_000 * 365);
    } else {
      const timesPerYear = 12 / (MONTHS_BETWEEN[plan.payout] || 1);
      const growth = (1 + rateBps / 10_000 / timesPerYear) ** ((timesPerYear * days) / 365);
      grossMinor = Math.max(0, Math.round(principalMinor * (growth - 1)));
    }
  }
  const taxMinor = mulDiv(grossMinor, taxBps, 10_000);
  return { grossMinor, taxMinor, netMinor: grossMinor - taxMinor };
}

/** The days interest is paid into an account during the term, up to but not on maturity. */
function* payoutDates(investment: Investment): Generator<string> {
  const step = payoutMonths(investment);
  const { start, maturity } = datesOf(investment);
  if (!step || !start) return;
  for (let value = step; value <= 1200; value += step) {
    const date = addTerm(start, { value, unit: 'months' });
    if (maturity && date >= maturity) return;
    yield date;
  }
}

/** The day interest was last dealt with. What came after it is still to be paid. */
function settledTo(investment: Investment): string {
  const { start } = datesOf(investment);
  // An earlier day is from before the start date was changed.
  if (isCalendarDate(investment.interestPaidTo) && investment.interestPaidTo >= start) {
    return investment.interestPaidTo;
  }
  // Payments from before it was added here belong to the time before the ledger.
  const addedOn = toLocalIsoDate(new Date(investment.createdAt));
  let settled = start;
  for (const date of payoutDates(investment)) {
    if (date >= addedOn) break;
    settled = date;
  }
  return settled;
}

/** Interest from when it was last paid up to a day, or null when the rate or start isn't known. */
export function interestUpTo({ investment, valueMinor }: Holding, dateIso: string): Interest | null {
  const { start, maturity } = datesOf(investment);
  if (investment.interestRateBps === undefined || !start) return null;
  const until = maturity && maturity < dateIso ? maturity : dateIso;
  return estimateInterest(
    valueMinor,
    investment.interestRateBps,
    diffDaysIso(settledTo(investment), until),
    interestPlanOf(investment),
    investment.interestTaxBps,
  );
}

/* ---------- What happens next ---------- */

/** Interest paid during the term, or the end of the term. Nothing is saved until it is confirmed. */
export interface DepositStep {
  kind: 'interest' | 'maturity';
  /** The first day its interest counts from, or empty when that isn't known. */
  from: string;
  date: string;
  /** Its day has come, so it can be confirmed. */
  isDue: boolean;
  interest: Interest | null;
  /** Interest entries for this deposit already added by hand around that day. */
  recordedMinor: number;
}

export interface DepositInfo {
  startDate: string;
  maturityDate: string;
  phase: 'closed' | 'open-ended' | 'running' | 'soon' | 'matured';
  daysToMaturity: number | null;
  progressPercent: number | null;
  /** Since it was last paid, after tax. Shown beside the deposit and never counted in a total. */
  interestSoFar: Interest | null;
  /** The next one, whether it is due yet or not. */
  next: DepositStep | null;
}

const RECORDED_EARLY_DAYS = 7;

function nextStep(holding: Holding, maturity: string, todayIso: string): DepositStep | null {
  const settled = settledTo(holding.investment);
  let date = '';
  for (const payout of payoutDates(holding.investment)) {
    if (payout > settled) {
      date = payout;
      break;
    }
  }
  const kind = date ? 'interest' : 'maturity';
  date ||= maturity;
  if (!date) return null;
  const earliest = shiftIsoDate(date, -RECORDED_EARLY_DAYS);
  return {
    kind,
    from: settled,
    date,
    isDue: date <= todayIso,
    interest: interestUpTo(holding, date),
    recordedMinor: holding.incomeEntries.reduce(
      (sum, entry) => (entry.date >= earliest && entry.date > settled ? sum + entry.amountMinor : sum),
      0,
    ),
  };
}

export function depositInfo(holding: Holding, todayIso: string = toLocalIsoDate()): DepositInfo {
  const { investment, held } = holding;
  const { start, maturity } = datesOf(investment);
  if (!held) {
    return {
      startDate: start,
      maturityDate: maturity,
      phase: 'closed',
      daysToMaturity: null,
      progressPercent: null,
      interestSoFar: null,
      next: null,
    };
  }
  const daysToMaturity = maturity ? diffDaysIso(todayIso, maturity) : null;
  const totalDays = start && maturity > start ? diffDaysIso(start, maturity) : 0;
  const elapsed = totalDays - Math.max(0, daysToMaturity ?? 0);
  return {
    startDate: start,
    maturityDate: maturity,
    phase:
      daysToMaturity === null
        ? 'open-ended'
        : daysToMaturity <= 0
          ? 'matured'
          : daysToMaturity <= (investment.reminderDaysBefore ?? DEFAULT_REMINDER_DAYS)
            ? 'soon'
            : 'running',
    daysToMaturity,
    progressPercent: totalDays > 0 ? Math.max(0, Math.round((elapsed / totalDays) * 100)) : null,
    interestSoFar: interestUpTo(holding, todayIso),
    next: nextStep(holding, maturity, todayIso),
  };
}

export interface DepositDue {
  holding: Holding;
  info: DepositInfo;
  step: DepositStep;
}

/** Deposits with interest to confirm, or that have matured or soon will. Oldest first. */
export function depositsDue(holdings: Holding[], todayIso: string = toLocalIsoDate()): DepositDue[] {
  return holdings
    .filter((h) => h.investment.kind === 'fixed_deposit' && h.held)
    .flatMap((holding): DepositDue[] => {
      const info = depositInfo(holding, todayIso);
      const step = info.next;
      return step && (step.isDue || (step.kind === 'maturity' && info.phase === 'soon'))
        ? [{ holding, info, step }]
        : [];
    })
    .sort(
      (a, b) =>
        a.step.date.localeCompare(b.step.date) ||
        a.holding.investment.name.localeCompare(b.holding.investment.name),
    );
}

const inDays = (days: number) => (days === 1 ? 'tomorrow' : `in ${days} days`);
const daysAgo = (days: number) => (days === 1 ? 'yesterday' : `${days} days ago`);

/** "Matures in 4 days", "Matured yesterday" or "Matures Nov 10, 2027". Empty without a date. */
export function maturityText({ phase, daysToMaturity, maturityDate }: DepositInfo): string {
  if (daysToMaturity === null || !maturityDate) return '';
  if (daysToMaturity === 0) return 'Matures today';
  if (daysToMaturity < 0) return `Matured ${daysAgo(-daysToMaturity)}`;
  if (phase === 'soon') return `Matures ${inDays(daysToMaturity)}`;
  return `Matures ${formatDateWithYear(maturityDate)}`;
}

/* ---------- Confirming a step ---------- */

/** An entry that goes with a step, before it gets its id. */
export type DepositEntry = Pick<
  Transaction,
  'type' | 'amountMinor' | 'accountId' | 'categoryId' | 'investmentId' | 'date' | 'note'
>;

export interface DepositChange {
  investment: Investment;
  entries: DepositEntry[];
}

export interface InterestPayment {
  amountMinor: number;
  accountId: string;
  date: string;
}

function interestEntries(
  investment: Investment,
  { amountMinor, accountId, date }: InterestPayment,
  categoryId: string | undefined,
): DepositEntry[] {
  if (amountMinor <= 0) return [];
  return [
    {
      type: 'income',
      amountMinor,
      accountId,
      categoryId,
      investmentId: investment.id,
      date,
      note: `${investment.name} interest`,
    },
  ];
}

/** Interest paid during the term. With no amount, it is only marked as dealt with. */
export function confirmInterest(
  { investment }: Holding,
  step: DepositStep,
  payment: InterestPayment,
  categoryId: string | undefined,
): DepositChange {
  return {
    investment: { ...investment, interestPaidTo: step.date },
    entries: interestEntries(investment, payment, categoryId),
  };
}

export interface Renewal {
  date: string;
  maturityDate: string;
  rateBps?: number;
  interestMinor: number;
  /** Where the interest goes. Without an account it stays in the deposit. */
  accountId?: string;
}

export function confirmRenewal(
  { investment }: Holding,
  { date, maturityDate, rateBps, interestMinor, accountId }: Renewal,
  categoryId: string | undefined,
): DepositChange {
  const term = termBetween(date, maturityDate, termOf(investment));
  const isKept = !accountId && interestMinor > 0;
  return {
    investment: {
      ...investment,
      gainMinor: investment.gainMinor + (isKept ? interestMinor : 0),
      valuedOn: isKept ? date : investment.valuedOn,
      interestRateBps: rateBps,
      termValue: term?.value,
      termUnit: term?.unit,
      startDate: date,
      maturityDate,
      interestPaidTo: undefined,
    },
    entries: accountId
      ? interestEntries(investment, { amountMinor: interestMinor, accountId, date }, categoryId)
      : [],
  };
}

/** Takes out everything in the deposit, with the interest it kept from earlier terms. */
export function confirmClosing(
  { investment, valueMinor }: Holding,
  payment: InterestPayment,
  categoryId: string | undefined,
): DepositChange {
  return {
    investment: {
      ...investment,
      gainMinor: 0,
      // What it kept until today still counts for the months before.
      valuedOn: investment.gainMinor === 0 ? investment.valuedOn : payment.date,
      interestPaidTo: payment.date,
    },
    entries: [
      {
        type: 'sell',
        amountMinor: valueMinor,
        accountId: payment.accountId,
        investmentId: investment.id,
        date: payment.date,
        note: `${investment.name} closed`,
      },
      ...interestEntries(investment, payment, categoryId),
    ],
  };
}
