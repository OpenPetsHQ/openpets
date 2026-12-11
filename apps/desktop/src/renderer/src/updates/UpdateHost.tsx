import React, { useEffect, useRef, useState } from "react";
import type { UpdateStatus } from "../../../update-contract.js";
import { useI18n } from "../i18n.js";
import { UpdateModal } from "./UpdateModal.js";

export type UpdateNotificationsApi = {
  getUpdateStatus(): Promise<UpdateStatus>;
  openUpdateReleasePage(version?: string): Promise<void>;
  openUpdateReleaseNotes(version: string): Promise<void>;
  snoozeUpdate(version: string): Promise<UpdateStatus>;
  skipUpdateVersion(version: string): Promise<UpdateStatus>;
  onUpdateStatusChanged(callback: (status: UpdateStatus) => void): () => void;
};

const showDelayMs = 450;

export function UpdateHost({
  api,
  whatsNewSettled,
  openRequestCount,
  claimAutoModal,
  onStatusChange,
  onSettled,
}: {
  readonly api: UpdateNotificationsApi;
  readonly whatsNewSettled: boolean;
  readonly openRequestCount: number;
  readonly claimAutoModal: () => boolean;
  readonly onStatusChange: (status: UpdateStatus | null) => void;
  readonly onSettled: () => void;
}) {
  const { t } = useI18n();
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [actionFailed, setActionFailed] = useState(false);
  const busy = useRef(false);
  const settledRef = useRef(false);
  const lastOpenRequest = useRef(openRequestCount);
  const mounted = useRef(false);

  const markSettled = () => {
    if (!settledRef.current) {
      settledRef.current = true;
      onSettled();
    }
  };

  useEffect(() => {
    let cancelled = false;
    let receivedPush = false;
    mounted.current = true;

    function showStatus(next: UpdateStatus): void {
      setStatus(next);
      onStatusChange(next);
      setLoaded(true);
    }

    const unsubscribe = api.onUpdateStatusChanged((next) => {
      if (!cancelled) {
        receivedPush = true;
        showStatus(next);
      }
    });

    void api.getUpdateStatus().then((next) => {
      if (!cancelled && !receivedPush) {
        showStatus(next);
      }
    }).catch((error: unknown) => {
      if (!cancelled) {
        console.error(`[ControlCenterUpdates] status load failed: ${String(error)}`);
        setLoaded(true);
      }
    });

    return () => {
      cancelled = true;
      mounted.current = false;
      unsubscribe();
    };
  }, [api, onStatusChange]);

  useEffect(() => {
    if (openRequestCount !== lastOpenRequest.current) {
      lastOpenRequest.current = openRequestCount;
      if (status?.state === "available") {
        claimAutoModal();
        setIsOpen(true);
      }
    }
  }, [openRequestCount, status?.state, claimAutoModal]);

  useEffect(() => {
    if (!whatsNewSettled || !loaded || settledRef.current || isOpen) {
      return;
    }
    if (status?.refreshing || status?.state === "idle" || status?.state === "checking") {
      return;
    }
    if (status?.state === "available" && status.shouldAutoPrompt && status.latestVersion) {
      const timer = setTimeout(() => {
        if (claimAutoModal()) {
          setIsOpen(true);
        } else {
          markSettled();
        }
      }, showDelayMs);
      return () => clearTimeout(timer);
    }
    markSettled();
  }, [whatsNewSettled, loaded, status, isOpen, claimAutoModal]);

  useEffect(() => {
    if (isOpen && status?.state !== "available") {
      setIsOpen(false);
    }
  }, [isOpen, status?.state]);

  const handleClose = () => {
    setIsOpen(false);
    setActionFailed(false);
    markSettled();
  };

  async function runAction(action: () => Promise<void>): Promise<void> {
    if (busy.current) {
      return;
    }
    busy.current = true;
    setIsBusy(true);
    setActionFailed(false);
    try {
      await action();
    } catch (error) {
      console.error(`[ControlCenterUpdates] action failed: ${String(error)}`);
      if (mounted.current) {
        setActionFailed(true);
      }
    } finally {
      busy.current = false;
      if (mounted.current) {
        setIsBusy(false);
      }
    }
  }

  async function handleActionAndClose(action: () => Promise<unknown>): Promise<void> {
    await action();
    if (mounted.current) {
      handleClose();
    }
  }

  if (!status || status.state !== "available" || !status.latestVersion) {
    return null;
  }
  const version = status.latestVersion;
  const actionError = actionFailed ? t("cc.updates.actionFailed") : undefined;

  return (
    <>
      <UpdateModal
        isOpen={isOpen && whatsNewSettled}
        status={status}
        isBusy={isBusy}
        actionError={actionError}
        onClose={handleClose}
        onDownload={() => void runAction(() => handleActionAndClose(() => api.openUpdateReleasePage(version)))}
        onReleaseNotes={() => void runAction(() => api.openUpdateReleaseNotes(version))}
        onSnooze={() => void runAction(() => handleActionAndClose(() => api.snoozeUpdate(version)))}
        onSkip={() => void runAction(() => handleActionAndClose(() => api.skipUpdateVersion(version)))}
      />

      {whatsNewSettled && !isOpen && status.shouldShowBanner && (
        <aside aria-label={t("cc.updates.eyebrow")} className="cc-promo-banner-wrap">
          <div className="cc-promo-banner cc-promo-theme-update">
            <div className="cc-promo-banner-content">
              <span className="cc-promo-banner-badge">v{version}</span>
              <span className="cc-promo-banner-title">
                {status.title || t("cc.updates.defaultTitle", { version })}
              </span>
              {actionError && <span role="alert">{actionError}</span>}
            </div>
            <div className="cc-promo-banner-actions">
              <button
                type="button"
                className="cc-promo-banner-btn"
                onClick={() => {
                  claimAutoModal();
                  setIsOpen(true);
                }}
                disabled={isBusy}
              >
                {t("cc.updates.viewUpdate")}
              </button>
              <button
                type="button"
                className="cc-promo-banner-dismiss"
                aria-label={t("cc.updates.remindLater")}
                onClick={() => void runAction(() => handleActionAndClose(() => api.snoozeUpdate(version)))}
                disabled={isBusy}
              >
                ×
              </button>
            </div>
          </div>
        </aside>
      )}
    </>
  );
}
