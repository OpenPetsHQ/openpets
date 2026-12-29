import React, { useEffect, useId, useLayoutEffect, useRef } from "react";
import { IconX } from "@tabler/icons-react";
import { Button } from "./Button.js";

function isPointerOutsideDialog(event: React.PointerEvent<HTMLDialogElement>, dialog: HTMLDialogElement): boolean {
  const rect = dialog.getBoundingClientRect();
  return (
    event.clientX < rect.left
    || event.clientX > rect.right
    || event.clientY < rect.top
    || event.clientY > rect.bottom
  );
}

/**
 * Unified native `<dialog>` modal shell for Control Center.
 * Uses `showModal()` for top-layer rendering, inert page background, Escape
 * handling, and automatic focus return to the invoking control. Put
 * `data-initial-focus` on the control that should be focused when it opens.
 */
export function AccessibleDialog({
  isOpen,
  onClose,
  onRequestClose,
  titleId,
  descriptionId,
  ariaLabel,
  closeOnBackdropClick = true,
  preventEscapeClose = false,
  isBusy = false,
  children,
  className = "",
  role = "dialog",
}: {
  readonly isOpen: boolean;
  readonly onClose?: () => void;
  /** Optional guard invoked before Escape or backdrop dismissal; return false to keep open. */
  readonly onRequestClose?: () => boolean;
  readonly titleId?: string;
  readonly descriptionId?: string;
  readonly ariaLabel?: string;
  readonly closeOnBackdropClick?: boolean;
  readonly preventEscapeClose?: boolean;
  readonly isBusy?: boolean;
  readonly children: React.ReactNode;
  readonly className?: string;
  readonly role?: "dialog" | "alertdialog";
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedBackdropRef = useRef(false);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onRequestCloseRef = useRef(onRequestClose);
  onRequestCloseRef.current = onRequestClose;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (isOpen && !dialog.open) {
      previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
      // The browser would focus the first button, which is usually Close. Start on
      // the field or button the dialog marks, or on the dialog itself.
      const initialFocus = dialog.querySelector<HTMLElement>("[data-initial-focus]") ?? dialog;
      initialFocus.focus();
    } else if (!isOpen && dialog.open) {
      dialog.close();
      previousFocusRef.current = null;
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    const handleCancel = (event: Event) => {
      if (isBusy || preventEscapeClose) {
        event.preventDefault();
        return;
      }
      if (onRequestCloseRef.current && !onRequestCloseRef.current()) {
        event.preventDefault();
      }
    };

    const handleClose = () => {
      dialog.returnValue = "";
      if (isOpen) {
        onCloseRef.current?.();
      }
    };

    dialog.addEventListener("cancel", handleCancel);
    dialog.addEventListener("close", handleClose);
    return () => {
      dialog.removeEventListener("cancel", handleCancel);
      dialog.removeEventListener("close", handleClose);
    };
  }, [isBusy, preventEscapeClose, isOpen]);

  // Close synchronously before React detaches the <dialog> so the browser
  // restores focus to the invoking control when a parent unmounts directly.
  useLayoutEffect(() => () => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    }
    const previousFocus = previousFocusRef.current;
    previousFocusRef.current = null;
    if (
      previousFocus
      && previousFocus.isConnected
      && (document.activeElement === null || document.activeElement === document.body)
    ) {
      previousFocus.focus();
    }
  }, []);

  return (
    <dialog
      ref={dialogRef}
      tabIndex={-1}
      role={role === "alertdialog" ? "alertdialog" : undefined}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      aria-label={ariaLabel}
      className={`cc-modal ${className}`.trim()}
      onPointerDown={(event) => {
        const dialog = dialogRef.current;
        if (!isOpen || !closeOnBackdropClick || isBusy || !dialog) {
          pressedBackdropRef.current = false;
          return;
        }
        // Require BOTH direct target match AND outside coordinates so clicks on
        // overflowing in-tree `[popover]` options never dismiss the parent dialog.
        pressedBackdropRef.current = event.target === dialog && isPointerOutsideDialog(event, dialog);
      }}
      onPointerUp={(event) => {
        const dialog = dialogRef.current;
        const shouldDismiss =
          isOpen
          && closeOnBackdropClick
          && !isBusy
          && pressedBackdropRef.current
          && dialog !== null
          && event.target === dialog
          && isPointerOutsideDialog(event, dialog);
        pressedBackdropRef.current = false;
        if (!shouldDismiss || !dialog) {
          return;
        }
        if (onRequestCloseRef.current && !onRequestCloseRef.current()) {
          return;
        }
        dialog.close();
      }}
    >
      {isOpen ? children : null}
    </dialog>
  );
}

/**
 * Standardized confirmation dialog for irreversible or high-impact actions.
 * Focuses the safe Cancel action when it opens.
 */
export function ConfirmDialog({
  isOpen,
  title,
  message,
  confirmLabel,
  cancelLabel,
  closeLabel,
  danger = true,
  busy = false,
  onConfirm,
  onClose,
}: {
  readonly isOpen: boolean;
  readonly title: React.ReactNode;
  readonly message: React.ReactNode;
  readonly confirmLabel: string;
  readonly cancelLabel: string;
  readonly closeLabel?: string;
  readonly danger?: boolean;
  readonly busy?: boolean;
  readonly onConfirm: () => void;
  readonly onClose: () => void;
}) {
  const titleId = useId();
  const descriptionId = useId();

  return (
    <AccessibleDialog
      isOpen={isOpen}
      onClose={onClose}
      titleId={titleId}
      descriptionId={descriptionId}
      isBusy={busy}
      role="alertdialog"
      className="cc-dialog cc-confirm-dialog"
    >
      <div className="cc-dialog-head">
        <h2 id={titleId}>{title}</h2>
        <span className="cc-spacer" />
        <button
          type="button"
          className="cc-icon-button"
          aria-label={closeLabel ?? cancelLabel}
          disabled={busy}
          onClick={onClose}
        >
          <IconX size={16} />
        </button>
      </div>
      <p id={descriptionId} className="cc-confirm-message">{message}</p>
      <div className="cc-dialog-footer">
        <button
          type="button"
          className="btn btn-secondary btn-compact"
          data-initial-focus
          disabled={busy}
          onClick={onClose}
        >
          {cancelLabel}
        </button>
        <Button
          variant={danger ? "danger" : "primary"}
          size="compact"
          disabled={busy}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
      </div>
    </AccessibleDialog>
  );
}
