import { useEffect, useRef } from "react";

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  return (
    target instanceof HTMLInputElement
    || target instanceof HTMLTextAreaElement
    || target instanceof HTMLSelectElement
  );
}

function hasActiveTopLayerOverlay(): boolean {
  if (typeof document === "undefined") {
    return false;
  }
  if (document.querySelector("dialog[open]")) {
    return true;
  }
  try {
    if (document.querySelector(":popover-open")) {
      return true;
    }
  } catch {
    // Older/jsdom environments may not support :popover-open selector matching.
  }
  return false;
}

/**
 * Shared Escape-to-go-back hook for Control Center detail views.
 * Automatically yields to open `<dialog>` modals, open popovers, and focused
 * text inputs, and honors an optional `onBeforeBack` guard (e.g. unsaved edits).
 */
export function useEscapeBack(
  onBack: () => void,
  options?: {
    readonly disabled?: boolean;
    readonly onBeforeBack?: () => boolean;
  },
): void {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  const onBeforeBackRef = useRef(options?.onBeforeBack);
  onBeforeBackRef.current = options?.onBeforeBack;
  const disabled = options?.disabled ?? false;

  useEffect(() => {
    if (disabled) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) {
        return;
      }
      if (isEditableElement(event.target) || hasActiveTopLayerOverlay()) {
        return;
      }
      if (onBeforeBackRef.current && !onBeforeBackRef.current()) {
        return;
      }
      event.preventDefault();
      onBackRef.current();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [disabled]);
}
