import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

export type PopoverPlacement = "bottom-end" | "bottom-start" | "top-start" | "top-end";

export interface UseAnchoredPopoverOptions {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly triggerRef: RefObject<HTMLElement | null>;
  readonly popoverRef: RefObject<HTMLElement | null>;
  readonly placement?: PopoverPlacement;
  readonly matchTriggerWidth?: boolean;
  readonly offset?: number;
  readonly viewportPadding?: number;
  readonly returnFocusOnEscape?: boolean;
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

function positionPopover(
  trigger: HTMLElement,
  popover: HTMLElement,
  placement: PopoverPlacement,
  matchTriggerWidth: boolean,
  offset: number,
  viewportPadding: number,
): void {
  const triggerRect = trigger.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const maxWidth = Math.max(160, viewportWidth - viewportPadding * 2);

  popover.style.maxWidth = `${maxWidth}px`;
  if (matchTriggerWidth) {
    popover.style.minWidth = `${Math.min(Math.round(triggerRect.width), maxWidth)}px`;
  }

  const popoverRect = popover.getBoundingClientRect();
  const popoverWidth = Math.min(popoverRect.width || triggerRect.width || 220, maxWidth);
  const naturalHeight = popoverRect.height || 200;

  const spaceBelow = viewportHeight - triggerRect.bottom - offset - viewportPadding;
  const spaceAbove = triggerRect.top - offset - viewportPadding;
  const preferTop = placement.startsWith("top");
  const openAbove = preferTop
    ? (spaceAbove >= naturalHeight || spaceAbove >= spaceBelow)
    : (spaceBelow < naturalHeight && spaceAbove > spaceBelow);

  const availableHeight = Math.max(120, openAbove ? spaceAbove : spaceBelow);
  const clampedHeight = Math.min(naturalHeight, availableHeight);
  const top = openAbove
    ? clamp(triggerRect.top - offset - clampedHeight, viewportPadding, viewportHeight - viewportPadding - clampedHeight)
    : clamp(triggerRect.bottom + offset, viewportPadding, viewportHeight - viewportPadding - clampedHeight);

  const alignEnd = placement.endsWith("end");
  const rawLeft = alignEnd
    ? triggerRect.right - popoverWidth
    : triggerRect.left;
  const left = clamp(rawLeft, viewportPadding, viewportWidth - viewportPadding - popoverWidth);

  popover.style.top = `${Math.round(top)}px`;
  popover.style.left = `${Math.round(left)}px`;
  popover.style.maxHeight = `${Math.round(Math.min(320, availableHeight))}px`;
}

/**
 * Shared in-tree `popover="manual"` controller.
 * Mounts inside the trigger's subtree (never portaled to `document.body`) so
 * popovers escape `overflow: hidden` ancestors AND remain interactive inside
 * native `<dialog>.showModal()` top layers.
 */
export function useAnchoredPopover({
  open,
  onClose,
  triggerRef,
  popoverRef,
  placement = "bottom-end",
  matchTriggerWidth = false,
  offset = 4,
  viewportPadding = 8,
  returnFocusOnEscape = true,
}: UseAnchoredPopoverOptions): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    const popover = popoverRef.current;
    if (!popover) {
      return;
    }

    if (!open) {
      try {
        if (popover.matches(":popover-open")) {
          popover.hidePopover?.();
        }
      } catch {
        popover.hidePopover?.();
      }
      return;
    }

    try {
      if (!popover.matches(":popover-open")) {
        popover.showPopover?.();
      }
    } catch {
      try {
        popover.showPopover?.();
      } catch {
        // Fallback for environments without native Popover API.
      }
    }

    const update = () => {
      const trigger = triggerRef.current;
      const currentPopover = popoverRef.current;
      if (!trigger || !currentPopover) return;
      positionPopover(trigger, currentPopover, placement, matchTriggerWidth, offset, viewportPadding);
    };

    update();
    const frameId = window.requestAnimationFrame(update);
    // Content can grow while open, which would push a top-placed popover over its trigger.
    const resizeObserver = new ResizeObserver(update);
    resizeObserver.observe(popover);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);

    return () => {
      window.cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      try {
        if (popover.matches(":popover-open")) {
          popover.hidePopover?.();
        }
      } catch {
        popover.hidePopover?.();
      }
    };
  }, [open, triggerRef, popoverRef, placement, matchTriggerWidth, offset, viewportPadding]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const handlePointerDown = (event: PointerEvent): void => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      onCloseRef.current();
    };

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
      if (returnFocusOnEscape) {
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [open, triggerRef, popoverRef, returnFocusOnEscape]);
}
