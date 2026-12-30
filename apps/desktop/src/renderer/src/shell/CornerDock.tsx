import type React from "react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { IconAlertCircle, IconCircleCheck, IconSparkles, IconX } from "@tabler/icons-react";
import { useI18n } from "../i18n.js";
import { dismissToast, getToasts, subscribeToToasts, type Toast, type ToastTone } from "./toasts.js";

const toastIcons: Readonly<Record<ToastTone, React.ReactNode>> = {
  success: <IconCircleCheck />,
  error: <IconAlertCircle />,
  news: <IconSparkles />,
};

/**
 * The bottom-right corner of the window: toasts on top, and below them the
 * update or announcement card passed as children. Sharing one column keeps
 * them from covering each other.
 */
export function CornerDock({ children }: { readonly children?: React.ReactNode }) {
  const toasts = useSyncExternalStore(subscribeToToasts, getToasts);
  return (
    <div className="cc-dock">
      <div className="cc-toasts" aria-live="polite">
        {toasts.map((toast) => <ToastCard key={toast.id} toast={toast} />)}
      </div>
      {children}
    </div>
  );
}

function ToastCard({ toast }: { readonly toast: Toast }) {
  const { t } = useI18n();
  const [held, setHeld] = useState(false);
  const { id, durationMs, action } = toast;

  // Pointing at a toast, or tabbing into it, stops the clock.
  useEffect(() => {
    if (durationMs === null || held) return;
    const timer = window.setTimeout(() => dismissToast(id), durationMs);
    return () => window.clearTimeout(timer);
  }, [id, durationMs, held]);

  function close() {
    dismissToast(id);
    toast.onDismiss?.();
  }

  return (
    <div
      className={`cc-toast is-${toast.tone}`}
      role={toast.tone === "error" ? "alert" : undefined}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      {toast.pictureUrl
        ? <img className="cc-toast-picture" src={toast.pictureUrl} alt="" />
        : <span className="cc-toast-icon" aria-hidden="true">{toastIcons[toast.tone]}</span>}
      <p>{toast.message}</p>
      {action && (
        <button
          type="button"
          className="cc-toast-action"
          onClick={() => {
            close();
            action.onClick();
          }}
        >
          {action.label}
        </button>
      )}
      <button type="button" className="cc-toast-close" aria-label={t("common.close")} onClick={close}>
        <IconX aria-hidden="true" />
      </button>
    </div>
  );
}
