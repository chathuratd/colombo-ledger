import type { AppRoute } from '../types';

export type PlanTab = 'budgets' | 'recurring' | 'owed' | 'goals';

export interface AppLocation {
  route: AppRoute;
  planTab: PlanTab;
  /** The bank or company that is open, on the Banks page. */
  institutionId?: string;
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

/** Reads "#/plan/bills" and "#/banks/some-id" style hashes. Unknown paths fall back to the overview. */
export function parseHash(hash: string): AppLocation {
  const [routeSegment = '', subSegment = ''] = hash.replace(/^#?\/?/, '').split('/');
  const route = findKey(ROUTE_SEGMENTS, routeSegment) ?? 'overview';
  return {
    route,
    planTab: findKey(PLAN_TAB_SEGMENTS, subSegment) ?? 'budgets',
    ...(route === 'institutions' && subSegment && { institutionId: subSegment }),
  };
}

export function toHash({ route, planTab, institutionId }: AppLocation): string {
  const segment = ROUTE_SEGMENTS[route];
  if (route === 'plan') return `#/${segment}/${PLAN_TAB_SEGMENTS[planTab]}`;
  if (route === 'institutions' && institutionId) return `#/${segment}/${institutionId}`;
  return `#/${segment}`;
}
