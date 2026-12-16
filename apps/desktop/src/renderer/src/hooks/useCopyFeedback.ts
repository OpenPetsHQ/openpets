import { useCallback, useEffect, useRef, useState } from "react";

export interface CopyFeedbackState {
  readonly copied: boolean;
  copy(text: string): Promise<void>;
  reset(): void;
}

/**
 * Tracks transient clipboard copy confirmation with automatic timeout cleanup
 * on repeated copies and component unmount.
 */
export function useCopyFeedback(resetDelayMs = 2000): CopyFeedbackState {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  const clearResetTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const reset = useCallback(() => {
    clearResetTimer();
    setCopied(false);
  }, [clearResetTimer]);

  const copy = useCallback(async (text: string) => {
    if (!text) return;
    clearResetTimer();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setCopied(false);
      }, resetDelayMs);
    } catch {
      setCopied(false);
    }
  }, [clearResetTimer, resetDelayMs]);

  useEffect(() => clearResetTimer, [clearResetTimer]);

  return { copied, copy, reset };
}
