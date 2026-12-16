import { useCallback, useEffect, useMemo, useRef } from "react";

export interface LatestRequestGuard {
  /** Starts a new request generation and returns its numeric token. */
  begin(): number;
  /** True only if the component is mounted and `id` is still the latest request. */
  isCurrent(id: number): boolean;
  /** True while the owning component remains mounted. */
  isMounted(): boolean;
  /** Cancels any in-flight request tokens without marking unmounted. */
  invalidate(): void;
}

/**
 * Coordinates mounted state and monotonic request tokens across async fetches
 * so stale responses or post-unmount continuations cannot update state.
 */
export function useLatestRequest(): LatestRequestGuard {
  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
    };
  }, []);

  const begin = useCallback(() => {
    requestIdRef.current += 1;
    return requestIdRef.current;
  }, []);

  const isCurrent = useCallback((id: number) => {
    return mountedRef.current && id === requestIdRef.current;
  }, []);

  const isMounted = useCallback(() => mountedRef.current, []);

  const invalidate = useCallback(() => {
    requestIdRef.current += 1;
  }, []);

  return useMemo(
    () => ({ begin, isCurrent, isMounted, invalidate }),
    [begin, isCurrent, isMounted, invalidate],
  );
}
