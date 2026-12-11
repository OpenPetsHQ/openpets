import React, { useEffect, useRef, useState } from "react";
import type { UpdateStatus } from "../../../update-contract.js";
import { useI18n } from "../i18n.js";
import { UpdateModal } from "./UpdateModal.js";

export type UpdateNotificationsApi = {
  getUpdateStatus(): Promise<UpdateStatus>;
  openUpdateReleasePage(): Promise<void>;
  openUpdateReleaseNotes(): Promise<void>;
  snoozeUpdate(): Promise<UpdateStatus>;
  skipUpdateVersion(): Promise<UpdateStatus>;
  onUpdateStatusChanged?: (callback: (status: UpdateStatus) => void) => () => void;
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
  const handledVersions = useRef(new Set<string>());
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
    mounted.current = true;

    void api
      .getUpdateStatus()
      .then((next) => {
        if (!cancelled) {
          setStatus(next);
          onStatusChange(next);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoaded(true);
        }
      });

    const unsubscribe = api.onUpdateStatusChanged?.((next) => {
      if (!cancelled) {
        setStatus(next);
        onStatusChange(next);
      }
    });

    return () => {
      cancelled = true;
      mounted.current = false;
      unsubscribe?.();
    };
  }, [api, onStatusChange]);

  useEffect(() => {
    if (openRequestCount !== lastOpenRequest.current) {
      lastOpenRequest.current = openRequestCount;
      if (status?.state === "available") {
        setIsOpen(true);
      }
    }
  }, [openRequestCount, status?.state]);

  useEffect(() => {
    if (!whatsNewSettled || !loaded) {
      return;
    }
    const version = status?.latestVersion;
    if (
      status?.state === "available" &&
      status.shouldAutoPrompt &&
      version &&
      !handledVersions.current.has(version)
    ) {
      const timer = setTimeout(() => {
        handledVersions.current.add(version);
        if (claimAutoModal()) {
          setIsOpen(true);
        } else {
          markSettled();
        }
      }, showDelayMs);
      return () => clearTimeout(timer);
    }
    if (!isOpen) {
      markSettled();
    }
  }, [whatsNewSettled, loaded, status?.state, status?.shouldAutoPrompt, status?.latestVersion, isOpen, claimAutoModal]);

  const handleClose = () => {
    setIsOpen(false);
    markSettled();
  };

  const handleDownload = async () => {
    if (isBusy) return;
    setIsBusy(true);
    try {
      await api.openUpdateReleasePage();
      if (mounted.current) {
        setIsOpen(false);
        markSettled();
      }
    } finally {
      if (mounted.current) setIsBusy(false);
    }
  };

  const handleReleaseNotes = async () => {
    if (isBusy) return;
    setIsBusy(true);
    try {
      await api.openUpdateReleaseNotes();
    } finally {
      if (mounted.current) setIsBusy(false);
    }
  };

  const handleSnooze = async () => {
    if (isBusy) return;
    setIsBusy(true);
    try {
      const updated = await api.snoozeUpdate();
      if (mounted.current) {
        setStatus(updated);
        onStatusChange(updated);
        setIsOpen(false);
        markSettled();
      }
    } finally {
      if (mounted.current) setIsBusy(false);
    }
  };

  const handleSkip = async () => {
    if (isBusy) return;
    setIsBusy(true);
    try {
      const updated = await api.skipUpdateVersion();
      if (mounted.current) {
        setStatus(updated);
        onStatusChange(updated);
        setIsOpen(false);
        markSettled();
      }
    } finally {
      if (mounted.current) setIsBusy(false);
    }
  };

  if (!status || status.state !== "available" || !status.latestVersion) {
    return null;
  }

  return (
    <>
      <UpdateModal
        isOpen={isOpen && whatsNewSettled}
        status={status}
        isBusy={isBusy}
        onClose={handleClose}
        onDownload={() => void handleDownload()}
        onReleaseNotes={() => void handleReleaseNotes()}
        onSnooze={() => void handleSnooze()}
        onSkip={() => void handleSkip()}
      />

      {whatsNewSettled && !isOpen && status.shouldShowBanner && (
        <aside aria-label={t("cc.updates.eyebrow")} className="cc-promo-banner-wrap">
          <div className="cc-promo-banner cc-promo-theme-update">
            <div className="cc-promo-banner-content">
              <span className="cc-promo-banner-badge">v{status.latestVersion}</span>
              <span className="cc-promo-banner-title">
                {status.title || t("cc.updates.defaultTitle", { version: status.latestVersion })}
              </span>
            </div>
            <div className="cc-promo-banner-actions">
              <button
                type="button"
                className="cc-promo-banner-btn"
                onClick={() => setIsOpen(true)}
                disabled={isBusy}
              >
                {t("cc.updates.viewUpdate")}
              </button>
              <button
                type="button"
                className="cc-promo-banner-dismiss"
                aria-label={t("cc.updates.remindLater")}
                onClick={() => void handleSnooze()}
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
