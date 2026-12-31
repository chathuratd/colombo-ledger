import { CURRENCIES, type CurrencyCode } from '../types.ts';
import { minorToInputString, parseMoneyToMinor } from './money.ts';

/**
 * Units and unit prices carry up to four decimals, so they are kept as whole ten-thousandths ("E4"):
 * 1,250.5 units is 12505000, and a price of 25.3045 is 253045. Like money, they are never floats.
 */
const SCALE = 10_000;
const DECIMALS = 4;
const WHOLE_NUMBER = new Intl.NumberFormat('en-US');

export type ParseScaledResult = { ok: true; scaled: number } | { ok: false; error: string };

/** Reads typed units or a unit price. `noun` goes into the messages, such as "units" or "a price". */
export function parseScaled(
  raw: string,
  noun: string,
  { allowZero = false }: { allowZero?: boolean } = {},
): ParseScaledResult {
  const cleaned = raw.replace(/[,\s]/g, '');
  if (cleaned === '') return { ok: false, error: `Enter ${noun}.` };
  const match = /^(\d+)(?:\.(\d*))?$|^\.(\d+)$/.exec(cleaned);
  if (!match) return { ok: false, error: `Enter ${noun} as a number.` };
  const fraction = (match[2] ?? match[3] ?? '').replace(/0+$/, '');
  if (fraction.length > DECIMALS) return { ok: false, error: `Use at most ${DECIMALS} decimal places.` };
  const scaled = Number(match[1] ?? '0') * SCALE + Number(fraction.padEnd(DECIMALS, '0'));
  if (!Number.isSafeInteger(scaled)) return { ok: false, error: 'That number is too large.' };
  if (scaled === 0 && !allowZero) return { ok: false, error: 'Enter more than zero.' };
  return { ok: true, scaled };
}

/** For a number spoken aloud or read from a file. Null unless it is a usable amount above zero. */
export function scaledFromNumber(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  const scaled = Math.round(value * SCALE);
  return Number.isSafeInteger(scaled) && scaled > 0 ? scaled : null;
}

function fractionOf(scaled: number, minDigits: number): string {
  const digits = String(scaled % SCALE).padStart(DECIMALS, '0').replace(/0+$/, '');
  return digits.padEnd(minDigits, '0');
}

export function scaledToInputString(scaled: number): string {
  const fraction = fractionOf(scaled, 0);
  return `${Math.floor(scaled / SCALE)}${fraction && `.${fraction}`}`;
}

function formatScaled(scaled: number, minDigits: number): string {
  const whole = WHOLE_NUMBER.format(Math.floor(scaled / SCALE));
  const fraction = fractionOf(scaled, minDigits);
  return fraction ? `${whole}.${fraction}` : whole;
}

/** "1,250.5 units", or "1 unit". */
export function formatUnits(unitsE4: number): string {
  return `${formatScaled(unitsE4, 0)} ${unitsE4 === SCALE ? 'unit' : 'units'}`;
}

/** "25.3045". At least as many decimals as the currency has. */
export function formatUnitPrice(priceE4: number, currency: CurrencyCode): string {
  return formatScaled(priceE4, CURRENCIES[currency].decimals);
}

/** a × b ÷ c, rounded to the nearest whole number. The product can be far past what a number holds. */
export function mulDiv(a: number, b: number, c: number): number {
  if (c === 0) return 0;
  const product = BigInt(a) * BigInt(b);
  const divisor = BigInt(c);
  const result = Number((product * 2n + divisor) / (divisor * 2n));
  return Math.min(result, Number.MAX_SAFE_INTEGER);
}

const minorPerMajor = (currency: CurrencyCode) => 10 ** CURRENCIES[currency].decimals;

/** What the units are worth, in minor units of money. */
export function valueOfUnits(unitsE4: number, priceE4: number, currency: CurrencyCode): number {
  return mulDiv(unitsE4, priceE4, (SCALE * SCALE) / minorPerMajor(currency));
}

/** Price of one unit when `unitsE4` of them cost `amountMinor`. */
export function priceOfUnit(amountMinor: number, unitsE4: number, currency: CurrencyCode): number {
  return mulDiv(amountMinor, (SCALE * SCALE) / minorPerMajor(currency), unitsE4);
}

/** How many units `amountMinor` buys. */
export function unitsForAmount(amountMinor: number, priceE4: number, currency: CurrencyCode): number {
  return mulDiv(amountMinor, (SCALE * SCALE) / minorPerMajor(currency), priceE4);
}

export type TradeField = 'amount' | 'units' | 'price';

export interface TradeInputs {
  amountInput: string;
  unitsInput: string;
  priceInput: string;
}

/**
 * Amount, units and price: any two give the third. `order` lists them from the last one typed to
 * the one typed longest ago, which is the one that gets worked out. A missing one is filled in
 * before a filled one is replaced, and the field being typed in is never touched.
 */
export function fillTrade<T extends TradeInputs>(inputs: T, order: TradeField[], currency: CurrencyCode): T {
  const read = {
    amount: parseMoneyToMinor(inputs.amountInput, currency),
    units: parseScaled(inputs.unitsInput, 'units'),
    price: parseScaled(inputs.priceInput, 'a price'),
  };
  const isBlank = { amount: !inputs.amountInput.trim(), units: !inputs.unitsInput.trim(), price: !inputs.priceInput.trim() };
  const target = isBlank[order[1]] && !isBlank[order[2]] ? order[1] : order[2];
  const { amount, units, price } = read;

  if (target === 'units' && amount.ok && price.ok) {
    const scaled = unitsForAmount(amount.minor, price.scaled, currency);
    return scaled > 0 ? { ...inputs, unitsInput: scaledToInputString(scaled) } : inputs;
  }
  if (target === 'price' && amount.ok && units.ok) {
    const scaled = priceOfUnit(amount.minor, units.scaled, currency);
    return scaled > 0 ? { ...inputs, priceInput: scaledToInputString(scaled) } : inputs;
  }
  if (target === 'amount' && units.ok && price.ok) {
    const minor = valueOfUnits(units.scaled, price.scaled, currency);
    return minor > 0 ? { ...inputs, amountInput: minorToInputString(minor, currency) } : inputs;
  }
  return inputs;
}

export const lastTyped = (order: TradeField[], field: TradeField): TradeField[] => [
  field,
  ...order.filter((other) => other !== field),
];
