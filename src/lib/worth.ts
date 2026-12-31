import {
  tracksUnits,
  type Account,
  type CurrencyCode,
  type InstallmentPlan,
  type Investment,
  type InvestmentValue,
  type Transaction,
} from '../types';
import { computeCredit, laterInstallmentsMinor } from './credit';
import { formatMonthLabel, formatShortMonth, monthEndIso, shiftMonthKey, toLocalIsoDate } from './dates';
import { computePortfolio } from './investments';
import { computeAccountBalances, computeNetWorth } from './ledger';

/* ---------- Prices and values over time ---------- */

/** The price or value the investment has now, as the database writes it down. */
function currentValue(investment: Investment): InvestmentValue | null {
  const { id, valuedOn, unitPriceE4, gainMinor } = investment;
  if (!valuedOn || (tracksUnits(investment.kind) && unitPriceE4 === undefined)) return null;
  return { id: `${id}:${valuedOn}`, investmentId: id, date: valuedOn, unitPriceE4, gainMinor };
}

/**
 * Follows what the database does when an investment is saved: one price a day is kept, and going back
 * to an earlier one drops the later ones. Gives back the same list when nothing changed.
 */
export function withLatestValues(values: InvestmentValue[], investments: Investment[]): InvestmentValue[] {
  const byId = new Map(investments.map((i) => [i.id, i]));
  const next = values.filter((v) => v.date <= (byId.get(v.investmentId)?.valuedOn ?? ''));
  let changed = next.length !== values.length;
  for (const investment of investments) {
    const now = currentValue(investment);
    if (!now) continue;
    const index = next.findIndex((v) => v.investmentId === now.investmentId && v.date === now.date);
    const kept = next[index];
    if (kept && kept.unitPriceE4 === now.unitPriceE4 && kept.gainMinor === now.gainMinor) continue;
    if (kept) next[index] = { ...now, id: kept.id };
    else next.push(now);
    changed = true;
  }
  return changed ? next : values;
}

/** The investment with the price or value that was known at the end of `dateIso`. */
function asKnownOn(investment: Investment, values: InvestmentValue[], dateIso: string): Investment {
  if (!investment.valuedOn || investment.valuedOn <= dateIso) return investment;
  const oldestFirst = values
    .filter((v) => v.investmentId === investment.id)
    .sort((a, b) => a.date.localeCompare(b.date));
  const known = oldestFirst.filter((v) => v.date <= dateIso).at(-1);
  if (known) {
    return { ...investment, unitPriceE4: known.unitPriceE4, gainMinor: known.gainMinor, valuedOn: known.date };
  }
  // Added with what was already held and its price: that gain wasn't made in the month it was added.
  const first = oldestFirst[0] ?? currentValue(investment);
  const wasHeld = investment.openingCostMinor > 0 || investment.openingUnitsE4 > 0;
  const addedWithIt = wasHeld && first && first.date <= toLocalIsoDate(new Date(investment.createdAt));
  return {
    ...investment,
    unitPriceE4: addedWithIt ? first.unitPriceE4 : undefined,
    gainMinor: addedWithIt ? first.gainMinor : 0,
    valuedOn: undefined,
  };
}

/* ---------- Total worth ---------- */

export interface WorthPoint {
  monthKey: string;
  label: string;
  shortLabel: string;
  accountsMinor: number;
  investmentsMinor: number;
  /** Below zero by what was still owed. */
  loansMinor: number;
  /** Below zero by the card installments that were still to come. */
  installmentsMinor: number;
  totalMinor: number;
  /** What changed during the month. The three parts always add up to the total. */
  change: {
    totalMinor: number;
    /** Income less spending. */
    leftOverMinor: number;
    /** Money lent, borrowed and paid back. */
    owedMinor: number;
    /** Investments going up or down, without the money that went in or came out. */
    investmentsMinor: number;
  };
}

/**
 * What accounts, investments and loans came to together at the end of each month, or today for the month
 * that is still running. It starts with the first month there is anything from.
 */
export function computeWorthSeries({
  accounts,
  investments,
  values,
  transactions,
  installmentPlans,
  currency,
  endMonthKey,
  monthCount,
  todayIso,
}: {
  accounts: Account[];
  investments: Investment[];
  values: InvestmentValue[];
  transactions: Transaction[];
  installmentPlans: InstallmentPlan[];
  currency: CurrencyCode;
  endMonthKey: string;
  monthCount: number;
  todayIso: string;
}): WorthPoint[] {
  const currentMonth = todayIso.slice(0, 7);
  const firstMonth = [
    ...transactions.map((t) => t.date),
    ...[...accounts, ...investments].map((item) => toLocalIsoDate(new Date(item.createdAt))),
  ].reduce((first, date) => (date < first ? date : first), todayIso).slice(0, 7);

  const cardsWithPlans = accounts.filter((a) => installmentPlans.some((p) => p.accountId === a.id));
  const worthOn = (dateIso: string) => {
    const { totalMinor: accountsMinor, loansMinor, installmentsMinor, allOwedMinor } = computeNetWorth(
      accounts,
      computeAccountBalances(accounts, transactions, dateIso),
      laterInstallmentsMinor(computeCredit(cardsWithPlans, transactions, installmentPlans, dateIso)),
    );
    const investmentsMinor = computePortfolio(
      investments.map((i) => asKnownOn(i, values, dateIso)),
      transactions,
      currency,
      dateIso,
    ).valueMinor;
    return {
      accountsMinor,
      investmentsMinor,
      loansMinor,
      installmentsMinor,
      totalMinor: allOwedMinor + investmentsMinor,
    };
  };

  const end = endMonthKey > currentMonth ? currentMonth : endMonthKey;
  const months: string[] = [];
  for (let offset = monthCount - 1; offset >= 0; offset -= 1) {
    const monthKey = shiftMonthKey(end, -offset);
    if (monthKey >= firstMonth) months.push(monthKey);
  }

  let before = months.length > 0 ? worthOn(monthEndIso(shiftMonthKey(months[0], -1))) : null;
  return months.map((monthKey) => {
    const dateIso = monthKey === currentMonth ? todayIso : monthEndIso(monthKey);
    const worth = worthOn(dateIso);
    let leftOverMinor = 0;
    let owedMinor = 0;
    let putInMinor = 0;
    for (const { type, date, amountMinor } of transactions) {
      if (!date.startsWith(monthKey) || date > dateIso) continue;
      if (type === 'income') leftOverMinor += amountMinor;
      else if (type === 'expense') leftOverMinor -= amountMinor;
      else if (type === 'got') owedMinor += amountMinor;
      else if (type === 'gave') owedMinor -= amountMinor;
      else if (type === 'buy') putInMinor += amountMinor;
      else if (type === 'sell') putInMinor -= amountMinor;
    }
    const point: WorthPoint = {
      monthKey,
      label: formatMonthLabel(monthKey),
      shortLabel: formatShortMonth(monthKey),
      ...worth,
      change: {
        totalMinor: worth.totalMinor - before!.totalMinor,
        leftOverMinor,
        owedMinor,
        investmentsMinor: worth.investmentsMinor - before!.investmentsMinor - putInMinor,
      },
    };
    before = worth;
    return point;
  });
}
