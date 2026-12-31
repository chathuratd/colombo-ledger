import type { BillType, SortOption, TransactionFilters } from '../types';

export const DEFAULT_FILTERS: TransactionFilters = {
  query: '',
  type: 'all',
  accountId: 'all',
  categoryId: 'all',
  personId: 'all',
  investmentId: 'all',
  month: 'all',
  sort: 'date-desc',
};

export const SORT_LABELS: Record<SortOption, string> = {
  'date-desc': 'Newest first',
  'date-asc': 'Oldest first',
  'amount-desc': 'Highest amount',
  'amount-asc': 'Lowest amount',
};

const TYPES: BillType[] = ['expense', 'income', 'transfer'];

/** What each filter is called in the address. */
const PARAMS: Record<keyof TransactionFilters, string> = {
  query: 'q',
  type: 'type',
  accountId: 'account',
  categoryId: 'category',
  personId: 'person',
  investmentId: 'investment',
  month: 'month',
  sort: 'sort',
};
const KEYS = Object.keys(PARAMS) as Array<keyof TransactionFilters>;

const isValid = (key: keyof TransactionFilters, value: string): boolean => {
  if (key === 'type') return (TYPES as string[]).includes(value);
  if (key === 'sort') return Object.hasOwn(SORT_LABELS, value);
  if (key === 'month') return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
  return value !== '';
};

/** "q=rent&month=2026-12", with only the filters that are on. */
export function filtersToParams(filters: TransactionFilters): string {
  const params = new URLSearchParams();
  for (const key of KEYS) {
    if (filters[key] !== DEFAULT_FILTERS[key]) params.set(PARAMS[key], filters[key]);
  }
  return params.toString();
}

/** Anything unknown or impossible is left out, so an old or mistyped address still opens. */
export function filtersFromParams(text: string): TransactionFilters {
  const params = new URLSearchParams(text);
  const found = KEYS.flatMap((key) => {
    const value = params.get(PARAMS[key]);
    return value !== null && isValid(key, value) ? [[key, value]] : [];
  });
  return { ...DEFAULT_FILTERS, ...Object.fromEntries(found) };
}
