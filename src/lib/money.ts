import { CURRENCIES, type CurrencyCode } from '../types.ts';

export interface ParseMoneyResult {
  ok: true;
  minor: number;
}

export interface ParseMoneyError {
  ok: false;
  error: string;
}

/**
 * Parses a user-entered money string into exact integer minor units.
 * Never invents missing values and avoids floating-point rounding drift.
 */
export function parseMoneyToMinor(
  raw: string,
  currency: CurrencyCode,
  options: { allowNegative?: boolean; allowZero?: boolean } = {},
): ParseMoneyResult | ParseMoneyError {
  const { allowNegative = false, allowZero = false } = options;
  const meta = CURRENCIES[currency];
  const cleaned = raw.trim().replaceAll(',', '').replaceAll(' ', '');

  if (cleaned === '') {
    return { ok: false, error: 'Enter an amount.' };
  }

  const pattern = allowNegative ? /^-?\d+(?:\.\d+)?$/ : /^\d+(?:\.\d+)?$/;
  if (!pattern.test(cleaned)) {
    return { ok: false, error: 'Enter a valid numeric amount.' };
  }

  const isNegative = cleaned.startsWith('-');
  const unsigned = isNegative ? cleaned.slice(1) : cleaned;
  const [wholePart = '0', fracPart = ''] = unsigned.split('.');

  if (meta.decimals === 0 && fracPart.length > 0 && Number(fracPart) !== 0) {
    return { ok: false, error: `${currency} amounts do not use decimal places.` };
  }

  if (fracPart.length > meta.decimals) {
    return {
      ok: false,
      error: `Use at most ${meta.decimals} decimal places for ${currency}.`,
    };
  }

  const paddedFrac = fracPart.padEnd(meta.decimals, '0').slice(0, meta.decimals);
  const whole = Number.parseInt(wholePart, 10);
  const frac = meta.decimals === 0 ? 0 : Number.parseInt(paddedFrac || '0', 10);

  if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(frac)) {
    return { ok: false, error: 'Amount is too large.' };
  }

  const factor = 10 ** meta.decimals;
  const absMinor = whole * factor + frac;

  if (!Number.isSafeInteger(absMinor)) {
    return { ok: false, error: 'Amount is too large.' };
  }

  if (absMinor === 0 && !allowZero) {
    return { ok: false, error: 'Amount must be greater than zero.' };
  }

  const minor = isNegative && absMinor !== 0 ? -absMinor : absMinor;
  return { ok: true, minor };
}

/**
 * Formats integer minor units into a plain editable input string without symbol/commas.
 */
export function minorToInputString(minor: number, currency: CurrencyCode): string {
  const meta = CURRENCIES[currency];
  if (meta.decimals === 0) {
    return String(Math.round(minor));
  }
  const factor = 10 ** meta.decimals;
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(Math.round(minor));
  const whole = Math.floor(abs / factor);
  const frac = String(abs % factor).padStart(meta.decimals, '0');
  if (frac === '0'.repeat(meta.decimals)) {
    return `${sign}${whole}`;
  }
  return `${sign}${whole}.${frac}`;
}

/** Making a formatter takes far longer than using one, and a long list needs hundreds. */
const numberFormats = new Map<number, Intl.NumberFormat>();

function numberFormat(fractionDigits: number): Intl.NumberFormat {
  let format = numberFormats.get(fractionDigits);
  if (!format) {
    format = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    });
    numberFormats.set(fractionDigits, format);
  }
  return format;
}

/**
 * Formats integer minor units with grouping separators and currency code/symbol.
 */
export function formatMinor(
  minor: number,
  currency: CurrencyCode,
  options: {
    showSign?: boolean;
    compactSymbol?: boolean;
    omitDecimalsIfWhole?: boolean;
    /** Drops the code for dense lists where the currency is already stated on screen. */
    hideCurrency?: boolean;
  } = {},
): string {
  const {
    showSign = false,
    compactSymbol = false,
    omitDecimalsIfWhole = false,
    hideCurrency = false,
  } = options;
  const meta = CURRENCIES[currency];
  const factor = 10 ** meta.decimals;
  const isNegative = minor < 0;
  const abs = Math.abs(Math.round(minor));
  const majorValue = abs / factor;
  const hasFraction = meta.decimals > 0 && abs % factor !== 0;
  const fractionDigits = omitDecimalsIfWhole && !hasFraction ? 0 : meta.decimals;

  const numberText = numberFormat(fractionDigits).format(majorValue);

  const prefix = hideCurrency ? '' : compactSymbol ? `${meta.symbol} ` : `${meta.code} `;
  if (isNegative) {
    return `−${prefix}${numberText}`;
  }
  if (showSign && abs > 0) {
    return `+${prefix}${numberText}`;
  }
  return `${prefix}${numberText}`;
}
