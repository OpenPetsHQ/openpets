import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { IconLogout, IconRefresh } from "@tabler/icons-react";

import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageHeader, PageNotice, PageTabs } from "../shell/page-kit.js";
import { TeamEnrollmentSection } from "./TeamEnrollmentSection.js";
import { TeamLeaveModal } from "./TeamLeaveModal.js";
import { TeamOverviewSection } from "./TeamOverviewSection.js";
import { TeamPetsSection } from "./TeamPetsSection.js";
import { TeamPluginsSection } from "./TeamPluginsSection.js";
import { TeamManagerCheckInSection } from "./manager-check-ins/TeamManagerCheckInSection.js";
import {
  countPendingPluginApprovals,
  emptyTeamsSnapshot,
  formatTeamsError,
  isTeamsSnapshot,
  validateDisplayName,
} from "./teams-state.js";
import type { TeamPluginPresentation, TeamsApi, TeamsSnapshot, TeamsViewProps } from "./teams-types.js";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import "./teams-page.css";

type TeamsTab = "overview" | "pets" | "plugins" | "checkins";
type TeamsBusy = "" | "enrolling" | "discarding" | "syncing" | "approving" | "toggling" | "leaving";

/**
 * Teams: join an organization from an invitation link, then see what the
 * organization provides on this device (team pets, team plugins, check-ins).
 */
export function TeamsView({ api }: TeamsViewProps) {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<TeamsSnapshot>(() => emptyTeamsSnapshot());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<TeamsBusy>("");
  const [tab, setTab] = useState<TeamsTab>("overview");
  const [approvingPluginId, setApprovingPluginId] = useState<string | null>(null);
  const [togglingPluginId, setTogglingPluginId] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [displayNameInput, setDisplayNameInput] = useState("");
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [expandedPluginDetails, setExpandedPluginDetails] = useState<Record<string, boolean>>({});
  const [petSpriteLayouts, setPetSpriteLayouts] = useState<ReadonlyMap<string, PetSpriteLayout>>(new Map());
  const [pluginPresentations, setPluginPresentations] = useState<ReadonlyMap<string, TeamPluginPresentation>>(new Map());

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
        } else {
          throw new Error("Invalid Teams snapshot received.");
        }
        const [spriteLayouts, presentations] = await Promise.all([loadPetSpriteLayouts(api), loadPluginPresentations(api)]);
        setPetSpriteLayouts(spriteLayouts);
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
    if (!api.onRouteChange) return undefined;
    return api.onRouteChange((route) => {
      if (route === "teams") void loadSnapshot();
    });
  }, [api, loadSnapshot]);

  useEffect(() => {
    if (!successMessage) return;
    const timer = window.setTimeout(() => setSuccessMessage(""), 3500);
    return () => window.clearTimeout(timer);
  }, [successMessage]);

  /** Runs one Teams action with shared busy, error and success handling. */
  async function runAction(kind: TeamsBusy, action: () => Promise<string | null>, fallbackError: string) {
    setBusy(kind);
    setActionError("");
    setSuccessMessage("");
    try {
      const success = await action();
      if (success) setSuccessMessage(success);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : fallbackError);
    } finally {
      setBusy("");
    }
  }

  const handleEnrollSubmit = async (event?: React.FormEvent) => {
    if (event) event.preventDefault();
    const validation = validateDisplayName(displayNameInput);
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
    const next = await api.syncTeamsNow();
    setSnapshot(next);
    return t("cc.teams.toast.synced");
  }, t("cc.teams.error.sync"));

  const handleApprovePluginPermissions = async (pluginId: string, approvalToken?: string) => {
    setApprovingPluginId(pluginId);
    await runAction("approving", async () => {
      if (!api.approveTeamPluginPermissions) {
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
      if (!api.setTeamPluginEnabled) {
        throw new Error(t("cc.teams.error.toggleUnavailable"));
      }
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
  const activeError = formatTeamsError(snapshot.lastError || actionError);
  const pendingApprovalsCount = countPendingPluginApprovals(snapshot.teamPlugins);
  const firstLoad = loading && !snapshot.organizationId && !snapshot.pendingEnrollment;

  const headerActions = snapshot.enrolled ? (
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
      <PageHeader
        title={snapshot.enrolled ? snapshot.organizationName || snapshot.organizationId || t("cc.teams.title") : t("cc.teams.title")}
        description={snapshot.enrolled ? t("cc.teams.descriptionEnrolled") : t("cc.teams.description")}
        art="teams"
        actions={headerActions}
      />

      {successMessage && (
        <PageNotice tone="success" onDismiss={() => setSuccessMessage("")}>{successMessage}</PageNotice>
      )}
      {actionError && !snapshot.lastError && (
        <PageNotice tone="error" onDismiss={() => setActionError("")}>{actionError}</PageNotice>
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

      {firstLoad ? (
        <p className="cc-muted" role="status">{t("cc.teams.loading")}</p>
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
          onOpenOrganizationsPage={() => void api.openOrganizationsPage?.()}
        />
      ) : (
        <>
          <PageTabs
            label={t("cc.teams.title")}
            value={tab}
            onChange={setTab}
            tabs={[
              { id: "overview", label: t("cc.teams.tab.overview") },
              { id: "pets", label: t("cc.teams.tab.pets"), count: snapshot.teamPets.length },
              { id: "plugins", label: t("cc.teams.tab.plugins"), count: snapshot.teamPlugins.length },
              { id: "checkins", label: t("cc.teams.tab.checkins") },
            ]}
          />
          {tab === "overview" && (
            <TeamOverviewSection
              snapshot={snapshot}
              pendingApprovalsCount={pendingApprovalsCount}
              onReviewPlugins={() => setTab("plugins")}
            />
          )}
          {tab === "pets" && <TeamPetsSection pets={snapshot.teamPets} spriteLayouts={petSpriteLayouts} />}
          {tab === "plugins" && (
            <TeamPluginsSection
              plugins={snapshot.teamPlugins}
              presentations={pluginPresentations}
              busy={isBusy}
              approvingPluginId={approvingPluginId}
              togglingPluginId={togglingPluginId}
              expandedPluginDetails={expandedPluginDetails}
              onApprovePluginPermissions={(id, token) => void handleApprovePluginPermissions(id, token)}
              onSetPluginEnabled={
                api.setTeamPluginEnabled
                  ? (id, enabled) => void handleSetPluginEnabled(id, enabled)
                  : undefined
              }
              onTogglePluginDetails={togglePluginDetails}
            />
          )}
          {tab === "checkins" && <TeamManagerCheckInSection api={api} />}
        </>
      )}

      <TeamLeaveModal
        isOpen={showLeaveModal}
        organizationName={snapshot.organizationName || snapshot.organizationId || t("cc.teams.organizationFallback")}
        teamPetsCount={snapshot.teamPets.length}
        teamPluginsCount={snapshot.teamPlugins.length}
        leaving={busy === "leaving"}
        busy={isBusy}
        onClose={() => setShowLeaveModal(false)}
        onConfirm={() => void handleLeaveConfirm()}
      />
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

// Team pets render an animated frame like the Pets page; a missing layout only
// costs the preview, never the Teams page.
async function loadPetSpriteLayouts(api: TeamsApi): Promise<ReadonlyMap<string, PetSpriteLayout>> {
  if (!api.getPetsState) return new Map();
  try {
    const state = await api.getPetsState();
    return new Map(
      state.pets.installed.flatMap((pet) => (pet.spriteLayout ? [[pet.id, pet.spriteLayout] as const] : [])),
    );
  } catch (error) {
    console.error(`[ControlCenterTeams] ${JSON.stringify({ event: "pet-layouts-failed", error: error instanceof Error ? error.message : String(error) })}`);
    return new Map();
  }
}
