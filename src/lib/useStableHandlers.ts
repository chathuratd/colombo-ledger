import { useLayoutEffect, useRef, useState } from 'react';

/**
 * Gives back the same functions on every render, each doing what its latest version does. A memoized
 * page that gets them is only drawn again when what it shows has changed. For what happens on a tap,
 * not for anything that is read while drawing.
 */
export function useStableHandlers<T extends object>(handlers: T): T {
  const latestRef = useRef(handlers);
  useLayoutEffect(() => {
    latestRef.current = handlers;
  });
  const [stable] = useState(() => {
    const names = Object.keys(handlers) as Array<keyof T>;
    const callLatest = (name: keyof T) => (...args: unknown[]) =>
      (latestRef.current[name] as (...args: unknown[]) => unknown)(...args);
    return Object.fromEntries(names.map((name) => [name, callLatest(name)])) as T;
  });
  return stable;
}
