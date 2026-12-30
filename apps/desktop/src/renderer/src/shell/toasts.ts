import { useEffect, useRef } from "react";

/**
 * The outcome of something the user just did, or news that can wait. Toasts float in the
 * window corner, so they never move the page. A condition that lasts, such as an expired
 * invitation, belongs in the page as a `PageNotice` instead.
 */
export type ToastTone = "success" | "error" | "news";

export interface ToastAction {
  readonly label: string;
  readonly onClick: () => void;
}

export interface Toast {
  readonly id: number;
  readonly tone: ToastTone;
  readonly message: string;
  /** Stands in for the icon, such as the badge someone just earned. */
  readonly pictureUrl?: string;
  readonly action?: ToastAction;
  /** Null keeps the toast until someone closes it. */
  readonly durationMs: number | null;
  /** Called when the user closes or acts on the toast, not when it runs out or is replaced. */
  readonly onDismiss?: () => void;
}

export interface ToastOptions {
  readonly tone?: ToastTone;
  readonly pictureUrl?: string;
  readonly action?: ToastAction;
  readonly onDismiss?: () => void;
}

const shortestSuccessMs = 3_200;
const readingMsPerCharacter = 75;
/** Long enough to read the message and reach its button. */
const actionDurationMs = 8_000;

function successDurationMs(message: string): number {
  return Math.max(shortestSuccessMs, message.length * readingMsPerCharacter);
}

let toasts: readonly Toast[] = [];
let nextToastId = 1;
const listeners = new Set<() => void>();

function publish(next: readonly Toast[]): void {
  toasts = next;
  for (const listener of listeners) listener();
}

export function getToasts(): readonly Toast[] {
  return toasts;
}

export function subscribeToToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Shows a toast, replacing the one with the same tone so repeated actions never pile up. */
export function showToast(message: string, options: ToastOptions = {}): number {
  const { tone = "success", pictureUrl, action, onDismiss } = options;
  const id = nextToastId++;
  let durationMs: number | null = null;
  if (tone === "success") {
    durationMs = action ? actionDurationMs : successDurationMs(message);
  }
  const others = toasts.filter((toast) => toast.tone !== tone);
  publish([...others, { id, tone, message, pictureUrl, action, onDismiss, durationMs }]);
  return id;
}

export function dismissToast(id: number): void {
  if (toasts.some((toast) => toast.id === id)) {
    publish(toasts.filter((toast) => toast.id !== id));
  }
}

/** Shows a toast for as long as `message` is set and the calling page is mounted. */
function useStateToast(tone: ToastTone, message: string | null | undefined, options: Omit<ToastOptions, "tone">): void {
  const latest = useRef(options);
  latest.current = options;
  const actionLabel = options.action?.label;

  useEffect(() => {
    if (!message) return;
    const id = showToast(message, {
      tone,
      action: actionLabel === undefined
        ? undefined
        : { label: actionLabel, onClick: () => latest.current.action?.onClick() },
      onDismiss: () => latest.current.onDismiss?.(),
    });
    return () => dismissToast(id);
  }, [tone, message, actionLabel]);
}

/** Keeps an error in the corner until it is cleared, closed, or its page goes away. */
export function useErrorToast(
  message: string | null | undefined,
  options: Omit<ToastOptions, "tone"> = {},
): void {
  useStateToast("error", message, options);
}

/** Keeps good news in the corner until it is read. */
export function useNewsToast(
  message: string | null | undefined,
  options: Omit<ToastOptions, "tone"> = {},
): void {
  useStateToast("news", message, options);
}
