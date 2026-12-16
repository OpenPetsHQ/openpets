import React, { useEffect, useRef } from "react";

/**
 * Native `<dialog>` modal shell for Feed overlays (sign-in, Quick Post,
 * comments, image lightbox). Uses `showModal()` for top-layer focus containment,
 * `Esc` dismissal, and automatic focus return to the invoking control.
 */
export function FeedModalDialog({
  isOpen,
  onClose,
  titleId,
  descriptionId,
  ariaLabel,
  isBusy = false,
  preventEscapeClose = false,
  closeOnBackdropClick = true,
  className = "",
  children,
}: {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly titleId?: string;
  readonly descriptionId?: string;
  readonly ariaLabel?: string;
  readonly isBusy?: boolean;
  readonly preventEscapeClose?: boolean;
  readonly closeOnBackdropClick?: boolean;
  readonly className?: string;
  readonly children: React.ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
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
      }
    };
    const handleClose = () => {
      dialog.returnValue = "";
      if (isOpen) {
        onClose();
      }
    };
    dialog.addEventListener("cancel", handleCancel);
    dialog.addEventListener("close", handleClose);
    return () => {
      dialog.removeEventListener("cancel", handleCancel);
      dialog.removeEventListener("close", handleClose);
    };
  }, [isBusy, preventEscapeClose, isOpen, onClose]);

  const isPointerOutside = (event: React.PointerEvent<HTMLDialogElement>, dialog: HTMLDialogElement): boolean => {
    const rect = dialog.getBoundingClientRect();
    return (
      event.clientX < rect.left
      || event.clientX > rect.right
      || event.clientY < rect.top
      || event.clientY > rect.bottom
    );
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      aria-label={ariaLabel}
      className={`cc-feed-dialog ${className}`}
      onPointerDown={(event) => {
        if (!isOpen || !closeOnBackdropClick || isBusy || !dialogRef.current) {
          pressedOutsideRef.current = false;
          return;
        }
        pressedOutsideRef.current = isPointerOutside(event, dialogRef.current);
      }}
      onPointerUp={(event) => {
        if (
          isOpen
          && closeOnBackdropClick
          && !isBusy
          && pressedOutsideRef.current
          && dialogRef.current
          && isPointerOutside(event, dialogRef.current)
        ) {
          dialogRef.current.close();
        }
        pressedOutsideRef.current = false;
      }}
    >
      {isOpen ? children : null}
    </dialog>
  );
}
