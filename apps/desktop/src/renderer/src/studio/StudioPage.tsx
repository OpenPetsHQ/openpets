import React, { useCallback, useEffect, useState } from "react";
import {
  IconCheck,
  IconCoins,
  IconDownload,
  IconExternalLink,
  IconLogin,
  IconPlus,
  IconRefresh,
  IconSparkles,
  IconTrash,
  IconX,
} from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type {
  StudioActionCosts,
  StudioBillingLinkEvent,
  StudioProjectSummary,
} from "../../../studio/studio-billing-contract.js";
import type { StudioSessionSnapshot } from "../../../studio/studio-contract.js";
import { SpriteFrame } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { StudioSignInDialog } from "../feed/StudioSignInDialog.js";
import { useI18n } from "../i18n.js";
import { PageHeader } from "../shell/page-kit.js";
import { QuickCreatePetDialog } from "./QuickCreatePetDialog.js";
import { StudioProjectDetailView } from "./StudioProjectDetailView.js";
import { studioStatusLabelKeys } from "./studio-labels.js";
import type { OpenBuyCreditsOptions } from "./use-studio-credits.js";

export interface StudioDeepLink {
  readonly projectId?: string;
  readonly create?: boolean;
  readonly seq: number;
}

export function StudioPage({
  api,
  signedIn,
  balance,
  costs,
  creditsError,
  lastBillingEvent,
  projects,
  loadingProjects,
  projectsError,
  deepLink,
  onClearDeepLink,
  onRetryCredits,
  onDismissBillingEvent,
  onProjectUpdated,
  onProjectRemoved,
  onOpenBuyCredits,
  onOpenGetPets,
  onPetInstalled,
}: {
  readonly api: ControlCenterApi;
  readonly signedIn: boolean;
  readonly balance: number;
  readonly costs: StudioActionCosts;
  readonly creditsError?: string | null;
  readonly lastBillingEvent?: StudioBillingLinkEvent | null;
  readonly projects: readonly StudioProjectSummary[];
  readonly loadingProjects: boolean;
  readonly projectsError: string | null;
  readonly deepLink: StudioDeepLink | null;
  readonly onClearDeepLink: () => void;
  readonly onRetryCredits?: () => void;
  readonly onDismissBillingEvent?: () => void;
  readonly onProjectUpdated: (project: StudioProjectSummary) => void;
  readonly onProjectRemoved: (projectId: string) => void;
  readonly onOpenBuyCredits: (options?: OpenBuyCreditsOptions) => void;
  readonly onOpenGetPets: () => void;
  readonly onPetInstalled: (petId: string) => void;
}) {
  const { t } = useI18n();
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [session, setSession] = useState<StudioSessionSnapshot | null>(null);
  const [signInOpen, setSignInOpen] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);

  const loadSession = useCallback(async () => {
    const snap = await api.getStudioSession(false).catch(() => null);
    if (snap) setSession(snap);
  }, [api]);

  useEffect(() => {
    void loadSession();
    const unsubSession = api.onStudioSessionChanged(() => {
      void loadSession();
      setSignInOpen(false);
    });
    const unsubError = api.onStudioAuthError((msg) => setSignInError(msg));
    return () => {
      unsubSession();
      unsubError();
    };
  }, [api, loadSession]);

  useEffect(() => {
    if (!deepLink) return;
    if (deepLink.projectId) {
      setSelectedProjectId(deepLink.projectId);
    } else if (deepLink.create) {
      if (signedIn) {
        setCreateOpen(true);
      } else {
        setSignInOpen(true);
      }
    }
    onClearDeepLink();
  }, [deepLink, signedIn, onClearDeepLink]);

  const selectedProject = selectedProjectId
    ? projects.find((project) => project.id === selectedProjectId) ?? null
    : null;

  const fullPetCost = costs.look + costs.animate;

  const handleInstallCard = async (project: StudioProjectSummary) => {
    if (busyId) return;
    setBusyId(project.id);
    setActionError(null);
    try {
      const res = await api.installStudioProject(project.id);
      if (!res.ok) {
        setActionError(res.message);
        return;
      }
      onPetInstalled(res.data.petId);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteCard = async (projectId: string) => {
    if (busyId) return;
    setBusyId(projectId);
    setActionError(null);
    try {
      const res = await api.deleteStudioProject(projectId);
      if (!res.ok) {
        setActionError(res.message);
        return;
      }
      setConfirmDeleteId(null);
      if (selectedProjectId === projectId) {
        setSelectedProjectId(null);
      }
      onProjectRemoved(projectId);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="cc-page">
      <PageHeader
        title={t("cc.studio.title")}
        description={t("cc.studio.subtitle")}
        art="getpets"
        actions={
          signedIn ? (
            <>
              <button
                type="button"
                className="cc-credits-pill"
                onClick={() => onOpenBuyCredits()}
              >
                <IconCoins size={15} aria-hidden="true" />
                <span>{t("cc.credits.pill", { count: balance })}</span>
                <IconPlus size={13} aria-hidden="true" />
              </button>
              <Button
                variant="primary"
                size="compact"
                icon={<IconSparkles size={15} />}
                onClick={() => setCreateOpen(true)}
              >
                {t("cc.studio.createCta")}
              </Button>
            </>
          ) : (
            <Button
              variant="primary"
              size="compact"
              icon={<IconLogin size={15} />}
              onClick={() => setSignInOpen(true)}
            >
              {t("cc.unlock.signIn")}
            </Button>
          )
        }
      />

      {lastBillingEvent && (
        <div
          className={`cc-studio-callout ${
            lastBillingEvent.status === "paid"
              ? "is-success"
              : lastBillingEvent.status === "error"
                ? "is-error"
                : ""
          }`}
          role={lastBillingEvent.status === "error" ? "alert" : "status"}
        >
          {lastBillingEvent.status === "paid" && <IconCheck size={16} aria-hidden="true" />}
          {lastBillingEvent.status === "pending" && <IconRefresh size={16} aria-hidden="true" />}
          <div>
            {lastBillingEvent.status === "paid" && (
              <>
                <strong>
                  {t("cc.credits.buy.added", { count: lastBillingEvent.purchased ?? 0 })}
                </strong>
                <span>{t("cc.credits.buy.newBalance", { balance })}</span>
              </>
            )}
            {lastBillingEvent.status === "pending" && (
              <span>{t("cc.credits.buy.pending")}</span>
            )}
            {lastBillingEvent.status === "cancelled" && (
              <span>{t("cc.credits.buy.cancelled")}</span>
            )}
            {lastBillingEvent.status === "error" && (
              <span>{lastBillingEvent.message ?? t("cc.credits.buy.unavailable")}</span>
            )}
          </div>
          {onDismissBillingEvent && (
            <button
              type="button"
              className="cc-icon-button"
              aria-label={t("cc.credits.buy.close")}
              onClick={onDismissBillingEvent}
            >
              <IconX size={14} />
            </button>
          )}
        </div>
      )}

      {signedIn && creditsError && (
        <div className="cc-studio-callout is-error" role="alert">
          <div>
            <span>{creditsError}</span>
          </div>
          {onRetryCredits && (
            <Button
              variant="secondary"
              size="compact"
              icon={<IconRefresh size={14} />}
              onClick={onRetryCredits}
            >
              {t("cc.credits.buy.refresh")}
            </Button>
          )}
        </div>
      )}

      {(actionError || projectsError) && (
        <div className="error cc-banner">{actionError ?? projectsError}</div>
      )}

      {!signedIn ? (
        <section className="cc-studio-empty">
          <IconSparkles size={28} aria-hidden="true" />
          <h3>{t("cc.studio.signedOut.title")}</h3>
          <p>{t("cc.studio.signedOut.body", { look: costs.look, animate: costs.animate, total: fullPetCost })}</p>
          <div className="cc-studio-empty-actions">
            <Button variant="primary" icon={<IconLogin size={15} />} onClick={() => setSignInOpen(true)}>
              {t("cc.unlock.signIn")}
            </Button>
            <Button variant="secondary" onClick={onOpenGetPets}>
              {t("cc.studio.empty.browseFree")}
            </Button>
          </div>
        </section>
      ) : selectedProject ? (
        <StudioProjectDetailView
          api={api}
          project={selectedProject}
          balance={balance}
          onBack={() => setSelectedProjectId(null)}
          onProjectUpdated={onProjectUpdated}
          onInstalled={onPetInstalled}
          onOpenBuyCredits={(need, resumeLabel, onResume) =>
            onOpenBuyCredits({ need, resumeLabel, onResume })}
        />
      ) : loadingProjects && projects.length === 0 ? (
        <div className="cc-studio-loading">{t("cc.credits.buy.loading")}</div>
      ) : projects.length === 0 ? (
        <section className="cc-studio-empty">
          <IconSparkles size={28} aria-hidden="true" />
          <h3>{t("cc.studio.empty.title")}</h3>
          <p>
            {t("cc.studio.empty.body", {
              look: costs.look,
              animate: costs.animate,
              total: fullPetCost,
            })}
          </p>
          <div className="cc-studio-empty-actions">
            {balance === 0 ? (
              <Button
                variant="primary"
                icon={<IconCoins size={15} />}
                onClick={() => onOpenBuyCredits({ need: fullPetCost })}
              >
                {t("cc.studio.empty.getCredits")}
              </Button>
            ) : (
              <Button
                variant="primary"
                icon={<IconSparkles size={15} />}
                onClick={() => setCreateOpen(true)}
              >
                {t("cc.studio.createCta")}
              </Button>
            )}
            <Button variant="secondary" onClick={onOpenGetPets}>
              {t("cc.studio.empty.browseFree")}
            </Button>
          </div>
          <button
            type="button"
            className="cc-link-button"
            onClick={() => void api.openStudioProjectWeb("earn")}
          >
            {t("cc.credits.buy.earnFree")}
            <IconExternalLink size={14} aria-hidden="true" />
          </button>
        </section>
      ) : (
        <>
          <div className="cc-studio-toolbar">
            <h3>{t("cc.studio.myCreations")}</h3>
            <span className="cc-spacer" />
            <button
              type="button"
              className="cc-link-button"
              onClick={() => void api.openStudioProjectWeb()}
            >
              {t("cc.studio.openWeb")}
              <IconExternalLink size={14} aria-hidden="true" />
            </button>
          </div>
          <div className="cc-studio-grid">
            {projects.map((project) => {
              const firstDonePreview = project.candidates.find((c) => c.status === "done" && c.previewUrl)?.previewUrl;
              const isConfirmingDelete = confirmDeleteId === project.id;
              return (
                <article key={project.id} className="cc-studio-card">
                  <button
                    type="button"
                    className="cc-studio-card-preview"
                    onClick={() => setSelectedProjectId(project.id)}
                  >
                    {project.status === "ready" && project.atlasUrl ? (
                      <SpriteFrame src={project.atlasUrl} label={project.name} size="thumb" playing={false} />
                    ) : firstDonePreview ? (
                      <img src={firstDonePreview} alt={project.name} />
                    ) : (
                      <IconSparkles size={24} aria-hidden="true" />
                    )}
                  </button>
                  <div className="cc-studio-card-body">
                    <div className="cc-studio-card-title">
                      <strong>{project.name}</strong>
                      <span className={`cc-studio-status-badge is-${project.status}`}>
                        {t(studioStatusLabelKeys[project.status])}
                      </span>
                    </div>
                    <div className="cc-studio-card-actions">
                      {project.status === "ready" ? (
                        <Button
                          variant="primary"
                          size="compact"
                          icon={<IconDownload size={14} />}
                          disabled={busyId === project.id}
                          onClick={() => void handleInstallCard(project)}
                        >
                          {t("cc.studio.install")}
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          size="compact"
                          onClick={() => setSelectedProjectId(project.id)}
                        >
                          {t("cc.studio.continue")}
                        </Button>
                      )}
                      <button
                        type="button"
                        className="cc-icon-button"
                        aria-label={t("cc.studio.openWebProject")}
                        onClick={() => void api.openStudioProjectWeb(project.id)}
                      >
                        <IconExternalLink size={14} />
                      </button>
                      {isConfirmingDelete ? (
                        <Button
                          variant="danger"
                          size="compact"
                          disabled={busyId === project.id}
                          onClick={() => void handleDeleteCard(project.id)}
                        >
                          {t("cc.studio.delete")}
                        </Button>
                      ) : (
                        <button
                          type="button"
                          className="cc-icon-button"
                          aria-label={t("cc.studio.delete")}
                          onClick={() => setConfirmDeleteId(project.id)}
                        >
                          <IconTrash size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      <QuickCreatePetDialog
        isOpen={createOpen}
        api={api}
        balance={balance}
        costs={costs}
        onClose={() => setCreateOpen(false)}
        onCreated={(created) => {
          setCreateOpen(false);
          onProjectUpdated(created);
          setSelectedProjectId(created.id);
        }}
        onOpenBuyCredits={(need) => onOpenBuyCredits({ need })}
      />

      <StudioSignInDialog
        isOpen={signInOpen}
        reasonMessage={null}
        session={session}
        externalError={signInError}
        onClose={() => setSignInOpen(false)}
        onStartGoogle={async () => {
          const res = await api.startStudioGoogleAuth();
          return res.ok ? { ok: true } : { ok: false, message: res.message };
        }}
        onStartEmail={async (email) => {
          const res = await api.startStudioEmailAuth(email);
          return res.ok
            ? { ok: true, challengeId: res.data.challengeId, developmentCode: res.data.developmentCode }
            : { ok: false, message: res.message };
        }}
        onVerifyEmail={async (challengeId, code) => {
          const res = await api.verifyStudioEmailAuth(challengeId, code);
          return res.ok ? { ok: true } : { ok: false, message: res.message };
        }}
      />
    </div>
  );
}
