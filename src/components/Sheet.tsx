import { X } from 'lucide-react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { useUnloadWarning } from '../lib/useUnloadWarning';
import { btnDangerSolid, btnSecondary } from './ui';

const EXIT_MS = 150;
const DISMISS_DISTANCE_PX = 96;
const DISMISS_VELOCITY_PX_PER_MS = 0.6;
const KEYBOARD_MIN_PX = 80;

const isPhone = () => window.matchMedia('(max-width: 767px)').matches;
const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * One modal surface for the whole app: a swipeable bottom sheet on phones, a side drawer
 * (`side`) or centred dialog (`center`) from tablet up.
 *
 * It uses the native <dialog>, so focus stays inside, the page behind is inert, focus
 * returns to the opener, and Escape or Android's back button closes it.
 */
export function Sheet({
  open,
  onClose,
  onExited,
  title,
  description,
  closeLabel = 'Close',
  variant = 'center',
  widthClass = 'md:max-w-[460px]',
  heightClass = '',
  isDirty = false,
  headerAction,
  initialFocusRef,
  onSubmit,
  footer,
  bodyClass = 'px-4 sm:px-5 py-4 space-y-5',
  children,
}: {
  open: boolean;
  /** Called when the person asks to close. The sheet stays open until `open` turns false. */
  onClose: () => void;
  /** Called once the sheet has left the screen and focus is back on its opener. */
  onExited?: () => void;
  title: ReactNode;
  description?: ReactNode;
  closeLabel?: string;
  variant?: 'side' | 'center';
  widthClass?: string;
  heightClass?: string;
  /** Ask before discarding typed input. */
  isDirty?: boolean;
  headerAction?: ReactNode;
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Wraps the content in a form so the footer's submit button and Enter both work. */
  onSubmit?: () => void;
  footer?: ReactNode;
  /** Pass null when the content manages its own scrolling. */
  bodyClass?: string | null;
  children: ReactNode;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const pressStartedOnBackdropRef = useRef(false);
  const dragRef = useRef<{ startY: number; startedAt: number; offset: number } | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const onExitedRef = useRef(onExited);
  onExitedRef.current = onExited;

  const [mounted, setMounted] = useState(open);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  if (open && !mounted) setMounted(true);

  useEffect(() => {
    const dialog = dialogRef.current;
    const panel = panelRef.current;
    if (!dialog || !panel) return;

    if (open) {
      dialog.removeAttribute('data-closing');
      panel.style.transform = '';
      if (!dialog.open) dialog.showModal();
      (initialFocusRef?.current ?? panel).focus({ preventScroll: true });
      return;
    }

    if (!dialog.open) return;
    setConfirmingDiscard(false);
    dialog.setAttribute('data-closing', '');
    const exit = panel.animate(
      isPhone()
        ? [{ transform: 'translateY(100%)' }]
        : [{ opacity: 0, transform: variant === 'side' ? 'translateX(24px)' : 'scale(0.98)' }],
      { duration: prefersReducedMotion() ? 0 : EXIT_MS, easing: 'ease-in', fill: 'forwards' },
    );
    // A timer, not the animation's end event, decides when the sheet is gone.
    const timer = window.setTimeout(() => {
      dialog.close();
      setMounted(false);
      onExitedRef.current?.();
    }, EXIT_MS);
    return () => {
      window.clearTimeout(timer);
      exit.cancel();
    };
    // `mounted` re-runs this once the dialog element exists.
  }, [open, mounted, variant, initialFocusRef]);

  // iOS draws its keyboard over the page, so lift the sheet by the covered height.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!open || !viewport) return;
    const update = () => {
      const covered = window.innerHeight - viewport.height - viewport.offsetTop;
      const inset = viewport.scale === 1 && covered > KEYBOARD_MIN_PX ? covered : 0;
      // Left out without a keyboard, so larger screens can center the panel.
      if (Math.round(inset) > 0) {
        dialogRef.current?.style.setProperty('--keyboard-inset', `${Math.round(inset)}px`);
      } else {
        dialogRef.current?.style.removeProperty('--keyboard-inset');
      }
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, [open, mounted]);

  useUnloadWarning(open && isDirty);

  if (!mounted) return null;

  const requestClose = () => {
    if (confirmingDiscard) setConfirmingDiscard(false);
    else if (isDirty) setConfirmingDiscard(true);
    else onClose();
  };

  const settleBack = () => {
    const panel = panelRef.current;
    if (!panel) return;
    const from = panel.style.transform;
    panel.style.transform = '';
    if (from && !prefersReducedMotion()) {
      panel.animate([{ transform: from }, { transform: 'translateY(0)' }], {
        duration: 200,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
      });
    }
  };

  const onDragStart = (e: ReactPointerEvent<HTMLElement>) => {
    if (!isPhone() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if ((e.target as Element).closest('button, a, input, select')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startY: e.clientY, startedAt: e.timeStamp, offset: 0 };
  };

  const onDragMove = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || !panelRef.current) return;
    drag.offset = Math.max(0, e.clientY - drag.startY);
    panelRef.current.style.transform = `translateY(${drag.offset}px)`;
  };

  const onDragEnd = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    const velocity = drag.offset / Math.max(1, e.timeStamp - drag.startedAt);
    const dismissed =
      e.type === 'pointerup' &&
      (drag.offset > DISMISS_DISTANCE_PX ||
        (drag.offset > 24 && velocity > DISMISS_VELOCITY_PX_PER_MS));
    if (!dismissed) {
      settleBack();
      return;
    }
    requestClose();
    // Spring back when closing was declined (unsaved input, still recording).
    window.setTimeout(() => {
      if (openRef.current) settleBack();
    }, 0);
  };

  const content = (
    <>
      <div
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
        className="shrink-0 touch-none md:touch-auto border-b border-rule"
      >
        <div className="sheet-handle md:hidden" aria-hidden="true" />
        <div className="flex items-center gap-2 pl-4 sm:pl-5 pr-2 sm:pr-3 pt-1.5 md:pt-3 pb-2 min-h-[56px]">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="font-display text-xl font-medium text-ink leading-snug">
              {title}
            </h2>
            {description && <p className="text-[13px] text-ink-muted leading-snug">{description}</p>}
          </div>
          {headerAction}
          <button
            type="button"
            onClick={requestClose}
            aria-label={closeLabel}
            className="size-12 shrink-0 inline-flex items-center justify-center rounded-full text-ink-muted hover:text-ink hover:bg-subtle active:bg-hover transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {bodyClass === null ? (
        children
      ) : (
        // `relative` keeps hidden screen-reader text next to the words it belongs to.
        <div className={`relative flex-1 min-h-0 overflow-y-auto overscroll-contain ${bodyClass}`}>
          {children}
        </div>
      )}

      {confirmingDiscard ? (
        <div
          role="alert"
          className="shrink-0 border-t border-rule bg-subtle px-4 sm:px-5 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] space-y-3"
        >
          <p className="text-[15px] font-semibold text-ink">Discard what you’ve typed?</p>
          <div className="grid grid-cols-2 gap-2.5">
            <button type="button" onClick={onClose} className={btnDangerSolid}>
              Discard
            </button>
            <button type="button" onClick={() => setConfirmingDiscard(false)} className={btnSecondary}>
              Keep editing
            </button>
          </div>
        </div>
      ) : (
        footer && (
          <div className="shrink-0 border-t border-rule bg-sheet px-4 sm:px-5 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] flex items-center gap-2.5">
            {footer}
          </div>
        )
      )}
    </>
  );

  const contentClass = 'flex flex-col flex-1 min-h-0';

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        requestClose();
      }}
      onClose={(e) => {
        // Browsers may force-close on a repeated Escape or back press.
        if (e.target !== e.currentTarget || !openRef.current) return;
        if (isDirty) {
          dialogRef.current?.showModal();
          setConfirmingDiscard(true);
        } else {
          onClose();
        }
      }}
      onPointerDown={(e) => {
        pressStartedOnBackdropRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && pressStartedOnBackdropRef.current) requestClose();
      }}
      // `clip`, not `hidden`: focusing a field while the sheet slides in must not scroll the dialog.
      className="sheet-dialog fixed inset-0 m-0 p-0 w-full h-dvh max-w-none max-h-none bg-transparent text-ink overflow-clip open:flex"
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        data-variant={variant}
        className={`sheet-panel mt-auto w-full bg-sheet rounded-t-[1.75rem] shadow-2xl overflow-clip flex flex-col outline-none ${widthClass} ${heightClass} ${
          variant === 'side'
            ? 'md:mt-0 md:ml-auto md:h-dvh md:rounded-none md:border-l md:border-rule'
            : 'md:m-auto md:rounded-3xl md:border md:border-rule'
        }`}
      >
        {onSubmit ? (
          <form
            noValidate
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              onSubmit();
              // Once any errors have rendered, take the person to the first one.
              window.setTimeout(() => {
                panelRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
              }, 0);
            }}
            className={contentClass}
          >
            {content}
          </form>
        ) : (
          <div className={contentClass}>{content}</div>
        )}
      </div>
    </dialog>
  );
}
