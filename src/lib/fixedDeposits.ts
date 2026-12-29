import type {
  FdInterestMethod,
  FdInterestPayout,
  FdTermUnit,
  Investment,
} from '../types';
import { isCalendarDate, shiftIsoDate, toLocalIsoDate } from './dates';
import type { Holding } from './investments';
import { diffDaysIso } from './planning';

export const DEFAULT_FD_REMINDER_DAYS = 7;
export const MAX_AUTO_RENEWAL_STEPS = 120;

const BPS_SCALE = 100; // 1.00% = 100 bps

export type ParseRateResult = { ok: true; bps: number } | { ok: false; error: string };

/**
 * Parses an annual interest rate percentage string into exact integer basis points.
 * E.g. "12.5" -> 1250, "9.25" -> 925, "10" -> 1000.
 */
export function parseRateToBps(raw: string): ParseRateResult {
  const cleaned = raw.trim().replace(/%$/, '').replace(/[\s,]/g, '');
  if (!cleaned) return { ok: false, error: 'Enter an interest rate.' };
  const match = /^(\d+)(?:\.(\d*))?$|^\.(\d+)$/.exec(cleaned);
  if (!match) return { ok: false, error: 'Enter a valid percentage, e.g. 9.5.' };
  const frac = (match[2] ?? match[3] ?? '').replace(/0+$/, '');
  if (frac.length > 2) return { ok: false, error: 'Use at most 2 decimal places.' };
  const whole = Number(match[1] ?? '0');
  const bps = whole * BPS_SCALE + Number(frac.padEnd(2, '0'));
  if (!Number.isSafeInteger(bps) || bps < 0 || bps > 100_000) {
    return { ok: false, error: 'Enter a rate between 0% and 1000%.' };
  }
  return { ok: true, bps };
}

export function bpsToInputString(bps: number): string {
  const whole = Math.floor(bps / BPS_SCALE);
  const frac = String(bps % BPS_SCALE).padStart(2, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
}

export function formatRateBps(bps: number): string {
  return `${bpsToInputString(bps)}%`;
}

export function formatFdTerm(value: number, unit: FdTermUnit): string {
  const singular = unit.slice(0, -1);
  return `${value} ${value === 1 ? singular : unit}`;
}

/**
 * Adds a term (days, months, or years) to a calendar date.
 * Clamps month-end days cleanly (e.g. 31 Jan + 1 month -> 28 Feb).
 */
export function computeMaturityDate(
  startIso: string,
  termValue: number,
  termUnit: FdTermUnit,
): string {
  if (!isCalendarDate(startIso) || !Number.isInteger(termValue) || termValue < 1) return '';
  if (termUnit === 'days') return shiftIsoDate(startIso, termValue);

  const [y, m, d] = startIso.split('-').map(Number);
  const totalMonths = termUnit === 'years' ? termValue * 12 : termValue;
  const targetMonthIndex = m - 1 + totalMonths;
  const targetYear = y + Math.floor(targetMonthIndex / 12);
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12;
  const maxDay = new Date(targetYear, targetMonth + 1, 0).getDate();
  return toLocalIsoDate(new Date(targetYear, targetMonth, Math.min(d, maxDay)));
}

function compoundsPerYear(payout: FdInterestPayout): number {
  switch (payout) {
    case 'monthly':
    case 'at_maturity':
      return 12;
    case 'quarterly':
      return 4;
    case 'annually':
      return 1;
  }
}

/**
 * Estimates interest in minor units over `days` on `principalMinor`.
 * Clearly an estimate: actual bank day-count conventions and withholding tax may differ.
 */
export function calculateInterestMinor(
  principalMinor: number,
  rateBps: number,
  days: number,
  method: FdInterestMethod = 'simple',
  payout: FdInterestPayout = 'at_maturity',
): number {
  if (principalMinor <= 0 || rateBps <= 0 || days <= 0) return 0;
  const rate = rateBps / 10_000;
  const years = days / 365;
  if (method === 'simple') {
    return Math.round(principalMinor * rate * years);
  }
  const n = compoundsPerYear(payout);
  const amount = principalMinor * (1 + rate / n) ** (n * years);
  return Math.max(0, Math.round(amount - principalMinor));
}

export type FdStatus = 'active' | 'maturing-soon' | 'matured' | 'no-term' | 'closed';

export interface FdEstimate {
  holding: Holding;
  status: FdStatus;
  statusLabel: string;
  principalMinor: number;
  daysUntilMaturity: number | null;
  totalDays: number | null;
  elapsedDays: number | null;
  progressPercent: number | null;
  estimatedAccruedInterestMinor: number | null;
  estimatedTotalInterestMinor: number | null;
  estimatedMaturityValueMinor: number | null;
  reminderDaysBefore: number;
}

export function computeFdEstimate(
  holding: Holding,
  todayIso: string = toLocalIsoDate(),
): FdEstimate {
  const { investment } = holding;
  const reminderDaysBefore = investment.reminderDaysBefore ?? DEFAULT_FD_REMINDER_DAYS;
  const principalMinor = holding.held ? Math.max(0, holding.netInMinor) : 0;

  if (!holding.held) {
    return {
      holding,
      status: 'closed',
      statusLabel: 'Closed',
      principalMinor: 0,
      daysUntilMaturity: null,
      totalDays: null,
      elapsedDays: null,
      progressPercent: null,
      estimatedAccruedInterestMinor: null,
      estimatedTotalInterestMinor: null,
      estimatedMaturityValueMinor: null,
      reminderDaysBefore,
    };
  }

  const startDate = isCalendarDate(investment.startDate) ? investment.startDate : undefined;
  const maturityDate = isCalendarDate(investment.maturityDate) ? investment.maturityDate : undefined;

  let daysUntilMaturity: number | null = null;
  let totalDays: number | null = null;
  let elapsedDays: number | null = null;
  let progressPercent: number | null = null;
  let status: FdStatus = 'no-term';
  let statusLabel = 'No maturity date';

  if (maturityDate) {
    daysUntilMaturity = diffDaysIso(todayIso, maturityDate);
    if (daysUntilMaturity < 0) {
      const overdue = Math.abs(daysUntilMaturity);
      status = 'matured';
      statusLabel = `Matured ${overdue} ${overdue === 1 ? 'day' : 'days'} ago`;
    } else if (daysUntilMaturity === 0) {
      status = 'matured';
      statusLabel = 'Matures today';
    } else if (daysUntilMaturity <= reminderDaysBefore) {
      status = 'maturing-soon';
      statusLabel = `Matures in ${daysUntilMaturity} ${daysUntilMaturity === 1 ? 'day' : 'days'}`;
    } else {
      status = 'active';
      statusLabel = `Matures in ${daysUntilMaturity} days`;
    }
  }

  if (startDate && maturityDate && maturityDate > startDate) {
    totalDays = diffDaysIso(startDate, maturityDate);
    const rawElapsed = diffDaysIso(startDate, todayIso);
    elapsedDays = Math.min(totalDays, Math.max(0, rawElapsed));
    progressPercent = Math.round((elapsedDays / totalDays) * 100);
  }

  const rateBps = investment.interestRateBps;
  const method: FdInterestMethod = investment.interestMethod ?? 'simple';
  const payout: FdInterestPayout = investment.interestPayout ?? 'at_maturity';

  let estimatedAccruedInterestMinor: number | null = null;
  let estimatedTotalInterestMinor: number | null = null;
  let estimatedMaturityValueMinor: number | null = null;

  if (rateBps !== undefined && rateBps >= 0 && principalMinor > 0) {
    if (totalDays !== null && elapsedDays !== null) {
      estimatedTotalInterestMinor = calculateInterestMinor(principalMinor, rateBps, totalDays, method, payout);
      estimatedAccruedInterestMinor = calculateInterestMinor(
        principalMinor,
        rateBps,
        elapsedDays,
        method,
        payout,
      );
      estimatedMaturityValueMinor =
        payout === 'at_maturity'
          ? principalMinor + estimatedTotalInterestMinor
          : principalMinor;
    } else if (startDate) {
      const accruedDays = Math.max(0, diffDaysIso(startDate, todayIso));
      estimatedAccruedInterestMinor = calculateInterestMinor(
        principalMinor,
        rateBps,
        accruedDays,
        method,
        payout,
      );
    }
  }

  return {
    holding,
    status,
    statusLabel,
    principalMinor,
    daysUntilMaturity,
    totalDays,
    elapsedDays,
    progressPercent,
    estimatedAccruedInterestMinor,
    estimatedTotalInterestMinor,
    estimatedMaturityValueMinor,
    reminderDaysBefore,
  };
}

/**
 * Fixed deposits awaiting action: matured or within reminderDaysBefore, sorted soonest first.
 * Auto-renewing FDs still show up if they're maturing soon (for heads-up before renewal).
 */
export function getDueFixedDeposits(
  holdings: Holding[],
  todayIso: string = toLocalIsoDate(),
): FdEstimate[] {
  return holdings
    .filter((h) => h.investment.kind === 'fixed_deposit' && h.held)
    .map((h) => computeFdEstimate(h, todayIso))
    .filter((est) => est.status === 'matured' || est.status === 'maturing-soon')
    .sort(
      (a, b) =>
        (a.daysUntilMaturity ?? 0) - (b.daysUntilMaturity ?? 0) ||
        a.holding.investment.name.localeCompare(b.holding.investment.name),
    );
}

/** Next maturity date after `maturityDate`, preserving configured term or prior duration. */
export function nextFdMaturityDate(investment: Investment): string {
  const start = investment.maturityDate;
  if (!start || !isCalendarDate(start)) return '';
  if (investment.termValue && investment.termUnit) {
    return computeMaturityDate(start, investment.termValue, investment.termUnit);
  }
  if (investment.startDate && isCalendarDate(investment.startDate) && start > investment.startDate) {
    const duration = diffDaysIso(investment.startDate, start);
    return shiftIsoDate(start, Math.max(1, duration));
  }
  return computeMaturityDate(start, 12, 'months');
}

export interface AutoRenewalResult {
  updated: Investment[];
  previous: Investment[];
  renewals: Array<{
    investment: Investment;
    termsRolled: number;
    rolledInterestMinor: number;
    payoutInterestMinor: number;
    payoutDate: string;
    newMaturityDate: string;
  }>;
}

/**
 * Computes safe, deterministic auto-renewals for held FDs whose renewalMode is
 * 'auto_principal' or 'auto_principal_interest' and whose maturityDate <= todayIso.
 * Caps rollover iterations to MAX_AUTO_RENEWAL_STEPS to prevent runaway loops on very old dates.
 */
export function planAutoRenewals(
  holdings: Holding[],
  todayIso: string,
  now: string,
): AutoRenewalResult {
  const updated: Investment[] = [];
  const previous: Investment[] = [];
  const renewals: AutoRenewalResult['renewals'] = [];

  for (const holding of holdings) {
    const inv = holding.investment;
    if (inv.kind !== 'fixed_deposit' || !holding.held) continue;
    const mode = inv.renewalMode ?? 'manual';
    if (mode === 'manual') continue;
    if (!isCalendarDate(inv.maturityDate) || inv.maturityDate > todayIso) continue;

    let current: Investment = { ...inv };
    let currentGain = inv.gainMinor;
    const basePrincipal = Math.max(0, holding.netInMinor);
    let termsRolled = 0;
    let rolledInterestMinor = 0;
    let payoutInterestMinor = 0;
    let lastMaturedDate = inv.maturityDate;

    while (
      isCalendarDate(current.maturityDate) &&
      current.maturityDate <= todayIso &&
      termsRolled < MAX_AUTO_RENEWAL_STEPS
    ) {
      const nextMaturity = nextFdMaturityDate(current);
      if (!nextMaturity || nextMaturity <= current.maturityDate) break;

      const termStart = isCalendarDate(current.startDate) ? current.startDate : undefined;
      const termDays =
        termStart && current.maturityDate > termStart
          ? diffDaysIso(termStart, current.maturityDate)
          : diffDaysIso(current.maturityDate, nextMaturity);
      const effectivePrincipal =
        mode === 'auto_principal_interest'
          ? Math.max(0, basePrincipal + currentGain)
          : basePrincipal;
      const termInterest =
        current.interestRateBps !== undefined
          ? calculateInterestMinor(
              effectivePrincipal,
              current.interestRateBps,
              termDays,
              current.interestMethod ?? 'simple',
              current.interestPayout ?? 'at_maturity',
            )
          : 0;

      lastMaturedDate = current.maturityDate;
      if (mode === 'auto_principal_interest') {
        currentGain += termInterest;
        rolledInterestMinor += termInterest;
      } else {
        payoutInterestMinor += termInterest;
      }

      current = {
        ...current,
        startDate: current.maturityDate,
        maturityDate: nextMaturity,
        gainMinor: currentGain,
        valuedOn: lastMaturedDate,
        updatedAt: now,
      };
      termsRolled += 1;
    }

    if (termsRolled > 0 && current.maturityDate) {
      previous.push(inv);
      updated.push(current);
      renewals.push({
        investment: current,
        termsRolled,
        rolledInterestMinor,
        payoutInterestMinor,
        payoutDate: lastMaturedDate,
        newMaturityDate: current.maturityDate,
      });
    }
  }

  return { updated, previous, renewals };
}
