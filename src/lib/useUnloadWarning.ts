import { useEffect } from 'react';

/**
 * Has the browser ask before a reload or a closed tab loses something. Only while there is something
 * to lose, because listening for it makes going back to the page slower.
 */
export function useUnloadWarning(hasUnsaved: boolean): void {
  useEffect(() => {
    if (!hasUnsaved) return;
    const ask = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Chrome before 2024 looks at this instead.
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [hasUnsaved]);
}
