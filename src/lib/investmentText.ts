import { tracksUnits, type CurrencyCode, type InvestmentKind, type TradeType } from '../types';
import { formatShortDate, isCalendarDate } from './dates';
import { formatMinor } from './money';
import { formatUnitPrice, formatUnits } from './units';
import type { Holding } from './investments';

/** What the two directions are called: units are bought and sold, a deposit is put in and taken out. */
export function tradeLabels(kind: InvestmentKind | undefined): Record<TradeType, string> {
  return kind === undefined || tracksUnits(kind)
    ? { buy: 'Buy', sell: 'Sell' }
    : { buy: 'Put in', sell: 'Take out' };
}

/** "Bought 100 units", or "Put in" when there are no units. */
export function describeTrade(type: TradeType, unitsE4: number | undefined): string {
  if (!unitsE4) return type === 'buy' ? 'Put in' : 'Taken out';
  return `${type === 'buy' ? 'Bought' : 'Sold'} ${formatUnits(unitsE4)}`;
}

/** "4,500 units at 26.845", or an empty string for investments without units. */
export function describeUnits(holding: Holding, currency: CurrencyCode): string {
  if (!tracksUnits(holding.investment.kind)) return '';
  const units = formatUnits(holding.unitsE4);
  return holding.held && holding.priceE4 !== null
    ? `${units} at ${formatUnitPrice(holding.priceE4, currency)}`
    : units;
}

/** Why a new price or value can't be from that day, or an empty string. */
export function priceDateProblem(
  holding: Pick<Holding, 'valuedOn' | 'investment'>,
  dateIso: string,
  todayIso: string,
): string {
  if (!isCalendarDate(dateIso)) return 'Choose a valid date.';
  if (dateIso > todayIso) return 'Choose today or an earlier day.';
  return dateIso < holding.valuedOn
    ? `You already have a newer ${tracksUnits(holding.investment.kind) ? 'price' : 'value'}, from ${formatShortDate(holding.valuedOn)}.`
    : '';
}

/** What an opening balance holds: "4,000 units that cost LKR 92,000.00", or just the money. */
export function describeOpening(
  { openingUnitsE4, openingCostMinor }: { openingUnitsE4: number; openingCostMinor: number },
  currency: CurrencyCode,
): string {
  const cost = formatMinor(openingCostMinor, currency);
  return openingUnitsE4 > 0 ? `${formatUnits(openingUnitsE4)} that cost ${cost}` : cost;
}
