import { EllipsisVertical, type LucideIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { Sheet } from './Sheet';
import { iconBtn } from './ui';

export interface RowAction {
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  danger?: boolean;
}

/** Icon buttons from tablet up; one "more" button with a labelled action sheet on phones. */
export function RowActions({
  subject,
  actions,
  alwaysMenu = false,
}: {
  subject: string;
  actions: RowAction[];
  /** For rows with too many actions to tell apart by icon. */
  alwaysMenu?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const chosenRef = useRef<RowAction | null>(null);

  return (
    <>
      {!alwaysMenu && (
        <div className="hidden md:flex items-center">
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              onClick={action.onSelect}
              aria-label={`${action.label}: ${subject}`}
              title={action.label}
              className={`${iconBtn} ${action.danger ? 'hover:text-expense hover:bg-expense-soft' : ''}`}
            >
              <action.icon className="w-[18px] h-[18px]" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`More actions for ${subject}`}
        aria-haspopup="dialog"
        className={`${alwaysMenu ? '' : 'md:hidden'} ${iconBtn}`}
      >
        <EllipsisVertical className="w-5 h-5" aria-hidden="true" />
      </button>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        // Act after the menu has gone, so a form it opens can return focus to this row.
        onExited={() => {
          const chosen = chosenRef.current;
          chosenRef.current = null;
          chosen?.onSelect();
        }}
        title={subject}
        bodyClass="p-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      >
        <ul>
          {actions.map((action) => (
            <li key={action.label}>
              <button
                type="button"
                onClick={() => {
                  chosenRef.current = action;
                  setOpen(false);
                }}
                className={`w-full min-h-[52px] px-3 rounded-2xl flex items-center gap-3.5 text-left text-base font-medium transition-colors ${
                  action.danger
                    ? 'text-expense hover:bg-expense-soft active:bg-expense-soft'
                    : 'text-ink hover:bg-subtle active:bg-hover'
                }`}
              >
                <action.icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                {action.label}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}
