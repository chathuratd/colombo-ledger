// Kept, because making a formatter takes far longer than using one. In UTC, because these outlive a
// change of time zone, and a day of the ledger is the same day everywhere.
const dayFormat = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
const SHORT_MONTH = dayFormat({ month: 'short' });
const LONG_MONTH = dayFormat({ month: 'long', year: 'numeric' });
const DAY_HEADING = dayFormat({ weekday: 'short', day: 'numeric', month: 'short' });
const DAY_HEADING_WITH_YEAR = dayFormat({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const SHORT_DATE = dayFormat({ day: 'numeric', month: 'short' });

/** Returns YYYY-MM-DD for a Date object in local time. */
export function toLocalIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Returns YYYY-MM for a Date object in local time. */
export function toMonthKey(date: Date = new Date()): string {
  return toLocalIsoDate(date).slice(0, 7);
}

/** Returns a YYYY-MM-DD shifted by deltaDays from the given ISO date. */
export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return toLocalIsoDate(dt);
}

/** True for a real day in YYYY-MM-DD form, so not for 2026-02-31. */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** "December", or "Sep 2027" when it isn't this year. */
export function formatMonthName(monthKey: string): string {
  const [month, year] = formatMonthLabel(monthKey).split(' ');
  return monthKey.slice(0, 4) === toMonthKey().slice(0, 4) ? month : `${month.slice(0, 3)} ${year}`;
}

/** "Dec" */
export function formatShortMonth(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  return SHORT_MONTH.format(Date.UTC(y, m - 1, 1));
}

/** The last day of a YYYY-MM month. */
export function monthEndIso(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  return toLocalIsoDate(new Date(y, m, 0));
}

/** Shifts a YYYY-MM month key by deltaMonths. */
export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(y, m - 1 + deltaMonths, 1);
  return toMonthKey(dt);
}

/** Formats YYYY-MM as e.g. "December 2026". */
export function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  return LONG_MONTH.format(Date.UTC(y, m - 1, 1));
}

/** Formats YYYY-MM-DD for daily ledger group headers (Today, Yesterday, or "Sat, 26 Dec"). */
export function formatDayHeading(isoDate: string, todayIso: string = toLocalIsoDate()): string {
  if (isoDate === todayIso) return 'Today';
  if (isoDate === shiftIsoDate(todayIso, -1)) return 'Yesterday';
  if (isoDate === shiftIsoDate(todayIso, 1)) return 'Tomorrow';

  const [y, m, d] = isoDate.split('-').map(Number);
  const [todayYear] = todayIso.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return (y === todayYear ? DAY_HEADING : DAY_HEADING_WITH_YEAR).format(Date.UTC(y, m - 1, d));
}

/** Formats YYYY-MM-DD compactly for inline metadata. */
export function formatShortDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return SHORT_DATE.format(Date.UTC(y, m - 1, d));
}

/** The same, with the year added unless it is this year. */
export function formatDateWithYear(isoDate: string, todayIso: string = toLocalIsoDate()): string {
  const short = formatShortDate(isoDate);
  return isoDate.slice(0, 4) === todayIso.slice(0, 4) ? short : `${short}, ${isoDate.slice(0, 4)}`;
}
