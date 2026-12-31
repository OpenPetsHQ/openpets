import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

const keyPrefix = "openpets.reload.";

/** What `useKeepForReload` kept when the window reloaded; null when it did not, or nothing was kept. */
export function readBeforeReload<T>(key: string): T | null {
  const stored = window.sessionStorage.getItem(keyPrefix + key);
  if (stored === null) return null;
  try {
    return JSON.parse(stored) as T;
  } catch {
    return null;
  }
}

/**
 * Keeps where the user is while the component is mounted. Leaving the page forgets it, and closing
 * the window ends the session storage, so only a reload finds it again.
 */
export function useKeepForReload(key: string, value: unknown): void {
  useEffect(() => {
    window.sessionStorage.setItem(keyPrefix + key, JSON.stringify(value));
    return () => window.sessionStorage.removeItem(keyPrefix + key);
  }, [key, value]);
}

/** `useState` for a tab or an open item that a reload of the window returns to. */
export function useReloadState<T>(key: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => (
    readBeforeReload<T>(key) ?? (initial instanceof Function ? initial() : initial)
  ));
  useKeepForReload(key, value);
  return [value, setValue];
}
