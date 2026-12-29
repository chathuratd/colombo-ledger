import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { parseHash, toHash, type AppLocation } from './navigation';

interface HistoryState {
  scrollY?: number;
  /** How many in-app steps can be undone before leaving the app. */
  depth?: number;
}

function readHistoryState(): HistoryState {
  return (window.history.state as HistoryState | null) ?? {};
}

/**
 * Keeps the current page in the URL hash so the phone's back button, reloads and shared
 * links work. New pages open at the top; going back restores the earlier scroll position.
 */
export function useAppLocation() {
  const [location, setLocation] = useState<AppLocation>(() => parseHash(window.location.hash));
  const locationRef = useRef(location);
  locationRef.current = location;
  const pendingScrollRef = useRef<number | null>(null);

  useEffect(() => {
    const previousRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';

    const onPopState = () => {
      const openSheets = document.querySelectorAll('dialog[open]:not([data-closing])');
      const topSheet = openSheets[openSheets.length - 1];
      if (topSheet) {
        // Back closes the open sheet first and stays on this page.
        const { depth = 0 } = readHistoryState();
        window.history.pushState(
          { scrollY: window.scrollY, depth: depth + 1 } satisfies HistoryState,
          '',
          toHash(locationRef.current),
        );
        topSheet.dispatchEvent(new Event('cancel', { cancelable: true }));
        return;
      }
      pendingScrollRef.current = readHistoryState().scrollY ?? 0;
      setLocation(parseHash(window.location.hash));
    };

    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.history.scrollRestoration = previousRestoration;
    };
  }, []);

  useLayoutEffect(() => {
    if (pendingScrollRef.current === null) return;
    window.scrollTo({ top: pendingScrollRef.current, behavior: 'instant' });
    pendingScrollRef.current = null;
    // Screen readers continue from the new page rather than the tapped control.
    document.getElementById('main-content')?.focus({ preventScroll: true });
  }, [location]);

  const navigate = useCallback((target: Partial<AppLocation>) => {
    const next: AppLocation = { ...locationRef.current, institutionId: undefined, ...target };
    const current = locationRef.current;

    if (next.route === current.route && next.institutionId === current.institutionId) {
      if (next.planTab !== current.planTab) {
        // Tabs inside a page replace the entry so Back leaves the page in one step.
        window.history.replaceState(window.history.state, '', toHash(next));
        setLocation(next);
        return;
      }
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'instant' : 'smooth' });
      return;
    }

    const state = readHistoryState();
    const depth = state.depth ?? 0;
    window.history.replaceState(
      { scrollY: window.scrollY, depth } satisfies HistoryState,
      '',
      toHash(current),
    );
    window.history.pushState({ scrollY: 0, depth: depth + 1 } satisfies HistoryState, '', toHash(next));
    pendingScrollRef.current = 0;
    setLocation(next);
  }, []);

  const goBack = useCallback(() => {
    if ((readHistoryState().depth ?? 0) > 0) window.history.back();
    else if (locationRef.current.institutionId) navigate({ route: 'institutions' });
    else navigate({ route: 'overview' });
  }, [navigate]);

  return { location, navigate, goBack };
}
