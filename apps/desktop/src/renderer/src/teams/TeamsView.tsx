import type React from "react";
import { useCallback, useEffect, useState } from "react";
import {
  IconBuilding,
  IconHeartHandshake,
  IconLogout,
  IconPaw,
  IconPuzzle,
  IconRefresh,
} from "@tabler/icons-react";

import { safePetImage } from "../components/PetSprite.js";
import { installedPetSpritesheetUrl } from "../pet-preview-state.js";
import { Button } from "../components/ui/Button.js";
import { RowSkeletons } from "../components/ui/Loading.js";
import { useTransientToast } from "../hooks/useTransientToast.js";
import { useI18n } from "../i18n.js";
import { PageHeader, PageNotice, PageTabs } from "../shell/page-kit.js";
import { TeamEnrollmentSection } from "./TeamEnrollmentSection.js";
import { TeamLeaveModal } from "./TeamLeaveModal.js";
import { TeamOverviewSection } from "./TeamOverviewSection.js";
import { TeamPetsSection } from "./TeamPetsSection.js";
import { TeamPluginsSection } from "./TeamPluginsSection.js";
import { TeamsIntro } from "./TeamsIntro.js";
import { TeamManagerCheckInSection } from "./manager-check-ins/TeamManagerCheckInSection.js";
import {
  countPendingPluginApprovals,
  formatTeamsError,
  isTeamsSnapshot,
  validateDisplayName,
} from "./teams-state.js";
import type {
  TeamPetVisual,
  TeamPluginPresentation,
  TeamsApi,
  TeamsReturnTab,
  TeamsSnapshot,
  TeamsViewProps,
} from "./teams-types.js";
import "./teams-page.css";

type TeamsTab = "overview" | "pets" | "plugins" | "checkins";
type TeamsBusy = "" | "enrolling" | "discarding" | "syncing" | "approving" | "toggling" | "leaving";

function normalizeInitialTab(tab?: TeamsReturnTab): TeamsTab {
  if (tab === "pets") return "pets";
  if (tab === "plugins") return "plugins";
  if (tab === "check-ins") return "checkins";
  return "overview";
}

/**
 * Teams: what it offers a workplace until this device joins one, then what the
 * organization provides here (team pets, team plugins, check-ins).
 */
export function TeamsView({ api, initialTab, tabSeq = 0, onOpenPet }: TeamsViewProps) {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<TeamsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<TeamsBusy>("");
  const [tab, setTab] = useState<TeamsTab>(() => normalizeInitialTab(initialTab));
  const [checkInsSyncSeq, setCheckInsSyncSeq] = useState(0);
  const [approvingPluginId, setApprovingPluginId] = useState<string | null>(null);
  const [togglingPluginId, setTogglingPluginId] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const { toast: successMessage, showToast: showSuccessMessage, clearToast: clearSuccessMessage } = useTransientToast(3500);
  const [displayNameInput, setDisplayNameInput] = useState("");
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [expandedPluginDetails, setExpandedPluginDetails] = useState<Record<string, boolean>>({});
  const [petVisuals, setPetVisuals] = useState<ReadonlyMap<string, TeamPetVisual>>(new Map());
  const [pluginPresentations, setPluginPresentations] = useState<ReadonlyMap<string, TeamPluginPresentation>>(new Map());

  useEffect(() => {
    if (initialTab) {
      setTab(normalizeInitialTab(initialTab));
    }
  }, [initialTab, tabSeq]);

  const loadSnapshot = useCallback(
    async (clearErrors = false) => {
      if (clearErrors) {
        setActionError("");
      }
      setLoading(true);
      try {
        const next = await api.getTeamsSnapshot();
        if (isTeamsSnapshot(next)) {
          setSnapshot(next);
          setActionError("");
        } else {
          throw new Error(t("cc.teams.error.load"));
        }
        const [visuals, presentations] = await Promise.all([
          loadPetVisuals(api),
          loadPluginPresentations(api),
        ]);
        setPetVisuals(visuals);
        setPluginPresentations(presentations);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : t("cc.teams.error.load"));
      } finally {
        setLoading(false);
      }
    },
    [api, t],
  );

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  useEffect(() => {
    return api.onRouteChange((target) => {
      if (target.route === "teams") {
        void loadSnapshot();
      }
    });
  }, [api, loadSnapshot]);

  /** Runs one Teams action with shared busy, error and success handling. */
  async function runAction(kind: TeamsBusy, action: () => Promise<string | null>, fallbackError: string) {
    setBusy(kind);
    setActionError("");
    clearSuccessMessage();
    try {
      const success = await action();
      if (success) showSuccessMessage(success);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : fallbackError);
    } finally {
      setBusy("");
    }
  }

  const handleEnrollSubmit = async (event?: React.FormEvent) => {
    if (event) event.preventDefault();
    const validation = validateDisplayName(displayNameInput, t);
    if (!validation.ok) {
      setActionError(validation.error);
      return;
    }
    await runAction("enrolling", async () => {
      const next = await api.submitTeamsEnrollment(validation.name);
      setSnapshot(next);
      setDisplayNameInput("");
      return t("cc.teams.toast.enrolled", { name: next.organizationName || t("cc.teams.organizationFallback") });
    }, t("cc.teams.error.enroll"));
  };

  const handleRefreshStatus = async () => {
    setLoading(true);
    setActionError("");
    try {
      const next = await api.syncTeamsNow();
      setSnapshot(next);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t("cc.teams.error.refresh"));
    } finally {
      setLoading(false);
    }
  };

  const handleDiscardEnrollment = () => runAction("discarding", async () => {
    const next = await api.leaveTeams();
    setSnapshot(next);
    setDisplayNameInput("");
    return t("cc.teams.toast.discarded");
  }, t("cc.teams.error.discard"));

  const handleSyncNow = () => runAction("syncing", async () => {
    const [next] = await Promise.all([
      api.syncTeamsNow(),
      api.syncManagerCheckIns?.().catch(() => undefined),
    ]);
    setSnapshot(next);
    setCheckInsSyncSeq((seq) => seq + 1);
    return t("cc.teams.toast.synced");
  }, t("cc.teams.error.sync"));

  const handleApprovePluginPermissions = async (pluginId: string, approvalToken?: string) => {
    setApprovingPluginId(pluginId);
    await runAction("approving", async () => {
      if (!approvalToken) {
        throw new Error(t("cc.teams.error.approveUnavailable"));
      }
      const next = await api.approveTeamPluginPermissions(pluginId, approvalToken);
      if (isTeamsSnapshot(next)) {
        setSnapshot(next);
      }
      const updatedPlugin = next?.teamPlugins?.find((plugin) => plugin.id === pluginId);
      return updatedPlugin?.enabled
        ? t("cc.teams.toast.approvedActive", { id: pluginId })
        : t("cc.teams.toast.approved", { id: pluginId });
    }, t("cc.teams.error.approve", { id: pluginId }));
    setApprovingPluginId(null);
  };

  const handleSetPluginEnabled = async (pluginId: string, enabled: boolean) => {
    setTogglingPluginId(pluginId);
    await runAction("toggling", async () => {
      const next = await api.setTeamPluginEnabled(pluginId, enabled);
      if (isTeamsSnapshot(next)) {
        setSnapshot(next);
      }
      return enabled ? t("cc.teams.toast.enabled", { id: pluginId }) : t("cc.teams.toast.disabled", { id: pluginId });
    }, t("cc.teams.error.toggle", { id: pluginId }));
    setTogglingPluginId(null);
  };

  const handleLeaveConfirm = () => runAction("leaving", async () => {
    const next = await api.leaveTeams();
    setSnapshot(next);
    setShowLeaveModal(false);
    setTab("overview");
    return t("cc.teams.toast.left");
  }, t("cc.teams.error.leave"));

  const togglePluginDetails = (pluginId: string) => {
    setExpandedPluginDetails((previous) => ({
      ...previous,
      [pluginId]: !previous[pluginId],
    }));
  };

  const isBusy = busy !== "";
  const enrolled = Boolean(snapshot?.enrolled);
  const showsIntro = snapshot !== null && !snapshot.enrolled && !snapshot.pendingEnrollment;
  // Until the snapshot is in, the page cannot know whether it opens with this header or the intro.
  const showsHeader = !showsIntro && (snapshot !== null || !loading);
  const activeError = snapshot
    ? formatTeamsError(snapshot.lastError || actionError, t)
    : null;
  const pendingApprovalsCount = snapshot ? countPendingPluginApprovals(snapshot.teamPlugins) : 0;

  const headerActions = enrolled ? (
    <>
      <Button variant="secondary" size="compact" icon={<IconRefresh />} disabled={isBusy} onClick={() => void handleSyncNow()}>
        {busy === "syncing" ? t("cc.teams.action.syncing") : t("cc.teams.action.sync")}
      </Button>
      <Button variant="secondary" size="compact" icon={<IconLogout />} disabled={isBusy} onClick={() => setShowLeaveModal(true)}>
        {t("cc.teams.action.leave")}
      </Button>
    </>
  ) : undefined;

  return (
    <div className="cc-page">
      <div className="cc-bounded">
        {showsHeader && (
          <PageHeader
            title={enrolled ? snapshot?.organizationName || snapshot?.organizationId || t("cc.teams.title") : t("cc.teams.title")}
            description={enrolled ? t("cc.teams.descriptionEnrolled") : t("cc.teams.description")}
            art="teams"
            actions={headerActions}
          />
        )}

        {successMessage && (
          <PageNotice tone="success" onDismiss={clearSuccessMessage}>{successMessage}</PageNotice>
        )}

        {activeError && (
          <div className={`cc-team-callout ${activeError.isPermissionBlock ? "warning" : "error"}`} role="alert">
            <div>
              <strong>{activeError.title}</strong>
              <p>{activeError.description}</p>
            </div>
            {activeError.canRetry && (
              <Button variant="secondary" size="compact" icon={<IconRefresh />} disabled={isBusy} onClick={() => void handleSyncNow()}>
                {t("cc.teams.action.retrySync")}
              </Button>
            )}
          </div>
        )}

        {loading && !snapshot ? (
          <div className="cc-list"><RowSkeletons count={3} label={t("cc.teams.loading")} /></div>
        ) : !snapshot ? (
          <PageNotice tone="error">
            <span className="cc-banner-inline">
              <span>{actionError || t("cc.teams.error.load")}</span>
              <Button variant="secondary" size="compact" icon={<IconRefresh size={14} />} onClick={() => void loadSnapshot(true)}>
                {t("common.retry")}
              </Button>
            </span>
          </PageNotice>
        ) : showsIntro ? (
          <TeamsIntro
            api={api}
            checkingInvitation={loading || isBusy}
            onCheckInvitation={() => void handleRefreshStatus()}
          />
        ) : !snapshot.enrolled ? (
          <TeamEnrollmentSection
            snapshot={snapshot}
            enrolling={busy === "enrolling"}
            busy={isBusy}
            loading={loading}
            displayNameInput={displayNameInput}
            onDisplayNameChange={setDisplayNameInput}
            onEnrollSubmit={(event) => void handleEnrollSubmit(event)}
            onRefreshStatus={() => void handleRefreshStatus()}
            onDiscardEnrollment={() => void handleDiscardEnrollment()}
          />
        ) : (
          <>
            <PageTabs
              label={t("cc.teams.title")}
              value={tab}
              onChange={setTab}
              tabs={[
                { id: "overview", label: t("cc.teams.tab.overview"), icon: <IconBuilding /> },
                { id: "pets", label: t("cc.teams.tab.pets"), icon: <IconPaw />, count: snapshot.teamPets.length },
                {
                  id: "plugins",
                  label: t("cc.teams.tab.plugins"),
                  icon: <IconPuzzle />,
                  count: snapshot.teamPlugins.length,
                  dot: pendingApprovalsCount > 0,
                },
                { id: "checkins", label: t("cc.teams.tab.checkins"), icon: <IconHeartHandshake /> },
              ]}
            />
            {tab === "overview" && (
              <div role="tabpanel" aria-label={t("cc.teams.tab.overview")}>
                <TeamOverviewSection
                  snapshot={snapshot}
                  pendingApprovalsCount={pendingApprovalsCount}
                  onReviewPlugins={() => setTab("plugins")}
                />
              </div>
            )}
            {tab === "pets" && (
              <div role="tabpanel" aria-label={t("cc.teams.tab.pets")}>
                <TeamPetsSection
                  pets={snapshot.teamPets}
                  petVisuals={petVisuals}
                  onOpenPet={onOpenPet}
                />
              </div>
            )}
            {tab === "plugins" && (
              <div role="tabpanel" aria-label={t("cc.teams.tab.plugins")}>
                <TeamPluginsSection
                  plugins={snapshot.teamPlugins}
                  presentations={pluginPresentations}
                  busy={isBusy}
                  approvingPluginId={approvingPluginId}
                  togglingPluginId={togglingPluginId}
                  expandedPluginDetails={expandedPluginDetails}
                  onApprovePluginPermissions={(id, token) => void handleApprovePluginPermissions(id, token)}
                  onSetPluginEnabled={(id, enabled) => void handleSetPluginEnabled(id, enabled)}
                  onTogglePluginDetails={togglePluginDetails}
                />
              </div>
            )}
            {tab === "checkins" && (
              <div role="tabpanel" aria-label={t("cc.teams.tab.checkins")}>
                <TeamManagerCheckInSection api={api} syncSeq={checkInsSyncSeq} />
              </div>
            )}
          </>
        )}

        <TeamLeaveModal
          isOpen={showLeaveModal}
          organizationName={snapshot?.organizationName || snapshot?.organizationId || t("cc.teams.organizationFallback")}
          teamPetsCount={snapshot?.teamPets.length ?? 0}
          teamPluginsCount={snapshot?.teamPlugins.length ?? 0}
          leaving={busy === "leaving"}
          busy={isBusy}
          onClose={() => setShowLeaveModal(false)}
          onConfirm={() => void handleLeaveConfirm()}
        />
      </div>
    </div>
  );
}

// Team plugins show the same translated name and icon as the Plugins page;
// without them the card falls back to the plugin id.
async function loadPluginPresentations(api: TeamsApi): Promise<ReadonlyMap<string, TeamPluginPresentation>> {
  if (!api.getPluginsSnapshot) return new Map();
  try {
    const snapshot = await api.getPluginsSnapshot();
    return new Map(snapshot.plugins.map((plugin) => [plugin.id, { name: plugin.name, iconDataUrl: plugin.iconDataUrl }] as const));
  } catch (error) {
    console.error(`[ControlCenterTeams] ${JSON.stringify({ event: "plugin-presentations-failed", error: error instanceof Error ? error.message : String(error) })}`);
    return new Map();
  }
}

// Team pets render Motion thumbnails or Classic animated sprite frames.
async function loadPetVisuals(api: TeamsApi): Promise<ReadonlyMap<string, TeamPetVisual>> {
  if (!api.getPetsState) return new Map();
  try {
    const state = await api.getPetsState();
    return new Map(
      state.pets.installed.map((pet) => {
        const sourcePreview = pet.source && "preview" in pet.source
          ? (pet.source as { readonly preview?: string }).preview
          : undefined;
        const localUrl = installedPetSpritesheetUrl(pet.id);
        return [
          pet.id,
          {
            preview: safePetImage(sourcePreview) ?? localUrl,
            spritesheet: localUrl,
            previewFormat: pet.previewFormat,
            previewWidth: pet.previewWidth,
            previewHeight: pet.previewHeight,
            spriteLayout: pet.spriteLayout,
          } satisfies TeamPetVisual,
        ] as const;
      }),
    );
  } catch (error) {
    console.error(`[ControlCenterTeams] ${JSON.stringify({ event: "pet-visuals-failed", error: error instanceof Error ? error.message : String(error) })}`);
    return new Map();
  }
}
