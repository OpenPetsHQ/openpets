import { useCallback, useEffect, useRef, useState } from "react";

export interface TransientToastState<T> {
  readonly toast: T | null;
  showToast(next: T | null, durationMs?: number): void;
  clearToast(): void;
}

/**
 * Manages a transient UI status/toast value that automatically clears after
 * a bounded timeout, resetting timers on updates and cleaning up on unmount.
 */
export function useTransientToast<T = string>(defaultDurationMs = 2200): TransientToastState<T> {
  const [toast, setToast] = useState<T | null>(null);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const clearToast = useCallback(() => {
    clearTimer();
    setToast(null);
  }, [clearTimer]);

  const showToast = useCallback((next: T | null, durationMs?: number) => {
    clearTimer();
    if (next === null || next === "") {
      setToast(null);
      return;
    }
    setToast(next);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setToast(null);
    }, durationMs ?? defaultDurationMs);
  }, [clearTimer, defaultDurationMs]);

  useEffect(() => clearTimer, [clearTimer]);

  return { toast, showToast, clearToast };
}
