import { AlertCircle, BookOpen, RotateCcw } from 'lucide-react';
import type { ReactNode } from 'react';
import { btnPrimary, card } from './ui';

/** Mirrors the Home layout so nothing jumps when the data arrives. */
export function LoadingLedgerSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading ledger data">
      <div className="h-[200px] rounded-3xl bg-subtle" />
      <div className="grid grid-cols-5 gap-1.5 sm:gap-3">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-14 sm:h-12 rounded-2xl bg-subtle" />
        ))}
      </div>
      <div className="h-[196px] rounded-2xl bg-subtle" />
      <div className={`${card} divide-y divide-rule`}>
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3">
            <div className="size-10 rounded-xl bg-subtle shrink-0" />
            <div className="space-y-2 flex-1">
              <div className="h-4 w-2/3 bg-subtle rounded" />
              <div className="h-3 w-1/2 bg-subtle rounded" />
            </div>
            <div className="h-4 w-16 bg-subtle rounded shrink-0" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ErrorState({
  title = 'Could not load your ledger',
  message,
  onRetry,
  actions,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  /** Buttons, for when trying again isn't the way out. */
  actions?: ReactNode;
}) {
  return (
    <div
      role="alert"
      className={`${card} p-6 sm:p-8 max-w-lg mx-auto text-center space-y-4`}
    >
      <div className="w-11 h-11 rounded-full bg-expense-soft text-expense mx-auto flex items-center justify-center">
        <AlertCircle className="w-5 h-5" aria-hidden="true" />
      </div>
      <div className="space-y-1.5">
        <h2 className="text-lg font-semibold text-ink">{title}</h2>
        <p className="text-sm text-ink-muted leading-relaxed">{message}</p>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className={btnPrimary}
        >
          <RotateCcw className="w-4 h-4" aria-hidden="true" />
          Try again
        </button>
      )}
      {actions && <div className="flex flex-wrap justify-center gap-2.5">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className={`${card} py-10 px-5 text-center space-y-4`}>
      <div className="w-11 h-11 rounded-full bg-subtle text-ink-muted mx-auto flex items-center justify-center">
        {icon ?? <BookOpen className="w-5 h-5" aria-hidden="true" />}
      </div>
      <div className="space-y-1 max-w-sm mx-auto">
        <h2 className="text-base font-semibold text-ink">{title}</h2>
        <p className="text-sm text-ink-muted leading-relaxed">{description}</p>
      </div>
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}
