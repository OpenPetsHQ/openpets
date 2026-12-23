import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  IconArrowLeft,
  IconCheck,
  IconDownload,
  IconExternalLink,
  IconLink,
  IconPaw,
  IconRefresh,
  IconSparkles,
  IconTrash,
  IconWorld,
} from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import { SpriteFrame } from "../components/PetSprite.js";
import { ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useEscapeBack } from "../hooks/useEscapeBack.js";
import { useI18n } from "../i18n.js";
import { PageNotice } from "../shell/page-kit.js";
import { studioArtUrl } from "./studio-art.js";
import { studioStatusLabelKeys } from "./studio-labels.js";
import { isStudioProjectActive } from "./use-studio-projects.js";

const detailPollIntervalMs = 3_000;
const maxConsecutivePollFailures = 2;

export function StudioProjectDetailView({
  api,
  project: initialProject,
  balance,
  installed = false,
  onBack,
  onProjectUpdated,
  onProjectRemoved,
  onInstalled,
  onOpenInstalledPet,
  onOpenBuyCredits,
}: {
  readonly api: ControlCenterApi;
  readonly project: StudioProjectSummary;
  readonly balance: number;
  readonly installed?: boolean;
  readonly onBack: () => void;
  readonly onProjectUpdated: (project: StudioProjectSummary) => void;
  readonly onProjectRemoved: (projectId: string) => void;
  readonly onInstalled: (petId: string) => void;
  readonly onOpenInstalledPet: () => void;
  readonly onOpenBuyCredits: (
    need: number,
    resumeLabel: string,
    onResume: (latestBalance: number) => void,
  ) => void;
}) {
  const { t } = useI18n();
  const [project, setProject] = useState<StudioProjectSummary>(initialProject);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(() => {
    const firstDone = initialProject.candidates.find((c) => c.status === "done");
    return firstDone ? firstDone.index : null;
  });
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const balanceRef = useRef(balance);
  balanceRef.current = balance;
  const projectRef = useRef(project);
  projectRef.current = project;
  const busyActionRef = useRef<string | null>(null);
  const onProjectUpdatedRef = useRef(onProjectUpdated);
  onProjectUpdatedRef.current = onProjectUpdated;

  useEscapeBack(onBack);

  const updateBusyAction = (next: string | null) => {
    busyActionRef.current = next;
    setBusyAction(next);
  };

  useEffect(() => {
    setProject(initialProject);
    setPollError(null);
    setError(null);
    setShareNotice(null);
  }, [initialProject.id]);

  useEffect(() => {
    if (selectedIndex === null) {
      const firstDone = project.candidates.find((c) => c.status === "done");
      if (firstDone) setSelectedIndex(firstDone.index);
    }
  }, [project.candidates, selectedIndex]);

  const refreshProject = useCallback(async () => {
    setRefreshing(true);
    setPollError(null);
    try {
      const result = await api.getStudioProject(projectRef.current.id);
      if (!result.ok) {
        setPollError(result.message);
        return;
      }
      setProject(result.data);
      onProjectUpdatedRef.current(result.data);
    } catch (err) {
      setPollError(String((err as Error)?.message ?? err));
    } finally {
      setRefreshing(false);
    }
  }, [api]);

  // Poll active jobs with visible error recovery if polling fails repeatedly.
  useEffect(() => {
    if (!isStudioProjectActive(project.status) || pollError !== null) {
      return;
    }
    let cancelled = false;
    let timer: number | undefined;
    let failures = 0;

    const scheduleNext = () => {
      if (cancelled) return;
      timer = window.setTimeout(() => {
        void api.getStudioProject(project.id)
          .then((result) => {
            if (cancelled) return;
            if (!result.ok) {
              failures += 1;
              if (failures >= maxConsecutivePollFailures) {
                setPollError(result.message);
                return;
              }
              scheduleNext();
              return;
            }
            failures = 0;
            setPollError(null);
            setProject(result.data);
            onProjectUpdatedRef.current(result.data);
            scheduleNext();
          })
          .catch((err: unknown) => {
            if (cancelled) return;
            failures += 1;
            if (failures >= maxConsecutivePollFailures) {
              setPollError(String((err as Error)?.message ?? err));
              return;
            }
            scheduleNext();
          });
      }, detailPollIntervalMs);
    };
    scheduleNext();
    return () => {
      cancelled = true;
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, [api, project.id, project.status, pollError]);

  // Re-check projects repaired in Web Studio whenever the user focuses back to Control Center.
  useEffect(() => {
    if (project.status !== "needs_attention") {
      return;
    }
    const handleFocus = () => {
      if (document.visibilityState === "visible") {
        void refreshProject();
      }
    };
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleFocus);
    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleFocus);
    };
  }, [project.status, refreshProject]);

  const applyUpdate = (next: StudioProjectSummary) => {
    setProject(next);
    setPollError(null);
    onProjectUpdated(next);
  };

  const handleRetryLook = async (index: number, latestBalance?: number) => {
    if (busyActionRef.current) return;
    const currentProject = projectRef.current;
    const currentBalance = latestBalance ?? balanceRef.current;
    if (currentBalance < currentProject.costs.retryLook) {
      onOpenBuyCredits(
        currentProject.costs.retryLook,
        t("cc.studio.detail.retryLook"),
        (nextBalance) => void handleRetryLook(index, nextBalance),
      );
      return;
    }
    updateBusyAction(`retry-${index}`);
    setError(null);
    try {
      const res = await api.retryStudioProjectLook(currentProject.id, index);
      if (!res.ok) {
        if (res.kind === "insufficient_credits") {
          onOpenBuyCredits(
            currentProject.costs.retryLook,
            t("cc.studio.detail.retryLook"),
            (nextBalance) => void handleRetryLook(index, nextBalance),
          );
          return;
        }
        setError(res.message);
        return;
      }
      applyUpdate(res.data);
    } finally {
      updateBusyAction(null);
    }
  };

  const handleMoreLooks = async (latestBalance?: number) => {
    if (busyActionRef.current) return;
    const currentProject = projectRef.current;
    const currentBalance = latestBalance ?? balanceRef.current;
    if (currentBalance < currentProject.costs.look) {
      onOpenBuyCredits(
        currentProject.costs.look,
        t("cc.studio.detail.moreLooks", { cost: currentProject.costs.look }),
        (nextBalance) => void handleMoreLooks(nextBalance),
      );
      return;
    }
    updateBusyAction("more-looks");
    setError(null);
    try {
      const res = await api.moreStudioProjectLooks(currentProject.id, { looks: 1 });
      if (!res.ok) {
        if (res.kind === "insufficient_credits") {
          onOpenBuyCredits(
            currentProject.costs.look,
            t("cc.studio.detail.moreLooks", { cost: currentProject.costs.look }),
            (nextBalance) => void handleMoreLooks(nextBalance),
          );
          return;
        }
        setError(res.message);
        return;
      }
      applyUpdate(res.data);
    } finally {
      updateBusyAction(null);
    }
  };

  const handleApprove = async (candidateIndex: number | null = selectedIndex, latestBalance?: number) => {
    if (busyActionRef.current || candidateIndex === null) return;
    const currentProject = projectRef.current;
    const currentBalance = latestBalance ?? balanceRef.current;
    if (currentBalance < currentProject.costs.animate) {
      onOpenBuyCredits(
        currentProject.costs.animate,
        t("cc.studio.detail.approve", { cost: currentProject.costs.animate }),
        (nextBalance) => void handleApprove(candidateIndex, nextBalance),
      );
      return;
    }
    updateBusyAction("approve");
    setError(null);
    try {
      const res = await api.approveStudioProjectLook(currentProject.id, candidateIndex);
      if (!res.ok) {
        if (res.kind === "insufficient_credits") {
          onOpenBuyCredits(
            currentProject.costs.animate,
            t("cc.studio.detail.approve", { cost: currentProject.costs.animate }),
            (nextBalance) => void handleApprove(candidateIndex, nextBalance),
          );
          return;
        }
        setError(res.message);
        return;
      }
      applyUpdate(res.data);
    } finally {
      updateBusyAction(null);
    }
  };

  const handleInstall = async () => {
    if (busyActionRef.current) return;
    updateBusyAction("install");
    setError(null);
    try {
      const res = await api.installStudioProject(project.id);
      if (!res.ok) {
        setError(res.message);
        return;
      }
      onInstalled(res.data.petId);
    } finally {
      updateBusyAction(null);
    }
  };

  const handleToggleSharing = async () => {
    if (busyActionRef.current) return;
    updateBusyAction("share");
    setError(null);
    setShareNotice(null);
    try {
      const nextPublic = !project.sharing.public;
      const res = await api.setStudioProjectSharing(project.id, nextPublic);
      if (!res.ok) {
        setError(res.message);
        return;
      }
      applyUpdate(res.data);
      setShareNotice(
        nextPublic
          ? t("cc.studio.detail.sharedNotice")
          : t("cc.studio.detail.unsharedNotice"),
      );
    } finally {
      updateBusyAction(null);
    }
  };

  const handleCopyShareLink = async () => {
    if (!api.copyFeedShareLink) return;
    const res = await api.copyFeedShareLink({ kind: "community-pet", id: project.id });
    setShareNotice(res.ok ? t("cc.feed.linkCopied") : res.message);
  };

  const handleConfirmDelete = async () => {
    if (busyActionRef.current) return;
    updateBusyAction("delete");
    setError(null);
    try {
      const res = await api.deleteStudioProject(project.id);
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setConfirmDeleteOpen(false);
      onProjectRemoved(project.id);
    } finally {
      updateBusyAction(null);
    }
  };

  const doneRows = project.rows.filter((row) => row.status === "done").length;
  const totalRows = project.rows.length;
  const statusLabel = installed && project.status === "ready"
    ? t("cc.feed.installed")
    : t(studioStatusLabelKeys[project.status]);

  return (
    <div className="cc-studio-detail">
      <div className="cc-studio-detail-head">
        <button type="button" className="cc-back" onClick={onBack}>
          <IconArrowLeft size={16} aria-hidden="true" />
          {t("cc.studio.detail.back")}
        </button>
        <span className="cc-spacer" />
        <button
          type="button"
          className="cc-icon-button"
          aria-label={t("cc.whatsNew.refresh")}
          title={t("cc.whatsNew.refresh")}
          disabled={refreshing}
          onClick={() => void refreshProject()}
        >
          <IconRefresh size={15} className={refreshing ? "wn-spin" : undefined} />
        </button>
        <Button
          variant="secondary"
          size="compact"
          icon={<IconExternalLink size={14} />}
          onClick={() => void api.openStudioProjectWeb(project.id)}
        >
          {t("cc.studio.openWebProject")}
        </Button>
        <button
          type="button"
          className="cc-icon-button"
          aria-label={t("cc.studio.delete")}
          title={t("cc.studio.delete")}
          disabled={busyAction !== null}
          onClick={() => setConfirmDeleteOpen(true)}
        >
          <IconTrash size={15} />
        </button>
      </div>

      <div className="cc-studio-detail-title">
        <h2>{project.name}</h2>
        <span className={`cc-studio-status-badge is-${installed && project.status === "ready" ? "ready" : project.status}`}>
          {statusLabel}
        </span>
      </div>
      {project.concept && <p className="cc-studio-muted">{project.concept}</p>}

      {error && (
        <PageNotice tone="error" onDismiss={() => setError(null)}>
          <span>{error}</span>
        </PageNotice>
      )}

      {pollError && (
        <PageNotice tone="warning">
          <span>{t("cc.studio.detail.pollFailed", { error: pollError })}</span>
          <span className="cc-spacer" />
          <Button
            variant="secondary"
            size="compact"
            icon={<IconRefresh size={14} />}
            disabled={refreshing}
            onClick={() => void refreshProject()}
          >
            {t("common.retry")}
          </Button>
        </PageNotice>
      )}

      {shareNotice && (
        <PageNotice tone="success" onDismiss={() => setShareNotice(null)}>
          <span>{shareNotice}</span>
          {project.sharing.public && (
            <>
              <span className="cc-spacer" />
              <Button
                variant="secondary"
                size="compact"
                icon={<IconLink size={14} />}
                onClick={() => void handleCopyShareLink()}
              >
                {t("cc.feed.copyShareLink")}
              </Button>
            </>
          )}
        </PageNotice>
      )}

      {(project.status === "creating" || project.status === "awaiting_approval" || project.status === "failed") && (
        <section className="cc-studio-section">
          <div className="cc-studio-section-head">
            <h3>{t("cc.studio.detail.looksTitle")}</h3>
            <Button
              variant="secondary"
              size="compact"
              icon={<IconSparkles size={14} />}
              disabled={busyAction !== null}
              onClick={() => void handleMoreLooks()}
            >
              {t("cc.studio.detail.moreLooks", { cost: project.costs.look })}
            </Button>
          </div>

          {project.status === "failed" && project.candidates.length === 0 ? (
            <PageNotice tone="error">
              <span>{t("cc.studio.detail.failedEmpty")}</span>
              <span className="cc-spacer" />
              <div className="cc-actions">
                <Button
                  variant="secondary"
                  size="compact"
                  icon={<IconRefresh size={14} />}
                  disabled={busyAction !== null}
                  onClick={() => void handleMoreLooks()}
                >
                  {t("cc.studio.detail.moreLooks", { cost: project.costs.look })}
                </Button>
                <Button
                  variant="danger"
                  size="compact"
                  icon={<IconTrash size={14} />}
                  disabled={busyAction !== null}
                  onClick={() => setConfirmDeleteOpen(true)}
                >
                  {t("cc.studio.delete")}
                </Button>
              </div>
            </PageNotice>
          ) : (
            <div className="cc-studio-candidates">
              {project.candidates.map((candidate) => {
                const isSelected = selectedIndex === candidate.index;
                return (
                  <div
                    key={candidate.id}
                    className={`cc-studio-candidate ${isSelected ? "is-selected" : ""}`}
                  >
                    {candidate.status === "done" && candidate.previewUrl ? (
                      <button
                        type="button"
                        className="cc-studio-candidate-btn"
                        aria-pressed={isSelected}
                        onClick={() => setSelectedIndex(candidate.index)}
                      >
                        <img
                          src={candidate.previewUrl}
                          alt={t("cc.studio.detail.candidateAlt", {
                            name: project.name,
                            index: candidate.index + 1,
                          })}
                        />
                        {isSelected && (
                          <span className="cc-studio-candidate-check" aria-hidden="true">
                            <IconCheck size={14} />
                          </span>
                        )}
                      </button>
                    ) : candidate.status === "failed" ? (
                      <div className="cc-studio-candidate-state is-failed">
                        <span>{candidate.error ?? t("cc.studio.status.failed")}</span>
                        <Button
                          variant="secondary"
                          size="compact"
                          icon={<IconRefresh size={14} />}
                          disabled={busyAction !== null}
                          onClick={() => void handleRetryLook(candidate.index)}
                        >
                          {t("cc.studio.detail.retryLook")}
                        </Button>
                      </div>
                    ) : (
                      <div className="cc-studio-candidate-state">
                        <img
                          src={studioArtUrl("egg-hatching.webp")}
                          alt=""
                          className={`cc-studio-egg-art is-sm ${pollError ? "" : "is-hatching"}`}
                          draggable={false}
                        />
                        <span>{t("cc.studio.status.creating")}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {project.candidates.some((candidate) => candidate.status === "done") && (
            <div className="cc-studio-approve-bar">
              <div className="cc-studio-approve-copy">
                <img
                  src={studioArtUrl("coin.webp")}
                  alt=""
                  width={16}
                  height={16}
                  className="cc-coin-icon"
                  draggable={false}
                />
                <span>
                  {t("cc.studio.detail.approveNote", {
                    cost: project.costs.animate,
                    balance,
                  })}
                </span>
              </div>
              <Button
                variant="primary"
                disabled={selectedIndex === null || busyAction !== null}
                icon={<IconSparkles size={15} />}
                onClick={() => void handleApprove(selectedIndex)}
              >
                {busyAction === "approve"
                  ? t("cc.studio.detail.approving")
                  : t("cc.studio.detail.approve", { cost: project.costs.animate })}
              </Button>
            </div>
          )}
        </section>
      )}

      {(project.status === "generating" || project.status === "finishing") && (
        <section className="cc-studio-section">
          <div className="cc-studio-progress-stage">
            <img
              src={studioArtUrl("egg-hatching.webp")}
              alt=""
              className={`cc-studio-egg-art ${pollError ? "" : "is-hatching"}`}
              draggable={false}
            />
            <h3>{t("cc.studio.detail.animatingTitle", { done: doneRows, total: Math.max(totalRows, 1) })}</h3>
            <progress
              className="cc-studio-progress"
              value={doneRows}
              max={Math.max(totalRows, 1)}
            />
            <div className="cc-studio-row-pills">
              {project.rows.map((row) => (
                <span key={row.id} className={`cc-studio-row-pill is-${row.status}`}>
                  {row.label}
                </span>
              ))}
            </div>
          </div>
        </section>
      )}

      {project.status === "needs_attention" && (
        <section className="cc-studio-section">
          <PageNotice tone="warning">
            <div className="cc-studio-notice-copy">
              <strong>{t("cc.studio.detail.needsAttentionTitle")}</strong>
              <span>{t("cc.studio.detail.needsAttentionBody")}</span>
            </div>
            <span className="cc-spacer" />
            <div className="cc-actions">
              <Button
                variant="secondary"
                size="compact"
                icon={<IconRefresh size={14} />}
                disabled={refreshing}
                onClick={() => void refreshProject()}
              >
                {t("cc.studio.detail.checkStatus")}
              </Button>
              <Button
                variant="primary"
                size="compact"
                icon={<IconExternalLink size={14} />}
                onClick={() => void api.openStudioProjectWeb(project.id)}
              >
                {t("cc.studio.detail.fixInWeb")}
              </Button>
            </div>
          </PageNotice>
        </section>
      )}

      {project.status === "ready" && (
        <section className="cc-studio-section cc-studio-ready">
          <div className="cc-studio-ready-stage">
            <div className="cc-studio-ready-preview">
              <div className="cc-studio-glow" aria-hidden="true" />
              {project.atlasUrl && (
                <SpriteFrame src={project.atlasUrl} label={project.name} size="detail" playing />
              )}
            </div>
            <img
              src={studioArtUrl("cat-wave.webp")}
              alt=""
              className="cc-studio-ready-mascot"
              draggable={false}
            />
          </div>
          <div className="cc-studio-ready-actions">
            {installed ? (
              <Button
                variant="primary"
                icon={<IconPaw size={16} />}
                onClick={onOpenInstalledPet}
              >
                {t("cc.getPets.motion.openMyPets")}
              </Button>
            ) : (
              <Button
                variant="primary"
                icon={<IconDownload size={16} />}
                disabled={busyAction !== null}
                onClick={() => void handleInstall()}
              >
                {busyAction === "install"
                  ? t("cc.studio.detail.installing")
                  : t("cc.studio.install")}
              </Button>
            )}
            <Button
              variant="secondary"
              icon={<IconWorld size={15} />}
              disabled={busyAction !== null}
              onClick={() => void handleToggleSharing()}
            >
              {project.sharing.public
                ? t("cc.studio.detail.unshare")
                : t("cc.studio.detail.share")}
            </Button>
            {project.sharing.public && (
              <Button
                variant="secondary"
                icon={<IconLink size={15} />}
                onClick={() => void handleCopyShareLink()}
              >
                {t("cc.feed.copyShareLink")}
              </Button>
            )}
            <Button
              variant="secondary"
              icon={<IconExternalLink size={15} />}
              onClick={() => void api.openStudioProjectWeb(project.id)}
            >
              {t("cc.studio.detail.editInWeb")}
            </Button>
          </div>
          <p className="cc-studio-muted">{t("cc.studio.detail.advancedHint")}</p>
        </section>
      )}

      <ConfirmDialog
        isOpen={confirmDeleteOpen}
        title={t("cc.studio.deleteConfirm.title")}
        message={t("cc.studio.deleteConfirm.body", { name: project.name })}
        confirmLabel={t("cc.studio.delete")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        busy={busyAction === "delete"}
        onClose={() => setConfirmDeleteOpen(false)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
