import React, { useCallback, useMemo, useState } from "react";
import { IconAdjustments, IconChevronLeft, IconInfoCircle, IconLayoutDashboard } from "@tabler/icons-react";

import { isMarketplaceVersionNewer } from "../components/MarketplaceBrowser.js";
import { ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useEscapeBack } from "../hooks/useEscapeBack.js";
import { useI18n } from "../i18n.js";
import { IllustratedEmpty, PageTabs } from "../shell/page-kit.js";
import { materializeConfigDraft } from "./PluginConfigFields.js";
import { PluginDetailHeader } from "./PluginDetailHeader.js";
import { PluginDetailTabs, type PluginDetailTab } from "./PluginDetailTabs.js";
import { PluginMarketplaceBrowseBody } from "./PluginMarketplaceSections.js";
import type { PluginsPageApi } from "./PluginsPage.js";
import { pluginDescription, pluginHealth, pluginName } from "./plugin-display.js";
import type { PluginConfig, PluginServiceResult, SafePluginRecord } from "./plugin-types.js";
import { pluginErrorText, usePluginDetail } from "./use-plugin-detail.js";

type DetailConfirmAction = "uninstall" | "stop-override" | "reset-data" | "discard-back" | null;

export type PluginDetailPageProps = {
  readonly pluginId: string;
  readonly installedPlugin: SafePluginRecord | null;
  readonly teamManaged?: boolean;
  readonly origin: "installed" | "browse";
  readonly api: PluginsPageApi;
  readonly busy: string;
  readonly error: string;
  readonly message: string;
  readonly onDismissError: () => void;
  readonly run: (label: string, task: () => Promise<void>) => Promise<void>;
  readonly applyResult: (result: PluginServiceResult, success?: string) => boolean;
  readonly onInstall: (id: string) => Promise<void>;
  readonly onUpdate: (plugin: SafePluginRecord) => Promise<void>;
  readonly onOpenExternal: (pluginId?: string) => void;
  readonly onMessage: (message: string) => void;
  readonly onError: (message: string) => void;
  readonly onBack: () => void;
  readonly onUninstalled: () => void;
};

/**
 * Unified Control Center page for one plugin (installed or Marketplace Browse).
 * Mirrors PetDetailPage: back navigation, hero header, status notices, and tabs
 * for live Overview blocks, typed Settings, and Details/Permissions/Inspector.
 */
export function PluginDetailPage({
  pluginId,
  installedPlugin,
  teamManaged = false,
  origin,
  api,
  busy,
  error,
  message,
  onDismissError,
  run,
  applyResult,
  onInstall,
  onUpdate,
  onOpenExternal,
  onMessage,
  onError,
  onBack,
  onUninstalled,
}: PluginDetailPageProps): React.ReactElement {
  const { t } = useI18n();
  const isBusy = !!busy;
  const health = installedPlugin ? pluginHealth(installedPlugin) : null;
  const [tab, setTab] = useState<PluginDetailTab>("overview");
  const [configEdits, setConfigEdits] = useState<PluginConfig>({});
  const [commandDrafts, setCommandDrafts] = useState<Record<string, Record<string, unknown>>>({});
  const [activeCommandId, setActiveCommandId] = useState("");
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(
    installedPlugin?.source === "local" || health === "broken",
  );
  const [selectedScreenshot, setSelectedScreenshot] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<DetailConfirmAction>(null);

  const detail = usePluginDetail({
    pluginId,
    installedPlugin,
    inspectorTabActive: tab === "details",
    inspectorOpen,
    api,
    isBusy,
    applyResult,
    onError,
    t,
  });

  const schemaEntries = useMemo(
    () => Object.entries(installedPlugin?.configSchema ?? {}),
    [installedPlugin?.configSchema],
  );
  const savedConfig = useMemo(
    () => (installedPlugin
      ? materializeConfigDraft(installedPlugin.configSchema, installedPlugin.effectiveConfig)
      : {}),
    [installedPlugin],
  );
  const configDraft = useMemo(
    () => (installedPlugin
      ? materializeConfigDraft(installedPlugin.configSchema, { ...installedPlugin.effectiveConfig, ...configEdits })
      : {}),
    [installedPlugin, configEdits],
  );
  const hasUnsavedConfig = useMemo(() => {
    const editedKeys = Object.keys(configEdits);
    if (editedKeys.length === 0) return false;
    return editedKeys.some((key) => JSON.stringify(configDraft[key]) !== JSON.stringify(savedConfig[key]));
  }, [configEdits, configDraft, savedConfig]);

  const handleAttemptBack = useCallback(() => {
    if (hasUnsavedConfig) {
      setConfirmAction("discard-back");
      return;
    }
    onBack();
  }, [hasUnsavedConfig, onBack]);

  useEscapeBack(onBack, {
    onBeforeBack: () => {
      if (hasUnsavedConfig) {
        setConfirmAction("discard-back");
        return false;
      }
      return true;
    },
  });
  const activeCommand = installedPlugin?.commands?.find((command) => command.id === activeCommandId);

  const displayName = installedPlugin
    ? pluginName(installedPlugin)
    : detail.marketplaceDetail?.name ?? pluginId;
  const displayDescription = installedPlugin
    ? pluginDescription(installedPlugin, t)
    : detail.marketplaceDetail?.description ?? "";
  const effectiveReadme = installedPlugin?.readme || detail.marketplaceDetail?.readme || "";
  const statusReason = installedPlugin?.brokenReason || installedPlugin?.catalogStatusReason;
  const backLabel = origin === "browse" ? t("cc.plugins.detail.backBrowse") : t("cc.plugins.detail.back");

  async function pickSound(key: string) {
    if (!installedPlugin) return;
    try {
      onError("");
      const result = await api.pickPluginConfigSound(installedPlugin.id);
      if (!result.ok) {
        onError(result.error);
        return;
      }
      if (!("sound" in result) || !result.sound.id) return;
      setConfigEdits((current) => ({ ...current, [key]: result.sound }));
      onMessage(t("plugins.toast.soundImported"));
    } catch (err) {
      onError(pluginErrorText(err));
    }
  }

  function runCommand(commandId: string, args?: Record<string, unknown>) {
    if (!installedPlugin) return;
    void run(t("plugins.busy.running"), async () => {
      const ok = applyResult(
        await api.executePluginCommand(installedPlugin.id, commandId, args),
        t("plugins.toast.commandRan"),
      );
      if (ok && args) setActiveCommandId("");
      await detail.refreshOverview();
    });
  }

  function handleCommandTrigger(commandId: string) {
    if (!installedPlugin) return;
    const command = installedPlugin.commands?.find((item) => item.id === commandId);
    if (command?.form) {
      setActiveCommandId((current) => (current === command.id ? "" : command.id));
      return;
    }
    runCommand(commandId);
  }

  function executeConfirmedAction() {
    const action = confirmAction;
    setConfirmAction(null);
    if (!action) return;
    if (action === "discard-back") {
      setConfigEdits({});
      onBack();
      return;
    }
    if (!installedPlugin) return;
    if (action === "uninstall") {
      void run(t("plugins.busy.uninstalling"), async () => {
        if (applyResult(await api.uninstallPlugin(installedPlugin.id), t("plugins.toast.pluginUninstalled"))) {
          onUninstalled();
        }
      });
      return;
    }
    if (action === "stop-override" && api.stopLocalOverride) {
      void run(t("plugins.busy.reloading"), async () => {
        applyResult(await api.stopLocalOverride!(installedPlugin.id), t("cc.plugins.toast.overrideStopped"));
      });
      return;
    }
    if (action === "reset-data" && api.resetPluginData) {
      void run(t("plugins.busy.saving"), async () => {
        if (applyResult(await api.resetPluginData!(installedPlugin.id), t("cc.plugins.toast.dataReset"))) {
          setConfigEdits({});
          void detail.refreshInspector();
          void detail.refreshOverview();
        }
      });
    }
  }

  function saveConfig() {
    if (!installedPlugin) return;
    void run(t("plugins.busy.saving"), async () => {
      if (applyResult(await api.savePluginConfig(installedPlugin.id, configDraft), t("plugins.toast.configSaved"))) {
        setConfigEdits((current) => {
          const remaining = { ...current };
          for (const [key, savedValue] of Object.entries(configEdits)) {
            if (Object.is(current[key], savedValue)) {
              delete remaining[key];
            }
          }
          return remaining;
        });
        await detail.refreshOverview();
      }
    });
  }

  const updateAvailable = Boolean(
    installedPlugin && (
      installedPlugin.update?.pendingApproval ||
      installedPlugin.update?.availableVersion ||
      (detail.marketplaceDetail && installedPlugin.source === "catalog" && isMarketplaceVersionNewer(detail.marketplaceDetail.version, installedPlugin.version))
    ),
  );

  const confirmDialogConfig = confirmAction === "uninstall"
    ? {
        title: t("plugins.inspector.uninstall"),
        message: t("plugins.inspector.uninstallConfirm", { name: displayName }),
        confirmLabel: t("plugins.inspector.uninstall"),
      }
    : confirmAction === "stop-override"
      ? {
          title: t("cc.plugins.detail.stopLocalOverride"),
          message: t("cc.plugins.detail.stopLocalOverrideConfirm", { name: displayName }),
          confirmLabel: t("cc.plugins.detail.stopLocalOverride"),
        }
      : confirmAction === "reset-data"
        ? {
            title: t("cc.plugins.detail.resetDataTitle"),
            message: t("cc.plugins.detail.resetDataConfirm", { name: displayName }),
            confirmLabel: t("cc.plugins.detail.resetDataConfirmBtn"),
          }
        : confirmAction === "discard-back"
          ? {
              title: t("cc.plugins.detail.discardTitle"),
              message: t("cc.plugins.detail.discardBody"),
              confirmLabel: t("cc.plugins.detail.discardConfirm"),
            }
          : null;

  return (
    <div className="cc-page cc-plugin-detail-page" role="region" aria-label={displayName}>
      <button type="button" className="cc-back" onClick={handleAttemptBack}>
        <IconChevronLeft aria-hidden="true" />
        {backLabel}
      </button>

      {!installedPlugin && detail.loadingMarketplace ? (
        <div className="cc-stack" aria-busy="true" aria-label={t("marketplace.loadingDetail")}>
          <div className="cc-list">
            <div className="cc-row cc-plugin-skeleton-row" aria-hidden="true">
              <span className="cc-skeleton cc-plugin-skel-icon" />
              <div className="cc-row-text">
                <span className="cc-skeleton cc-plugin-skel-title" />
                <span className="cc-skeleton cc-plugin-skel-desc" />
              </div>
            </div>
            <div className="cc-row cc-plugin-skeleton-row" aria-hidden="true">
              <span className="cc-skeleton cc-plugin-skel-icon" />
              <div className="cc-row-text">
                <span className="cc-skeleton cc-plugin-skel-title" />
                <span className="cc-skeleton cc-plugin-skel-desc" />
              </div>
            </div>
          </div>
        </div>
      ) : !installedPlugin && detail.marketplaceError ? (
        <IllustratedEmpty
          art="empty-offline"
          title={t("cc.plugins.browse.offlineTitle")}
          body={detail.marketplaceError}
          actions={(
            <Button variant="secondary" size="compact" onClick={detail.retryMarketplaceDetail}>
              {t("marketplace.retry")}
            </Button>
          )}
        />
      ) : (
        <>
          <PluginDetailHeader
            installedPlugin={installedPlugin}
            marketplaceDetail={detail.marketplaceDetail}
            displayName={displayName}
            displayDescription={displayDescription}
            health={health}
            statusReason={statusReason}
            updateAvailable={updateAvailable}
            teamManaged={teamManaged}
            isBusy={isBusy}
            error={error}
            message={message}
            onDismissError={onDismissError}
            onToggleEnabled={(enabled) => {
              if (!installedPlugin) return;
              void run(t("plugins.busy.saving"), async () => {
                applyResult(
                  await api.setPluginEnabled(installedPlugin.id, enabled),
                  enabled ? t("plugins.toast.pluginEnabled") : t("plugins.toast.pluginDisabled"),
                );
              });
            }}
            onInstall={onInstall}
            onUpdate={onUpdate}
          />

          {installedPlugin ? (
            <>
              <PageTabs
                label={displayName}
                value={tab}
                onChange={setTab}
                tabs={[
                  { id: "overview", label: t("cc.plugins.detail.tab.overview"), icon: <IconLayoutDashboard size={14} /> },
                  { id: "settings", label: t("cc.plugins.detail.tab.settings"), icon: <IconAdjustments size={14} />, dot: hasUnsavedConfig },
                  { id: "details", label: t("cc.plugins.detail.tab.details"), icon: <IconInfoCircle size={14} /> },
                ]}
              />

              <PluginDetailTabs
                tab={tab}
                installedPlugin={installedPlugin}
                health={health}
                updateAvailable={updateAvailable}
                overview={detail.overview}
                overviewBusy={detail.overviewBusy}
                marketplaceDetail={detail.marketplaceDetail}
                effectiveReadme={effectiveReadme}
                selectedScreenshot={selectedScreenshot}
                commandsOpen={commandsOpen}
                activeCommand={activeCommand}
                commandDrafts={commandDrafts}
                schemaEntries={schemaEntries}
                configDraft={configDraft}
                hasUnsavedConfig={hasUnsavedConfig}
                showInspector={detail.showInspector}
                inspectorOpen={inspectorOpen}
                inspectorState={detail.inspectorState}
                api={api}
                isBusy={isBusy}
                onToggleCommandsOpen={() => setCommandsOpen((open) => !open)}
                onToggleInspectorOpen={() => setInspectorOpen((open) => !open)}
                onSelectScreenshot={setSelectedScreenshot}
                onOverviewAction={(actionId) => void detail.handleOverviewAction(actionId)}
                onCommandTrigger={handleCommandTrigger}
                onRunCommand={runCommand}
                onChangeCommandDraft={(commandId, fieldId, value) => setCommandDrafts((current) => ({
                  ...current,
                  [commandId]: { ...(current[commandId] ?? {}), [fieldId]: value },
                }))}
                onClearActiveCommand={() => setActiveCommandId("")}
                onChangeConfig={(key, value) => setConfigEdits((current) => ({ ...current, [key]: value }))}
                onSaveConfig={saveConfig}
                onDiscardConfig={() => setConfigEdits({})}
                onPickSound={pickSound}
                onRefreshInspector={() => void detail.refreshInspector()}
                onResetData={() => setConfirmAction("reset-data")}
                onRefreshLocal={() => {
                  void run(t("plugins.busy.refreshingSource"), async () => {
                    applyResult(await api.refreshLocalPlugin(installedPlugin.id), t("cc.plugins.toast.localReloaded"));
                    void detail.refreshInspector();
                    void detail.refreshOverview();
                  });
                }}
                onReload={() => {
                  void run(t("plugins.busy.reloading"), async () => {
                    applyResult(await api.reloadPlugin(installedPlugin.id), t("plugins.toast.pluginReloaded"));
                    void detail.refreshOverview();
                  });
                }}
                onUpdate={onUpdate}
                onOpenExternal={onOpenExternal}
                onStopLocalOverride={() => setConfirmAction("stop-override")}
                onUninstall={() => setConfirmAction("uninstall")}
                onMessage={onMessage}
                onError={onError}
              />
            </>
          ) : detail.marketplaceDetail ? (
            <PluginMarketplaceBrowseBody
              detail={detail.marketplaceDetail}
              selectedScreenshot={selectedScreenshot}
              onSelectScreenshot={setSelectedScreenshot}
              onOpenExternal={onOpenExternal}
            />
          ) : null}
        </>
      )}

      {confirmDialogConfig && (
        <ConfirmDialog
          isOpen
          title={confirmDialogConfig.title}
          message={confirmDialogConfig.message}
          confirmLabel={confirmDialogConfig.confirmLabel}
          cancelLabel={t("common.cancel")}
          closeLabel={t("common.close")}
          busy={isBusy}
          onClose={() => setConfirmAction(null)}
          onConfirm={executeConfirmedAction}
        />
      )}
    </div>
  );
}
