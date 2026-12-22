import { useCallback, useRef } from 'react';

/**
 * Lightweight stale-response guard for async IPC fetches.
 * Call `const id = next()` before starting a fetch and bail out if `!isLatest(id)` when it resolves.
 */
export function useLatestRequest() {
  const ref = useRef(0);

  const next = useCallback(() => {
    ref.current += 1;
    return ref.current;
  }, []);

  const isLatest = useCallback((id: number) => ref.current === id, []);

  const cancel = useCallback(() => {
    ref.current += 1;
  }, []);

  return { next, isLatest, cancel };
}
