import type { AppRoute } from '../types';

export type PlanTab = 'budgets' | 'recurring' | 'owed' | 'goals';

export interface AppLocation {
  route: AppRoute;
  planTab: PlanTab;
}

const ROUTE_SEGMENTS: Record<AppRoute, string> = {
  overview: '',
  transactions: 'history',
  accounts: 'accounts',
  investments: 'investments',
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

/** Reads "#/plan/bills" style hashes. Unknown paths fall back to the overview. */
export function parseHash(hash: string): AppLocation {
  const [routeSegment = '', tabSegment = ''] = hash.replace(/^#?\/?/, '').split('/');
  return {
    route: findKey(ROUTE_SEGMENTS, routeSegment) ?? 'overview',
    planTab: findKey(PLAN_TAB_SEGMENTS, tabSegment) ?? 'budgets',
  };
}

export function toHash({ route, planTab }: AppLocation): string {
  const segment = ROUTE_SEGMENTS[route];
  if (route === 'plan') return `#/${segment}/${PLAN_TAB_SEGMENTS[planTab]}`;
  return `#/${segment}`;
}
