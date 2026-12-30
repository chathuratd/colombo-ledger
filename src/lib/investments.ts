import {
  tracksUnits,
  type CurrencyCode,
  type Investment,
  type InvestmentKind,
  type Transaction,
} from '../types.ts';
import { mulDiv, priceOfUnit, valueOfUnits } from './units.ts';

export interface Holding {
  investment: Investment;
  /** Units held, in ten-thousandths. Always 0 for investments without units. */
  unitsE4: number;
  /** Money put in for what is still held. */
  costMinor: number;
  /** Everything put in, less everything taken out. Below zero once more came out than went in. */
  netInMinor: number;
  /** Latest price of one unit, in ten-thousandths, when there is one. */
  priceE4: number | null;
  /** The day the price or value is from, or empty. */
  valuedOn: string;
  valueMinor: number;
  /** Value above or below the cost of what is still held. */
  gainMinor: number;
  /** Gain or loss already taken out by selling. */
  realizedMinor: number;
  /** Dividends and interest received. */
  incomeMinor: number;
  incomeEntries: Array<Pick<Transaction, 'date' | 'amountMinor'>>;
  entryCount: number;
  /** Date of the latest entry that has happened, or empty. */
  lastDate: string;
  /** More units sold than there were, so an entry or the opening balance is missing. */
  oversold: boolean;
  held: boolean;
}

export interface Portfolio {
  /** Held now, or just added, largest first. */
  open: Holding[];
  /** Sold or withdrawn completely, by name. */
  closed: Holding[];
  byId: Record<string, Holding>;
  valueMinor: number;
  costMinor: number;
  gainMinor: number;
  realizedMinor: number;
  incomeMinor: number;
}

export function findInvestmentByName(investments: Investment[], name: string): Investment | undefined {
  const wanted = name.trim().toLowerCase();
  return investments.find((i) => i.name.toLowerCase() === wanted);
}

/** The investments with the named ones that aren't there yet added at the end. */
export function withNamedInvestments(
  investments: Investment[],
  wanted: Array<{ name: string; kind: InvestmentKind }>,
  createId: () => string,
  now: string,
): Investment[] {
  const all = [...investments];
  for (const { name, kind } of wanted) {
    if (!name.trim() || findInvestmentByName(all, name)) continue;
    all.push({
      id: createId(),
      name: name.trim(),
      kind,
      openingUnitsE4: 0,
      openingCostMinor: 0,
      gainMinor: 0,
      createdAt: now,
      updatedAt: now,
    });
  }
  return all;
}

/** Oldest first. On the same day, buying comes before selling, however they were typed in. */
function inOrder(a: Transaction, b: Transaction): number {
  return (
    a.date.localeCompare(b.date) ||
    (a.type === b.type ? 0 : a.type === 'buy' ? -1 : 1) ||
    a.createdAt.localeCompare(b.createdAt)
  );
}

/** Unit trusts and shares. Selling takes its share of the average cost with it. */
function unitHolding(investment: Investment, trades: Transaction[], currency: CurrencyCode) {
  let unitsE4 = investment.openingUnitsE4;
  let costMinor = investment.openingCostMinor;
  let oversold = false;
  let priceE4 = investment.unitPriceE4 ?? null;
  let valuedOn = priceE4 === null ? '' : (investment.valuedOn ?? '');
  const enteredOn = priceE4 === null ? null : valuedOn;
  if (priceE4 === null && unitsE4 > 0) priceE4 = priceOfUnit(costMinor, unitsE4, currency);

  for (const tx of trades) {
    const moved = tx.unitsE4 ?? 0;
    if (tx.type === 'buy') {
      unitsE4 += moved;
      costMinor += tx.amountMinor;
    } else {
      if (moved > unitsE4) oversold = true;
      costMinor -= moved >= unitsE4 ? costMinor : mulDiv(costMinor, moved, unitsE4);
      unitsE4 = Math.max(0, unitsE4 - moved);
    }
    // What was paid is the latest price known, unless one was entered that day or later.
    if (moved > 0 && (enteredOn === null || tx.date > enteredOn)) {
      priceE4 = priceOfUnit(tx.amountMinor, moved, currency);
      valuedOn = tx.date;
    }
  }

  const valueMinor = priceE4 === null ? 0 : valueOfUnits(unitsE4, priceE4, currency);
  return { unitsE4, costMinor, priceE4, valuedOn, valueMinor, oversold, held: unitsE4 > 0 };
}

/**
 * Fixed deposits and other investments without units. Their value is what went in, less what came
 * out, plus the gain entered with the latest value. Getting out more than was left is a gain too, so
 * a deposit that pays back with interest needs nothing else.
 */
function plainHolding(investment: Investment, netInMinor: number) {
  const valueMinor = Math.max(0, netInMinor + investment.gainMinor);
  return {
    unitsE4: 0,
    costMinor: valueMinor > 0 ? Math.max(0, netInMinor) : 0,
    priceE4: null,
    valuedOn: investment.valuedOn ?? '',
    valueMinor,
    oversold: false,
    held: valueMinor > 0,
  };
}

/** What was paid for one unit on average, for the units still held. Null when there is nothing to divide. */
export function averageCostE4(
  { investment, unitsE4, costMinor }: Pick<Holding, 'investment' | 'unitsE4' | 'costMinor'>,
  currency: CurrencyCode,
): number | null {
  return tracksUnits(investment.kind) && unitsE4 > 0 && costMinor > 0
    ? priceOfUnit(costMinor, unitsE4, currency)
    : null;
}

/** Everything held at the end of `todayIso`. Entries dated later haven't happened yet. */
export function computePortfolio(
  investments: Investment[],
  transactions: Transaction[],
  currency: CurrencyCode,
  todayIso: string,
): Portfolio {
  const linked = new Map<string, Transaction[]>(investments.map((i) => [i.id, []]));
  for (const tx of transactions) if (tx.investmentId) linked.get(tx.investmentId)?.push(tx);

  const rows = investments.map((investment): Holding => {
    const entries = linked.get(investment.id) ?? [];
    const happened = entries.filter((tx) => tx.date <= todayIso).sort(inOrder);
    const trades = happened.filter((tx) => tx.type === 'buy' || tx.type === 'sell');
    const netInMinor = trades.reduce(
      (sum, tx) => sum + (tx.type === 'buy' ? tx.amountMinor : -tx.amountMinor),
      investment.openingCostMinor,
    );
    const incomeEntries = happened.filter((tx) => tx.type === 'income');
    const position = tracksUnits(investment.kind)
      ? unitHolding(investment, trades, currency)
      : plainHolding(investment, netInMinor);
    return {
      investment,
      ...position,
      netInMinor,
      gainMinor: position.valueMinor - position.costMinor,
      realizedMinor: position.costMinor - netInMinor,
      incomeMinor: incomeEntries.reduce((sum, tx) => sum + tx.amountMinor, 0),
      incomeEntries,
      entryCount: entries.length,
      lastDate: happened.reduce((last, tx) => (tx.date > last ? tx.date : last), ''),
    };
  });

  const byName = (a: Holding, b: Holding) => a.investment.name.localeCompare(b.investment.name);
  const isNew = (r: Holding) => r.entryCount === 0 && r.investment.openingCostMinor === 0 && r.investment.openingUnitsE4 === 0;
  const isOpen = (r: Holding) => r.held || isNew(r);
  const total = (pick: (r: Holding) => number) => rows.reduce((sum, r) => sum + pick(r), 0);
  return {
    open: rows.filter(isOpen).sort((a, b) => b.valueMinor - a.valueMinor || byName(a, b)),
    closed: rows.filter((r) => !isOpen(r)).sort(byName),
    byId: Object.fromEntries(rows.map((r) => [r.investment.id, r])),
    valueMinor: total((r) => r.valueMinor),
    costMinor: total((r) => r.costMinor),
    gainMinor: total((r) => r.gainMinor),
    realizedMinor: total((r) => r.realizedMinor),
    incomeMinor: total((r) => r.incomeMinor),
  };
}

/** Whole and one decimal, like 12.4, or null when nothing was put in to compare with. */
export function gainPercent(gainMinor: number, costMinor: number): number | null {
  return costMinor > 0 ? Math.round((gainMinor / costMinor) * 1000) / 10 : null;
}

/** The investment with a newly entered unit price, or value for the ones without units. */
export function withNewValue(
  holding: Holding,
  value: { priceE4: number } | { valueMinor: number },
  valuedOn: string,
  updatedAt: string,
): Investment {
  const change =
    'priceE4' in value
      ? { unitPriceE4: value.priceE4 }
      : { gainMinor: value.valueMinor - holding.netInMinor };
  return { ...holding.investment, ...change, valuedOn, updatedAt };
}

/** Adds what was said about investments, such as their bank or a deposit's terms, to the named ones. */
export function withInvestmentDetails(
  investments: Investment[],
  given: Array<{ investmentName: string; details: Partial<Investment> }>,
  now: string,
): Investment[] {
  return investments.map((investment) => {
    const said = given
      .filter(({ investmentName }) => findInvestmentByName([investment], investmentName))
      .flatMap(({ details }) => Object.entries(details).filter(([, value]) => value !== undefined));
    return said.length > 0 ? { ...investment, ...Object.fromEntries(said), updatedAt: now } : investment;
  });
}

export interface InvestmentUpdate {
  type: 'opening' | 'price';
  investmentName: string;
  /** What an opening balance cost, or what an investment without units is worth. */
  amountMinor: number;
  unitsE4?: number;
  priceE4?: number;
  date: string;
}

/**
 * Applies opening balances first and new prices after, so a value is compared with everything that
 * was put in. `transactions` must already have the entries saved together with them.
 */
export function applyInvestmentUpdates(
  investments: Investment[],
  updates: InvestmentUpdate[],
  transactions: Transaction[],
  currency: CurrencyCode,
  todayIso: string,
  now: string,
): Investment[] {
  const openings = new Map<string, InvestmentUpdate>();
  const prices = new Map<string, InvestmentUpdate>();
  for (const update of updates) {
    const id = findInvestmentByName(investments, update.investmentName)?.id;
    if (id) (update.type === 'opening' ? openings : prices).set(id, update);
  }
  const opened = investments.map((investment) => {
    const opening = openings.get(investment.id);
    if (!opening) return investment;
    return {
      ...investment,
      openingUnitsE4: tracksUnits(investment.kind) ? (opening.unitsE4 ?? 0) : 0,
      openingCostMinor: opening.amountMinor,
      updatedAt: now,
    };
  });
  const { byId } = computePortfolio(opened, transactions, currency, todayIso);
  return opened.map((investment) => {
    const price = prices.get(investment.id);
    if (!price) return investment;
    const value = tracksUnits(investment.kind)
      ? { priceE4: price.priceE4 ?? 0 }
      : { valueMinor: price.amountMinor };
    return withNewValue(byId[investment.id], value, price.date, now);
  });
}
