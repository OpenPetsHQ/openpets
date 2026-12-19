import React, { useEffect, useRef, useState } from "react";
import {
  IconArrowLeft,
  IconCheck,
  IconDownload,
  IconExternalLink,
  IconRefresh,
  IconSparkles,
  IconWorld,
} from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import { SpriteFrame } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { studioArtUrl } from "./studio-art.js";
import { studioStatusLabelKeys } from "./studio-labels.js";
import { isStudioProjectActive } from "./use-studio-projects.js";

const detailPollIntervalMs = 3_000;

export function StudioProjectDetailView({
  api,
  project: initialProject,
  balance,
  onBack,
  onProjectUpdated,
  onInstalled,
  onOpenBuyCredits,
}: {
  readonly api: ControlCenterApi;
  readonly project: StudioProjectSummary;
  readonly balance: number;
  readonly onBack: () => void;
  readonly onProjectUpdated: (project: StudioProjectSummary) => void;
  readonly onInstalled: (petId: string) => void;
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
  const [error, setError] = useState<string | null>(null);

  const balanceRef = useRef(balance);
  balanceRef.current = balance;
  const projectRef = useRef(project);
  projectRef.current = project;
  const busyActionRef = useRef<string | null>(null);
  const onProjectUpdatedRef = useRef(onProjectUpdated);
  onProjectUpdatedRef.current = onProjectUpdated;

  const updateBusyAction = (next: string | null) => {
    busyActionRef.current = next;
    setBusyAction(next);
  };

  useEffect(() => {
    setProject(initialProject);
  }, [initialProject.id]);

  useEffect(() => {
    if (selectedIndex === null) {
      const firstDone = project.candidates.find((c) => c.status === "done");
      if (firstDone) setSelectedIndex(firstDone.index);
    }
  }, [project.candidates, selectedIndex]);

  useEffect(() => {
    if (!isStudioProjectActive(project.status)) {
      return;
    }
    let cancelled = false;
    let timer: number | undefined;
    const scheduleNext = () => {
      if (cancelled) return;
      timer = window.setTimeout(() => {
        void api.getStudioProject(project.id)
          .then((result) => {
            if (cancelled || !result.ok) return;
            setProject(result.data);
            onProjectUpdatedRef.current(result.data);
          })
          .catch(() => undefined)
          .finally(scheduleNext);
      }, detailPollIntervalMs);
    };
    scheduleNext();
    return () => {
      cancelled = true;
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, [api, project.id, project.status]);

  const applyUpdate = (next: StudioProjectSummary) => {
    setProject(next);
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
    try {
      const res = await api.setStudioProjectSharing(project.id, !project.sharing.public);
      if (!res.ok) {
        setError(res.message);
        return;
      }
      applyUpdate(res.data);
    } finally {
      updateBusyAction(null);
    }
  };

  const doneRows = project.rows.filter((row) => row.status === "done").length;
  const totalRows = project.rows.length;
  const statusLabel = t(studioStatusLabelKeys[project.status]);

  return (
    <div className="cc-studio-detail">
      <div className="cc-studio-detail-head">
        <button type="button" className="cc-link-button" onClick={onBack}>
          <IconArrowLeft size={16} aria-hidden="true" />
          {t("cc.studio.detail.back")}
        </button>
        <span className="cc-spacer" />
        <Button
          variant="secondary"
          size="compact"
          icon={<IconExternalLink size={14} />}
          onClick={() => void api.openStudioProjectWeb(project.id)}
        >
          {t("cc.studio.openWebProject")}
        </Button>
      </div>

      <div className="cc-studio-detail-title">
        <h2>{project.name}</h2>
        <span className={`cc-studio-status-badge is-${project.status}`}>{statusLabel}</span>
      </div>
      {project.concept && <p className="cc-studio-muted">{project.concept}</p>}

      {error && (
        <div className="cc-studio-callout is-error" role="alert">
          <span>{error}</span>
        </div>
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
                      onClick={() => setSelectedIndex(candidate.index)}
                    >
                      <img src={candidate.previewUrl} alt={project.name} />
                      {isSelected && (
                        <span className="cc-studio-candidate-check">
                          <IconCheck size={14} aria-hidden="true" />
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
                        className="cc-studio-egg-art is-sm is-hatching"
                        draggable={false}
                      />
                      <span>{t("cc.studio.status.creating")}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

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
              className="cc-studio-egg-art is-hatching"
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
          <div className="cc-studio-callout is-error">
            <div>
              <strong>{t("cc.studio.detail.needsAttentionTitle")}</strong>
              <span>{t("cc.studio.detail.needsAttentionBody")}</span>
            </div>
            <Button
              variant="primary"
              size="compact"
              icon={<IconExternalLink size={14} />}
              onClick={() => void api.openStudioProjectWeb(project.id)}
            >
              {t("cc.studio.detail.fixInWeb")}
            </Button>
          </div>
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
    </div>
  );
}
