import {
  ArrowLeft,
  BarChart3,
  House,
  Landmark,
  Mic,
  Moon,
  Plus,
  ReceiptText,
  Settings,
  Sprout,
  Sun,
  Target,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import type { AppRoute } from '../types';
import { iconBtn } from './ui';

interface NavItem {
  route: AppRoute;
  label: string;
  icon: LucideIcon;
}

const NAV_ITEMS: NavItem[] = [
  { route: 'overview', label: 'Home', icon: House },
  { route: 'transactions', label: 'History', icon: ReceiptText },
  { route: 'accounts', label: 'Accounts', icon: Wallet },
  { route: 'investments', label: 'Investments', icon: Sprout },
  { route: 'institutions', label: 'Banks', icon: Landmark },
  { route: 'plan', label: 'Plan', icon: Target },
  { route: 'reports', label: 'Reports', icon: BarChart3 },
  { route: 'settings', label: 'Settings', icon: Settings },
];

const APP_NAME = 'Colombo Ledger';

const navItem = (route: AppRoute) => NAV_ITEMS.find((item) => item.route === route)!;

const TABS_BEFORE_ADD = [navItem('overview'), navItem('transactions')];
const TABS_AFTER_ADD = [navItem('plan'), navItem('reports')];

/** Pages without a tab of their own get a back arrow in the phone app bar. */
const SECONDARY_ROUTES: AppRoute[] = ['accounts', 'investments', 'institutions', 'settings'];

const railItem =
  'w-full min-h-14 lg:min-h-12 px-1 lg:px-3 rounded-2xl flex flex-col lg:flex-row items-center justify-center lg:justify-start gap-1 lg:gap-3 text-xs lg:text-sm transition-colors';

export function AppShell({
  route,
  title,
  onNavigate,
  onBack,
  isDark,
  onToggleTheme,
  onAddEntry,
  onOpenVoice,
  children,
}: {
  route: AppRoute;
  /** In place of the page's name, for one item of a list. */
  title?: string;
  onNavigate: (route: AppRoute) => void;
  onBack: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  onAddEntry: () => void;
  onOpenVoice: () => void;
  children: ReactNode;
}) {
  const isSecondary = SECONDARY_ROUTES.includes(route);
  const pageName = title ?? (route === 'overview' ? APP_NAME : navItem(route).label);

  // For the browser's tab, its history and screen readers.
  useEffect(() => {
    document.title = pageName === APP_NAME ? APP_NAME : `${pageName} · ${APP_NAME}`;
    return () => {
      document.title = APP_NAME;
    };
  }, [pageName]);
  const ThemeIcon = isDark ? Sun : Moon;

  const renderTab = (item: NavItem) => {
    const active = route === item.route;
    return (
      <button
        key={item.route}
        type="button"
        onClick={() => onNavigate(item.route)}
        aria-current={active ? 'page' : undefined}
        className={`h-full min-w-0 flex flex-col items-center justify-center gap-0.5 text-xs transition-colors ${
          active ? 'text-accent font-semibold' : 'text-ink-muted font-medium'
        }`}
      >
        <span
          className={`h-8 w-14 rounded-full inline-flex items-center justify-center transition-colors ${
            active ? 'bg-accent-soft' : ''
          }`}
        >
          <item.icon className="w-[22px] h-[22px]" strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
        </span>
        {item.label}
      </button>
    );
  };

  return (
    <div className="min-h-dvh bg-canvas text-ink flex flex-col md:flex-row">
      <a
        href="#main-content"
        onClick={(e) => {
          // The hash holds the current page, so move focus directly instead of following it.
          e.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2.5 focus:rounded-lg focus:bg-accent focus:text-accent-ink focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Tablet: compact rail. Desktop: full sidebar. Scrolls when a phone is held sideways. */}
      <aside className="hidden md:flex flex-col shrink-0 w-[92px] lg:w-[240px] sticky top-0 h-dvh overflow-y-auto [scrollbar-width:thin] border-r border-rule bg-sheet pl-safe">
        <button
          type="button"
          onClick={() => onNavigate('overview')}
          aria-label="Colombo Ledger, go to Home"
          className="hidden lg:flex items-center min-h-12 mx-3 mt-5 mb-3 px-3 rounded-2xl font-display text-[22px] font-semibold tracking-tight text-ink whitespace-nowrap"
        >
          Colombo Ledger
        </button>

        <div className="px-2 lg:px-3 pt-3 lg:pt-0 pb-3 space-y-2">
          <button
            type="button"
            onClick={onAddEntry}
            className={`${railItem} font-semibold bg-accent text-accent-ink hover:bg-accent-hover active:scale-[0.98]`}
          >
            <Plus className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>
              Add<span className="hidden lg:inline"> entry</span>
            </span>
          </button>
          <button
            type="button"
            onClick={onOpenVoice}
            className={`${railItem} font-semibold bg-accent-soft text-accent hover:bg-accent hover:text-accent-ink active:scale-[0.98]`}
          >
            <Mic className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>
              Voice<span className="hidden lg:inline"> entry</span>
            </span>
          </button>
        </div>

        <nav aria-label="Primary navigation" className="px-2 lg:px-3 space-y-0.5 flex-1">
          {NAV_ITEMS.map((item) => {
            const active = route === item.route;
            return (
              <button
                key={item.route}
                type="button"
                onClick={() => onNavigate(item.route)}
                aria-current={active ? 'page' : undefined}
                className={`${railItem} ${
                  active
                    ? 'bg-accent-soft text-accent font-semibold'
                    : 'text-ink-muted hover:text-ink hover:bg-subtle font-medium'
                }`}
              >
                <item.icon className="w-5 h-5 shrink-0" strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="px-2 lg:px-3 py-3 mt-3 border-t border-rule">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={`Switch to ${isDark ? 'light' : 'dark'} theme`}
            className={`${railItem} font-medium text-ink-muted hover:text-ink hover:bg-subtle`}
          >
            <ThemeIcon className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>
              {isDark ? 'Light' : 'Dark'}
              <span className="hidden lg:inline"> theme</span>
            </span>
          </button>
          <p className="hidden lg:block px-3 pt-2 text-xs text-ink-muted leading-relaxed">
            <kbd className="font-mono px-1 py-0.5 bg-subtle rounded text-ink">v</kbd> voice,{' '}
            <kbd className="font-mono px-1 py-0.5 bg-subtle rounded text-ink">n</kbd> add,{' '}
            <kbd className="font-mono px-1 py-0.5 bg-subtle rounded text-ink">/</kbd> search
          </p>
        </div>
      </aside>

      {/* Phone app bar: brand on Home, page name everywhere else */}
      <header className="md:hidden sticky top-0 z-30 bg-sheet border-b border-rule pt-safe">
        <div className="h-[var(--app-bar-height)] flex items-center justify-between gap-2 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(0.25rem,env(safe-area-inset-right))]">
          <div className="flex items-center min-w-0">
            {isSecondary && (
              <button type="button" onClick={onBack} aria-label="Back" className={`${iconBtn} -ml-3`}>
                <ArrowLeft className="w-[22px] h-[22px]" aria-hidden="true" />
              </button>
            )}
            <p
              aria-hidden={route !== 'overview'}
              className="font-display text-xl font-semibold tracking-tight text-ink truncate"
            >
              {pageName}
            </p>
          </div>
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onOpenVoice}
              aria-label="Voice entry"
              className={`min-h-12 px-1 inline-flex items-center group ${route === 'settings' ? 'mr-2' : ''}`}
            >
              <span className="h-10 px-3.5 rounded-full bg-accent-soft text-accent text-sm font-semibold inline-flex items-center gap-1.5 group-active:bg-accent group-active:text-accent-ink transition-colors">
                <Mic className="w-[18px] h-[18px]" aria-hidden="true" />
                {/* On the narrowest phones the page's name needs the room more. */}
                <span className="max-[359px]:hidden">Voice</span>
              </span>
            </button>
            {route !== 'settings' && (
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                aria-label="Settings"
                className={iconBtn}
              >
                <Settings className="w-[22px] h-[22px]" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 min-w-0 pl-safe md:pl-0 pr-safe pb-[calc(var(--tab-bar-height)+1.5rem+env(safe-area-inset-bottom))] md:pb-12 focus:outline-none"
      >
        {children}
      </main>

      <nav
        aria-label="Mobile navigation"
        className="mobile-tab-bar md:hidden fixed inset-x-0 bottom-0 z-30 bg-sheet border-t border-rule pb-safe"
      >
        <div className="h-[var(--tab-bar-height)] grid grid-cols-5 items-center pl-[max(0.25rem,env(safe-area-inset-left))] pr-[max(0.25rem,env(safe-area-inset-right))]">
          {TABS_BEFORE_ADD.map(renderTab)}
          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={onAddEntry}
              aria-label="Add entry"
              className="size-14 -mt-5 rounded-full bg-accent text-accent-ink ring-4 ring-sheet inline-flex items-center justify-center active:scale-95 active:bg-accent-hover transition-[transform,background-color] duration-150"
            >
              <Plus className="w-7 h-7" strokeWidth={2.25} aria-hidden="true" />
            </button>
          </div>
          {TABS_AFTER_ADD.map(renderTab)}
        </div>
      </nav>
    </div>
  );
}
