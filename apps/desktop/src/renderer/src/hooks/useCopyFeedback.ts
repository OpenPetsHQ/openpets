import { useCallback, useEffect, useRef, useState } from "react";

export interface CopyFeedbackState {
  readonly copied: boolean;
  readonly copiedKey: string | null;
  copy(text: string, key?: string): Promise<boolean>;
  reset(): void;
}

/**
 * Tracks transient clipboard copy confirmation (for single or keyed copy
 * controls) with automatic timeout cleanup on repeat copies and unmount.
 */
export function useCopyFeedback(resetDelayMs = 2000): CopyFeedbackState {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const clearResetTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const reset = useCallback(() => {
    clearResetTimer();
    setCopiedKey(null);
  }, [clearResetTimer]);

  const copy = useCallback(async (text: string, key = "default"): Promise<boolean> => {
    if (!text) return false;
    clearResetTimer();
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setCopiedKey(null);
      }, resetDelayMs);
      return true;
    } catch {
      setCopiedKey(null);
      return false;
    }
  }, [clearResetTimer, resetDelayMs]);

  useEffect(() => clearResetTimer, [clearResetTimer]);

  return {
    copied: copiedKey !== null,
    copiedKey,
    copy,
    reset,
  };
}
