import type { AppRoute, TransactionFilters } from '../types';
import { filtersFromParams, filtersToParams } from './filters';

export type PlanTab = 'budgets' | 'recurring' | 'owed' | 'goals';

export interface AppLocation {
  route: AppRoute;
  planTab: PlanTab;
  /** The bank or company that is open, on the Banks page. */
  institutionId?: string;
  /** What History shows. Left out when it shows everything. */
  filters?: TransactionFilters;
}

/** What a shortcut on the app's icon opens. The addresses are in manifest.webmanifest. */
export type StartAction = 'add' | 'voice';

/** Reads "#/add" and "#/voice". Neither is a page: each opens a form on top of one. */
export function parseStartAction(hash: string): StartAction | undefined {
  const name = hash.replace(/^#?\/?/, '');
  return name === 'add' || name === 'voice' ? name : undefined;
}

const ROUTE_SEGMENTS: Record<AppRoute, string> = {
  overview: '',
  transactions: 'history',
  accounts: 'accounts',
  investments: 'investments',
  institutions: 'banks',
  plan: 'plan',
  reports: 'reports',
  settings: 'settings',
};

const PLAN_TAB_SEGMENTS: Record<PlanTab, string> = {
  budgets: 'budgets',
  recurring: 'bills',
  owed: 'owed',
  goals: 'goals',
};

function findKey<K extends string>(map: Record<K, string>, value: string): K | undefined {
  return (Object.keys(map) as K[]).find((key) => map[key] === value);
}

/**
 * Reads "#/plan/bills", "#/banks/some-id" and "#/history?type=income" style hashes. Unknown paths fall
 * back to the overview.
 */
export function parseHash(hash: string): AppLocation {
  const [path = '', params = ''] = hash.replace(/^#?\/?/, '').split('?');
  const [routeSegment = '', subSegment = ''] = path.split('/');
  const route = findKey(ROUTE_SEGMENTS, routeSegment) ?? 'overview';
  return {
    route,
    planTab: findKey(PLAN_TAB_SEGMENTS, subSegment) ?? 'budgets',
    ...(route === 'institutions' && subSegment && { institutionId: subSegment }),
    ...(route === 'transactions' && params && { filters: filtersFromParams(params) }),
  };
}

export function toHash({ route, planTab, institutionId, filters }: AppLocation): string {
  const segment = ROUTE_SEGMENTS[route];
  if (route === 'plan') return `#/${segment}/${PLAN_TAB_SEGMENTS[planTab]}`;
  if (route === 'institutions' && institutionId) return `#/${segment}/${institutionId}`;
  const params = route === 'transactions' && filters ? filtersToParams(filters) : '';
  return `#/${segment}${params && `?${params}`}`;
}
