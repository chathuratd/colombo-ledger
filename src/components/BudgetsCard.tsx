import { AlertTriangle } from 'lucide-react';
import type { BudgetProgress } from '../lib/planning';
import { card, cardLink, ProgressBar } from './ui';

const SHOWN = 3;

/** The month's budgets on Home, the fullest ones first. */
export function BudgetsCard({ rows, onOpenPlan }: { rows: BudgetProgress[]; onOpenPlan: () => void }) {
  if (rows.length === 0) return null;
  return (
    <section aria-label="Budgets" className={`${card} p-4 sm:p-5`}>
      <div className="flex items-center justify-between gap-2 -mt-2">
        <h2 className="text-base font-semibold text-ink">Budgets</h2>
        <button type="button" onClick={onOpenPlan} className={cardLink}>
          {rows.length > SHOWN ? `All ${rows.length}` : 'Open plan'}
        </button>
      </div>
      <ul className="space-y-3.5 mt-1">
        {rows.slice(0, SHOWN).map((row) => {
          const isOver = row.status === 'over';
          const isNear = row.status === 'near';
          return (
            <li key={row.budget.id} className="space-y-1.5">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="font-medium text-ink truncate">{row.categoryName}</span>
                <span
                  className={`shrink-0 inline-flex items-center gap-1 ${
                    isOver
                      ? 'text-expense font-semibold'
                      : isNear
                        ? 'text-warning font-semibold'
                        : 'text-ink-muted'
                  }`}
                >
                  {(isOver || isNear) && (
                    <AlertTriangle className="w-3.5 h-3.5" aria-label={isOver ? 'Over budget' : 'Near limit'} />
                  )}
                  <span className="tabular-amount">{row.percent}%</span>
                </span>
              </div>
              <ProgressBar percent={row.percent} tone={isOver ? 'expense' : isNear ? 'warning' : 'accent'} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
