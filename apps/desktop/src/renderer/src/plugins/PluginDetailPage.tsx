import React, { useMemo, useState } from "react";
import { IconChevronLeft } from "@tabler/icons-react";

import { isMarketplaceVersionNewer } from "../components/MarketplaceBrowser.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageTabs } from "../shell/page-kit.js";
import { materializeConfigDraft } from "./PluginConfigFields.js";
import { PluginDetailHeader } from "./PluginDetailHeader.js";
import { PluginDetailTabs, type PluginDetailTab } from "./PluginDetailTabs.js";
import { PluginMarketplaceBrowseBody } from "./PluginMarketplaceSections.js";
import type { PluginsPageApi } from "./PluginsPage.js";
import { pluginDescription, pluginHealth, pluginName } from "./plugin-display.js";
import type { PluginConfig, PluginServiceResult, SafePluginRecord } from "./plugin-types.js";
import { pluginErrorText, usePluginDetail } from "./use-plugin-detail.js";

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
  readonly onOpenExternal: (url: string) => void;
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
  const configDraft = useMemo(
    () => (installedPlugin
      ? materializeConfigDraft(installedPlugin.configSchema, { ...installedPlugin.effectiveConfig, ...configEdits })
      : {}),
    [installedPlugin, configEdits],
  );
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

  function confirmUninstall() {
    if (!installedPlugin) return;
    if (!window.confirm(t("plugins.inspector.uninstallConfirm", { name: displayName }))) return;
    void run(t("plugins.busy.uninstalling"), async () => {
      if (applyResult(await api.uninstallPlugin(installedPlugin.id), t("plugins.toast.pluginUninstalled"))) {
        onUninstalled();
      }
    });
  }

  function confirmStopLocalOverride() {
    if (!installedPlugin || !api.stopLocalOverride) return;
    if (!window.confirm(t("cc.plugins.detail.stopLocalOverrideConfirm", { name: displayName }))) return;
    void run(t("plugins.busy.reloading"), async () => {
      applyResult(await api.stopLocalOverride!(installedPlugin.id), t("cc.plugins.toast.overrideStopped"));
    });
  }

  function confirmResetData() {
    if (!installedPlugin || !api.resetPluginData) return;
    if (!window.confirm(t("cc.plugins.detail.resetDataConfirm", { name: displayName }))) return;
    void run(t("plugins.busy.saving"), async () => {
      if (applyResult(await api.resetPluginData!(installedPlugin.id), t("cc.plugins.toast.dataReset"))) {
        setConfigEdits({});
        void detail.refreshInspector();
        void detail.refreshOverview();
      }
    });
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

  return (
    <div className="cc-page cc-plugin-detail-page" role="region" aria-label={displayName}>
      <button type="button" className="cc-back" onClick={onBack}>
        <IconChevronLeft aria-hidden="true" />
        {backLabel}
      </button>

      {!installedPlugin && detail.loadingMarketplace ? (
        <div className="cc-empty cc-empty-large">
          <span>{t("marketplace.loadingDetail")}</span>
        </div>
      ) : !installedPlugin && detail.marketplaceError ? (
        <div className="cc-empty cc-empty-large">
          <strong>{detail.marketplaceError}</strong>
          <Button variant="secondary" size="compact" onClick={detail.retryMarketplaceDetail}>
            {t("marketplace.retry")}
          </Button>
        </div>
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
                  { id: "overview", label: t("cc.plugins.detail.tab.overview") },
                  { id: "settings", label: t("cc.plugins.detail.tab.settings") },
                  { id: "details", label: t("cc.plugins.detail.tab.details") },
                ]}
              />

              <PluginDetailTabs
                tab={tab}
                installedPlugin={installedPlugin}
                health={health}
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
                onPickSound={pickSound}
                onRefreshInspector={() => void detail.refreshInspector()}
                onResetData={confirmResetData}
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
                onStopLocalOverride={confirmStopLocalOverride}
                onUninstall={confirmUninstall}
                onMessage={onMessage}
                onError={onError}
              />
            </>
          ) : detail.marketplaceDetail ? (
            <PluginMarketplaceBrowseBody
              detail={detail.marketplaceDetail}
              teamManaged={teamManaged}
              isBusy={isBusy}
              selectedScreenshot={selectedScreenshot}
              onSelectScreenshot={setSelectedScreenshot}
              onOpenExternal={onOpenExternal}
              onInstall={onInstall}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
