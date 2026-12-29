import { Check, Undo2, X } from 'lucide-react';
import type { UndoEntry } from '../types';

export function UndoToast({
  entry,
  notice,
  inline = false,
  onUndo,
  onDismiss,
}: {
  entry: UndoEntry | null;
  notice?: { id: string; label: string } | null;
  /** Renders in the normal flow, for use inside a sheet (which covers floating toasts). */
  inline?: boolean;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  if (!entry && !notice) return null;

  const isUndo = Boolean(entry);
  const label = entry ? entry.label : notice!.label;
  const key = entry ? entry.id : notice!.id;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`animate-toast ${
        inline
          ? ''
          : 'fixed left-3 right-3 bottom-[calc(var(--tab-bar-height)+1.75rem+env(safe-area-inset-bottom))] md:left-auto md:right-6 md:bottom-6 md:min-w-[340px] md:max-w-md z-50'
      }`}
    >
      <div className="bg-ink text-canvas rounded-2xl shadow-lg overflow-hidden">
        <div className="flex items-center justify-between gap-2 pl-4 pr-1.5 py-1.5 min-h-[54px]">
          <span className="text-sm font-medium inline-flex items-center gap-2 min-w-0">
            {!isUndo && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
            <span className="line-clamp-2 break-words">{label}</span>
          </span>
          <div className="flex items-center gap-0.5 shrink-0">
            {isUndo && (
              <button
                type="button"
                onClick={onUndo}
                className="inline-flex items-center gap-1.5 min-h-[48px] px-3 rounded-xl text-[15px] font-semibold text-canvas hover:bg-canvas/15 transition-colors whitespace-nowrap"
              >
                <Undo2 className="w-4 h-4" aria-hidden="true" />
                Undo
              </button>
            )}
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss notification"
              className="inline-flex items-center justify-center min-h-[48px] min-w-[48px] rounded-xl text-canvas/80 hover:text-canvas hover:bg-canvas/15 transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        {isUndo && (
          <div key={key} className="h-[2.5px] w-full bg-canvas/20">
            <div className="h-full w-full bg-canvas/70 undo-progress-bar" />
          </div>
        )}
      </div>
    </div>
  );
}
