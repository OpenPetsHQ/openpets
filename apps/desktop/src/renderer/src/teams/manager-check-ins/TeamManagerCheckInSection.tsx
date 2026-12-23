import { useCallback, useEffect, useRef, useState } from "react";
import { IconAlertCircle, IconInfoCircle, IconRefresh } from "@tabler/icons-react";

import { Button } from "../../components/ui/Button.js";
import { useTransientToast } from "../../hooks/useTransientToast.js";
import { useI18n } from "../../i18n.js";
import { PageNotice } from "../../shell/page-kit.js";
import type {
  ManagerCheckInHistoryPage,
  ManagerCheckInSnapshot,
  ManagerCheckInSubmission,
  TeamsApi,
} from "../teams-types.js";
import { ManagerCheckInHistoryList } from "./ManagerCheckInHistoryList.js";
import { ManagerCheckInPauseControls } from "./ManagerCheckInPauseControls.js";

export type TeamManagerCheckInSectionProps = {
  readonly api: TeamsApi;
  readonly syncSeq?: number;
};

function deduplicateSubmissions(
  submissions: readonly ManagerCheckInSubmission[],
): readonly ManagerCheckInSubmission[] {
  const seen = new Set<string>();
  const result: ManagerCheckInSubmission[] = [];

  for (const item of submissions) {
    const key = item.id || item.clientGeneratedId;
    if (key && !seen.has(key)) {
      seen.add(key);
      result.push(item);
    }
  }

  return result;
}

export function TeamManagerCheckInSection({ api, syncSeq = 0 }: TeamManagerCheckInSectionProps) {
  const { t } = useI18n();

  const [snapshot, setSnapshot] = useState<ManagerCheckInSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [historyError, setHistoryError] = useState("");
  const { toast: successMessage, showToast: showSuccessMessage, clearToast: clearSuccessMessage } = useTransientToast(4000);

  const [historicalSubmissions, setHistoricalSubmissions] = useState<readonly ManagerCheckInSubmission[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  const historyRequestIdRef = useRef(0);
  const hasLoadedInitialSnapshotRef = useRef(false);
  const prevSyncSeqRef = useRef(syncSeq);

  const fetchPageZero = useCallback(
    async (fallbackSubmissions: readonly ManagerCheckInSubmission[]) => {
      const reqId = ++historyRequestIdRef.current;
      setIsLoadingMore(false);
      setHistoryError("");

      if (api.getManagerCheckInsHistory) {
        try {
          const page: ManagerCheckInHistoryPage = await api.getManagerCheckInsHistory();
          const freshSnapshot = api.getManagerCheckInsSnapshot
            ? await api.getManagerCheckInsSnapshot()
            : null;

          if (reqId !== historyRequestIdRef.current) return;

          if (freshSnapshot) {
            setSnapshot(freshSnapshot);
          }

          const rows = deduplicateSubmissions(page.submissions || []);
          setHistoricalSubmissions(rows);
          setNextCursor(page.nextCursor || null);
          setHistoryError("");
          return;
        } catch (err) {
          if (reqId !== historyRequestIdRef.current) return;

          setHistoricalSubmissions(deduplicateSubmissions(fallbackSubmissions || []));
          setNextCursor(null);
          setHistoryError(
            err instanceof Error ? err.message : t("teams.checkIn.error.historyLoadFailed"),
          );
          return;
        }
      }

      setHistoricalSubmissions(deduplicateSubmissions(fallbackSubmissions || []));
      setNextCursor(null);
    },
    [api, t],
  );

  const loadSnapshot = useCallback(
    async (isManualSync = false) => {
      if (!api.getManagerCheckInsSnapshot) {
        setLoading(false);
        return;
      }

      if (!hasLoadedInitialSnapshotRef.current) {
        setLoading(true);
      }
      if (isManualSync) {
        setBusy(true);
      }
      setErrorMessage("");

      try {
        const next =
          isManualSync && api.syncManagerCheckIns
            ? await api.syncManagerCheckIns()
            : await api.getManagerCheckInsSnapshot();

        hasLoadedInitialSnapshotRef.current = true;
        setSnapshot(next);

        const isReady = Boolean(
          next.availability === "available"
          && Array.isArray(next.schedules)
          && typeof next.visibilityNotice?.text === "string"
          && next.visibilityNotice.text.trim().length > 0,
        );

        if (isReady) {
          await fetchPageZero(next.submissions || []);
        } else {
          setHistoricalSubmissions(deduplicateSubmissions(next.submissions || []));
          setNextCursor(null);
        }
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : t("teams.checkIn.error.failedToLoad"),
        );
      } finally {
        setLoading(false);
        if (isManualSync) {
          setBusy(false);
        }
      }
    },
    [api, fetchPageZero, t],
  );

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  // Reload freshly synced check-ins snapshot after parent PageHeader Sync completes.
  useEffect(() => {
    if (syncSeq !== prevSyncSeqRef.current) {
      prevSyncSeqRef.current = syncSeq;
      void loadSnapshot(false);
    }
  }, [syncSeq, loadSnapshot]);

  useEffect(() => api.onManagerCheckInsRefresh?.(() => {
    void loadSnapshot();
  }), [api, loadSnapshot]);

  const handleTogglePause = async (paused: boolean) => {
    if (!api.setManagerCheckInDevicePaused) {
      setErrorMessage(t("teams.checkIn.error.pauseNotAvailable"));
      return;
    }

    setBusy(true);
    setErrorMessage("");

    try {
      const next = await api.setManagerCheckInDevicePaused(paused);
      setSnapshot(next);
      showSuccessMessage(
        paused
          ? t("teams.checkIn.toast.paused")
          : t("teams.checkIn.toast.resumed"),
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : t("teams.checkIn.error.pauseFailed"),
      );
    } finally {
      setBusy(false);
    }
  };

  const handleLoadMoreHistory = async () => {
    if (!api.getManagerCheckInsHistory || !nextCursor || isLoadingMore) {
      return;
    }

    const reqId = ++historyRequestIdRef.current;
    setIsLoadingMore(true);
    setHistoryError("");

    try {
      const page: ManagerCheckInHistoryPage = await api.getManagerCheckInsHistory(nextCursor);
      if (reqId !== historyRequestIdRef.current) {
        return;
      }

      setHistoricalSubmissions((prev) =>
        deduplicateSubmissions([...prev, ...(page.submissions || [])]),
      );
      setNextCursor(page.nextCursor || null);
    } catch (err) {
      if (reqId === historyRequestIdRef.current) {
        setHistoryError(
          err instanceof Error
            ? err.message
            : t("teams.checkIn.error.historyLoadOlderFailed"),
        );
      }
    } finally {
      if (reqId === historyRequestIdRef.current) {
        setIsLoadingMore(false);
      }
    }
  };

  if (!api.getManagerCheckInsSnapshot) {
    return null;
  }

  if (loading && !snapshot) {
    return (
      <div className="cc-checkin-skeleton" aria-busy="true" aria-label={t("teams.checkIn.loading")}>
        <span className="cc-skeleton cc-team-skel-title" />
        <span className="cc-skeleton cc-team-skel-body" />
      </div>
    );
  }

  if (!snapshot) {
    return (
      <PageNotice tone="error">
        <span className="cc-banner-inline">
          <span>{errorMessage || t("teams.checkIn.error.failedToLoad")}</span>
          <Button variant="secondary" size="compact" icon={<IconRefresh size={14} />} disabled={busy} onClick={() => void loadSnapshot(true)}>
            {t("teams.checkIn.action.retry")}
          </Button>
        </span>
      </PageNotice>
    );
  }

  if (snapshot.availability === "unenrolled") {
    return null;
  }

  if (snapshot.availability === "unavailable") {
    let unavailableExplanation = t("teams.checkIn.unavailable.generic");
    if (snapshot.unavailableReason === "secure_storage_unavailable") {
      unavailableExplanation = t("teams.checkIn.unavailable.secureStorage");
    } else if (snapshot.unavailableReason === "employee_identity_required") {
      unavailableExplanation = t("teams.checkIn.unavailable.employeeIdentityRequired");
    }

    return (
      <div className="cc-team-callout warning" role="status">
        <IconAlertCircle aria-hidden="true" />
        <div>
          <strong>{t("teams.checkIn.unavailable.title")}</strong>
          <p>{unavailableExplanation}</p>
        </div>
      </div>
    );
  }

  const isServerConfigReady = Boolean(
    snapshot.availability === "available"
    && Array.isArray(snapshot.schedules)
    && typeof snapshot.visibilityNotice?.text === "string"
    && snapshot.visibilityNotice.text.trim().length > 0,
  );

  if (!isServerConfigReady) {
    return (
      <div className="cc-stack">
        <div className="cc-team-callout cc-checkin-info" role="status">
          <IconInfoCircle aria-hidden="true" />
          <div>
            <strong>{t("teams.checkIn.syncing.title")}</strong>
            <p>{t("teams.checkIn.syncing.body")}</p>
          </div>
          <Button variant="primary" size="compact" icon={<IconRefresh size={14} />} disabled={busy} onClick={() => void loadSnapshot(true)}>
            {t("teams.checkIn.action.retry")}
          </Button>
        </div>

        {historicalSubmissions.length > 0 && (
          <section className="cc-group">
            <div className="cc-group-head">
              <h2 className="cc-group-title">{t("teams.checkIn.timeline.title")}</h2>
              <span className="cc-spacer" />
              <span className="cc-muted">{t("teams.checkIn.timeline.subtitle")}</span>
            </div>
            <ManagerCheckInHistoryList
              submissions={historicalSubmissions}
              hasMore={Boolean(nextCursor)}
              isLoadingMore={isLoadingMore}
              onLoadMore={() => void handleLoadMoreHistory()}
            />
          </section>
        )}
      </div>
    );
  }

  const activeSyncError = errorMessage || snapshot.lastError;

  return (
    <div className="cc-stack">
      {successMessage && (
        <PageNotice tone="success" onDismiss={clearSuccessMessage}>
          {successMessage}
        </PageNotice>
      )}

      {activeSyncError && (
        <PageNotice tone="error" onDismiss={() => setErrorMessage("")}>
          <strong>{t("teams.checkIn.error.syncTitle")}:</strong> {activeSyncError}
        </PageNotice>
      )}

      <ManagerCheckInPauseControls
        isPaused={snapshot.devicePaused ?? false}
        isBusy={busy}
        onTogglePause={(paused) => void handleTogglePause(paused)}
      />

      <section className="cc-group">
        <div className="cc-group-head">
          <h2 className="cc-group-title">{t("teams.checkIn.timeline.title")}</h2>
          <span className="cc-spacer" />
          <span className="cc-muted">{t("teams.checkIn.timeline.subtitle")}</span>
        </div>

        {historyError && (
          <PageNotice tone="error">
            <span className="cc-banner-inline">
              <span><strong>{t("teams.checkIn.timeline.errorTitle")}:</strong> {historyError}</span>
              <Button variant="secondary" size="compact" icon={<IconRefresh size={14} />} onClick={() => void fetchPageZero(snapshot.submissions || [])}>
                {t("teams.checkIn.timeline.retryHistory")}
              </Button>
            </span>
          </PageNotice>
        )}

        <ManagerCheckInHistoryList
          submissions={historicalSubmissions}
          hasMore={Boolean(nextCursor)}
          isLoadingMore={isLoadingMore}
          onLoadMore={() => void handleLoadMoreHistory()}
        />
      </section>
    </div>
  );
}
