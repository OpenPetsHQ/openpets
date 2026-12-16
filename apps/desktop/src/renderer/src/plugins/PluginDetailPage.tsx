import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  IconAlertTriangle,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconDeviceFloppy,
  IconDownload,
  IconExternalLink,
  IconFolderOpen,
  IconPlayerPlay,
  IconPuzzle,
  IconRefresh,
  IconRosetteDiscountCheck,
  IconRotateClockwise,
  IconShieldExclamation,
  IconTrash,
} from "@tabler/icons-react";

import { formatMarketplaceReleaseDate } from "../../../plugins/plugin-marketplace-format.js";
import type { MarketplaceDetail } from "../../../plugins/plugin-marketplace-types.js";
import { isMarketplaceVersionNewer } from "../components/MarketplaceBrowser.js";
import { SafeMarkdown } from "../components/SafeMarkdown.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice, PageTabs, Switch } from "../shell/page-kit.js";
import { ConfigFieldEditor, commandFieldToConfigField, initialConfigValue, materializeCommandDraft, materializeConfigDraft } from "./PluginConfigFields.js";
import {
  PluginIconTile,
  permissionLabel,
  pluginCanToggle,
  pluginDescription,
  pluginHealth,
  pluginName,
  sensitivePermissions,
} from "./plugin-display.js";
import { PluginOverviewBlocks } from "./PluginOverviewBlocks.js";
import { PluginPresenterSetting } from "./PluginPresenterSetting.js";
import type { PluginsPageApi } from "./PluginsPage.js";
import type {
  PluginConfig,
  PluginInspectorState,
  PluginOverview,
  PluginServiceResult,
  SafePluginRecord,
} from "./plugin-types.js";

type DetailTab = "overview" | "settings" | "details";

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
  const { t, locale } = useI18n();
  const isBusy = !!busy;
  const health = installedPlugin ? pluginHealth(installedPlugin) : null;
  const [tab, setTab] = useState<DetailTab>("overview");
  const [configEdits, setConfigEdits] = useState<PluginConfig>({});
  const [commandDrafts, setCommandDrafts] = useState<Record<string, Record<string, unknown>>>({});
  const [activeCommandId, setActiveCommandId] = useState("");
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [overview, setOverview] = useState<PluginOverview | null>(null);
  const [overviewBusy, setOverviewBusy] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(
    installedPlugin?.source === "local" || health === "broken",
  );
  const [inspectorState, setInspectorState] = useState<PluginInspectorState | null>(null);
  const [marketplaceDetail, setMarketplaceDetail] = useState<MarketplaceDetail | null>(null);
  const [loadingMarketplace, setLoadingMarketplace] = useState(!installedPlugin);
  const [marketplaceError, setMarketplaceError] = useState<string | null>(null);
  const [selectedScreenshot, setSelectedScreenshot] = useState<string | null>(null);
  const [detailRefreshCounter, setDetailRefreshCounter] = useState(0);
  const marketplaceGenerationRef = useRef(0);
  const overviewGenerationRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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

  // Tell main which plugin is open so background auto-updates defer while viewing/editing.
  useEffect(() => {
    if (!installedPlugin) return;
    const report = (err: unknown) => console.error(`[ControlCenterPlugins] inspector update failed: ${errorText(err)}`);
    void api.setInspectedPluginId(installedPlugin.id).catch(report);
    return () => {
      void api.setInspectedPluginId(null).catch(report);
    };
  }, [api, installedPlugin?.id]);

  // Fetch Marketplace detail for uninstalled plugins and catalog-installed plugins.
  const shouldFetchMarketplace = !installedPlugin || installedPlugin.source === "catalog";
  useEffect(() => {
    if (!shouldFetchMarketplace) {
      setMarketplaceDetail(null);
      setLoadingMarketplace(false);
      setMarketplaceError(null);
      return;
    }
    const generation = ++marketplaceGenerationRef.current;
    if (!installedPlugin) {
      setLoadingMarketplace(true);
    }
    setMarketplaceError(null);
    void api.getMarketplacePlugin(pluginId)
      .then((detail) => {
        if (generation !== marketplaceGenerationRef.current) return;
        setMarketplaceDetail(detail);
        setLoadingMarketplace(false);
      })
      .catch((err: unknown) => {
        if (generation !== marketplaceGenerationRef.current) return;
        setLoadingMarketplace(false);
        if (!installedPlugin) {
          setMarketplaceError(err instanceof Error ? err.message : t("marketplace.error.detail"));
        }
      });
    return () => {
      marketplaceGenerationRef.current += 1;
    };
  }, [api, pluginId, shouldFetchMarketplace, installedPlugin?.id, detailRefreshCounter, locale, t]);

  // Load and live-subscribe to declarative Overview blocks.
  const canLoadOverview = Boolean(installedPlugin && installedPlugin.enabled && health === "on" && api.getPluginOverview);
  const refreshOverview = useCallback(async () => {
    if (!installedPlugin || !canLoadOverview || !api.getPluginOverview) {
      setOverview(null);
      return;
    }
    const generation = ++overviewGenerationRef.current;
    try {
      const next = await api.getPluginOverview(installedPlugin.id);
      if (generation === overviewGenerationRef.current) {
        setOverview(next);
      }
    } catch {
      // Best-effort overview refresh.
    }
  }, [api, installedPlugin?.id, canLoadOverview]);

  useEffect(() => {
    if (!canLoadOverview) {
      setOverview(null);
      return;
    }
    void refreshOverview();
  }, [canLoadOverview, refreshOverview, installedPlugin?.version, installedPlugin?.enabled]);

  useEffect(() => {
    if (!canLoadOverview || !installedPlugin || !api.onPluginOverviewChanged) return;
    return api.onPluginOverviewChanged((changedId) => {
      if (changedId === installedPlugin.id) {
        void refreshOverview();
      }
    });
  }, [api, canLoadOverview, installedPlugin?.id, refreshOverview]);

  // Inspector polling when viewing the Details tab (or when expanded).
  const showInspector = Boolean(installedPlugin && api.getPluginInspector);
  const refreshInspector = useCallback(async () => {
    if (!installedPlugin || !api.getPluginInspector) return;
    try {
      const next = await api.getPluginInspector(installedPlugin.id);
      setInspectorState(next);
    } catch {
      // Inspector fetch is best effort while open.
    }
  }, [api, installedPlugin?.id]);

  useEffect(() => {
    if (!showInspector || !inspectorOpen || tab !== "details") return;
    void refreshInspector();
    const timer = window.setInterval(() => {
      void refreshInspector();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [showInspector, inspectorOpen, tab, refreshInspector, installedPlugin?.version, installedPlugin?.brokenReason, installedPlugin?.lastReloadError]);

  const displayName = installedPlugin
    ? pluginName(installedPlugin)
    : marketplaceDetail?.name ?? pluginId;
  const displayDescription = installedPlugin
    ? pluginDescription(installedPlugin, t)
    : marketplaceDetail?.description ?? "";
  const effectiveReadme = installedPlugin?.readme || marketplaceDetail?.readme || "";
  const statusReason = installedPlugin?.brokenReason || installedPlugin?.catalogStatusReason;
  const backLabel = origin === "browse" ? t("cc.plugins.detail.backBrowse") : t("cc.plugins.detail.back");

  const categoryLabel = (id: string) => {
    const normalized = id.trim().toLowerCase();
    const map: Record<string, string> = {
      productivity: t("marketplace.category.productivity"),
      wellness: t("marketplace.category.wellness"),
      companion: t("marketplace.category.companion"),
      tools: t("marketplace.category.tools"),
      extension: t("marketplace.category.extension"),
      theme: t("marketplace.category.theme"),
      utility: t("marketplace.category.utility"),
    };
    return map[normalized] ?? id;
  };

  async function pickSound(key: string) {
    if (!installedPlugin) return;
    try {
      onError("");
      const result = await api.pickPluginConfigSound(installedPlugin.id);
      if (!result.ok) {
        onError(result.error);
        return;
      }
      if (!result.sound.id) return;
      setConfigEdits((current) => ({ ...current, [key]: result.sound }));
      onMessage(t("plugins.toast.soundImported"));
    } catch (err) {
      onError(errorText(err));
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
      await refreshOverview();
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

  async function handleOverviewAction(actionId: string) {
    if (!installedPlugin || !api.executePluginOverviewAction || overviewBusy || isBusy) return;
    setOverviewBusy(true);
    onError("");
    try {
      const result = await api.executePluginOverviewAction(installedPlugin.id, actionId);
      if (!mountedRef.current) return;
      setOverview(result.overview);
      applyResult({ ok: result.ok, snapshot: result.snapshot, ...(result.ok ? {} : { error: result.error }) } as PluginServiceResult);
    } catch (err) {
      if (mountedRef.current) onError(errorText(err));
    } finally {
      if (mountedRef.current) setOverviewBusy(false);
    }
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
        void refreshInspector();
        void refreshOverview();
      }
    });
  }

  const updateAvailable = Boolean(
    installedPlugin && (
      installedPlugin.update?.pendingApproval ||
      installedPlugin.update?.availableVersion ||
      (marketplaceDetail && installedPlugin.source === "catalog" && isMarketplaceVersionNewer(marketplaceDetail.version, installedPlugin.version))
    ),
  );

  return (
    <div className="cc-page cc-plugin-detail-page" role="region" aria-label={displayName}>
      <button type="button" className="cc-back" onClick={onBack}>
        <IconChevronLeft aria-hidden="true" />
        {backLabel}
      </button>

      {!installedPlugin && loadingMarketplace ? (
        <div className="cc-empty cc-empty-large">
          <span>{t("marketplace.loadingDetail")}</span>
        </div>
      ) : !installedPlugin && marketplaceError ? (
        <div className="cc-empty cc-empty-large">
          <strong>{marketplaceError}</strong>
          <Button variant="secondary" size="compact" onClick={() => setDetailRefreshCounter((c) => c + 1)}>
            {t("marketplace.retry")}
          </Button>
        </div>
      ) : (
        <>
          <header className="cc-plugin-detail-head">
            <div className="cc-plugin-detail-identity">
              {installedPlugin ? (
                <PluginIconTile plugin={installedPlugin} size="large" />
              ) : (
                <MarketplaceHeroIcon url={marketplaceDetail?.iconUrl ?? null} />
              )}
              <div className="cc-plugin-detail-title">
                <h1>{displayName}</h1>
                {displayDescription && <p>{displayDescription}</p>}
                <span className="cc-badges">
                  {installedPlugin ? (
                    <>
                      <span className="cc-badge">{t("cc.plugins.detail.version", { version: installedPlugin.version })}</span>
                      <span className="cc-badge">{pluginSourceLabel(installedPlugin, t)}</span>
                      {installedPlugin.localOverride && (
                        <span className="cc-badge">{t("cc.plugins.badge.localOverride")}</span>
                      )}
                      {installedPlugin.catalogDeprecated && (
                        <span className="cc-badge cc-badge-danger">{t("plugins.badge.deprecated")}</span>
                      )}
                    </>
                  ) : marketplaceDetail ? (
                    <>
                      <span className="cc-badge">{t("cc.plugins.detail.version", { version: marketplaceDetail.version })}</span>
                      <span className="cc-badge">{t("marketplace.by", { name: marketplaceDetail.publisher.displayName })}</span>
                      {marketplaceDetail.publisher.publisherType === "official" && (
                        <span className="cc-badge cc-badge-accent">
                          <IconRosetteDiscountCheck aria-hidden="true" />
                          {t("marketplace.official")}
                        </span>
                      )}
                    </>
                  ) : null}
                </span>
              </div>
            </div>

            <div className="cc-plugin-detail-head-actions">
              {installedPlugin ? (
                <>
                  {updateAvailable && installedPlugin.source === "catalog" && (
                    <Button
                      variant="primary"
                      size="compact"
                      icon={<IconRefresh />}
                      disabled={isBusy}
                      onClick={() => void onUpdate(installedPlugin)}
                    >
                      {installedPlugin.update?.pendingApproval
                        ? t("cc.plugins.detail.approveUpdate")
                        : t("marketplace.update")}
                    </Button>
                  )}
                  <div className="cc-plugin-detail-toggle">
                    <span className="cc-plugin-detail-toggle-label">
                      {installedPlugin.enabled ? t("plugins.inspector.enabled") : t("plugins.inspector.disabled")}
                    </span>
                    <Switch
                      checked={installedPlugin.enabled}
                      label={t(installedPlugin.enabled ? "cc.plugins.row.turnOff" : "cc.plugins.row.turnOn", { name: displayName })}
                      disabled={isBusy || !pluginCanToggle(installedPlugin)}
                      onChange={(enabled) => void run(t("plugins.busy.saving"), async () => {
                        applyResult(
                          await api.setPluginEnabled(installedPlugin.id, enabled),
                          enabled ? t("plugins.toast.pluginEnabled") : t("plugins.toast.pluginDisabled"),
                        );
                      })}
                    />
                  </div>
                </>
              ) : marketplaceDetail ? (
                teamManaged ? (
                  <span className="cc-market-state">{t("marketplace.teamManaged")}</span>
                ) : (
                  <Button
                    variant="primary"
                    size="compact"
                    icon={<IconDownload />}
                    disabled={isBusy}
                    onClick={() => void onInstall(marketplaceDetail.id)}
                  >
                    {isBusy ? t("marketplace.installing") : t("marketplace.installCompatible")}
                  </Button>
                )
              ) : null}
            </div>
          </header>

          {error && <PageNotice tone="error" onDismiss={onDismissError}>{error}</PageNotice>}
          {message && <PageNotice tone="success">{message}</PageNotice>}

          {installedPlugin?.lastReloadError && (
            <div className="cc-notice is-error">
              <IconAlertTriangle aria-hidden="true" />
              <span>{installedPlugin.lastReloadError}</span>
            </div>
          )}

          {installedPlugin && health !== "on" && health !== "off" && statusReason && (
            <div className={`cc-notice ${health === "broken" ? "is-error" : "is-warning"}`}>
              <IconAlertTriangle aria-hidden="true" />
              <span>{statusReason}</span>
            </div>
          )}

          {installedPlugin?.update?.pendingApproval && (
            <div className="cc-plugin-pending-update">
              <div className="cc-plugin-pending-update-head">
                <IconShieldExclamation aria-hidden="true" />
                <strong>
                  {t("cc.plugins.detail.pendingUpdateTitle", { version: installedPlugin.update.pendingApproval.version })}
                </strong>
              </div>
              <p>{t("cc.plugins.detail.pendingUpdateBody")}</p>
              {installedPlugin.update.pendingApproval.addedPermissions.length > 0 && (
                <div className="cc-plugin-pending-update-group">
                  <strong>{t("cc.plugins.detail.addedPermissions")}</strong>
                  <div className="cc-chip-row">
                    {installedPlugin.update.pendingApproval.addedPermissions.map((permission) => {
                      const sensitive = sensitivePermissions.has(permission);
                      return (
                        <span key={permission} className={`cc-chip-static ${sensitive ? "sensitive" : ""}`}>
                          {sensitive && <IconShieldExclamation aria-hidden="true" />}
                          {permissionLabel(permission, t)}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
              {installedPlugin.update.pendingApproval.addedNetworkHosts.length > 0 && (
                <div className="cc-plugin-pending-update-group">
                  <strong>{t("cc.plugins.detail.addedHosts")}</strong>
                  <div className="cc-chip-row">
                    {installedPlugin.update.pendingApproval.addedNetworkHosts.map((host) => (
                      <span key={host} className="cc-chip-static sensitive">{host}</span>
                    ))}
                  </div>
                </div>
              )}
              {(installedPlugin.update.pendingApproval.addedAuthScopes?.length ?? 0) > 0 && (
                <div className="cc-plugin-pending-update-group">
                  <strong>{t("cc.plugins.detail.addedAuthScopes")}</strong>
                  <div className="cc-chip-row">
                    {installedPlugin.update.pendingApproval.addedAuthScopes!.map((scope) => (
                      <span key={scope} className="cc-chip-static sensitive">{scope}</span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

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

              {tab === "overview" && (
                <div className="cc-plugin-detail-stack">
                  {!installedPlugin.enabled && (
                    <div className="cc-ov-notice tone-neutral">
                      <div className="cc-ov-notice-main">
                        <div className="cc-ov-notice-copy">
                          <strong>{t("cc.plugins.detail.disabledTitle")}</strong>
                          <p>{t("cc.plugins.detail.disabledBody")}</p>
                        </div>
                      </div>
                    </div>
                  )}

                  {installedPlugin.enabled && health === "on" && overview && (
                    <PluginOverviewBlocks
                      overview={overview}
                      busy={isBusy || overviewBusy}
                      onOverviewAction={(actionId) => void handleOverviewAction(actionId)}
                      onRunCommand={handleCommandTrigger}
                    />
                  )}

                  {activeCommand?.form && (
                    <CommandForm
                      pluginId={installedPlugin.id}
                      title={activeCommand.title}
                      submitLabel={activeCommand.form.submitLabel || activeCommand.title}
                      fields={activeCommand.form.fields.map((field) => ({ id: field.id, field: commandFieldToConfigField(field) }))}
                      draft={materializeCommandDraft(activeCommand.form, commandDrafts[activeCommand.id])}
                      busy={isBusy}
                      onChange={(fieldId, value) => setCommandDrafts((current) => ({
                        ...current,
                        [activeCommand.id]: { ...(current[activeCommand.id] ?? {}), [fieldId]: value },
                      }))}
                      onSubmit={(draft) => runCommand(activeCommand.id, draft)}
                      onCancel={() => setActiveCommandId("")}
                    />
                  )}

                  {installedPlugin.enabled && health === "on" && !overview && installedPlugin.status?.text && (
                    <div className="cc-list">
                      <div className="cc-row">
                        <div className="cc-row-text">
                          <strong>{t("cc.plugins.detail.status")}</strong>
                          <small>{installedPlugin.status.text}</small>
                        </div>
                      </div>
                    </div>
                  )}

                  {installedPlugin.enabled && health === "on" && !!installedPlugin.commands?.length && (
                    overview ? (
                      <section className="cc-plugin-section">
                        <button
                          type="button"
                          className="cc-plugin-inspector-toggle"
                          aria-expanded={commandsOpen}
                          onClick={() => setCommandsOpen((open) => !open)}
                        >
                          <IconChevronRight className={`cc-plugin-inspector-chevron ${commandsOpen ? "is-open" : ""}`} aria-hidden="true" />
                          <h3>{t("cc.plugins.detail.allCommands")}</h3>
                        </button>
                        {commandsOpen && (
                          <div className="cc-list">
                            {installedPlugin.commands.map((command) => (
                              <div key={command.id} className="cc-row">
                                <div className="cc-row-text">
                                  <strong>{command.title}</strong>
                                  {command.description && <small>{command.description}</small>}
                                </div>
                                <Button
                                  variant="secondary"
                                  size="compact"
                                  icon={<IconPlayerPlay />}
                                  disabled={isBusy}
                                  onClick={() => handleCommandTrigger(command.id)}
                                >
                                  {t("cc.plugins.detail.run")}
                                </Button>
                              </div>
                            ))}
                          </div>
                        )}
                      </section>
                    ) : (
                      <section className="cc-plugin-section">
                        <h3>{t("plugins.inspector.commands")}</h3>
                        <div className="cc-list">
                          {installedPlugin.commands.map((command) => (
                            <div key={command.id} className="cc-row">
                              <div className="cc-row-text">
                                <strong>{command.title}</strong>
                                {command.description && <small>{command.description}</small>}
                              </div>
                              <Button
                                variant="secondary"
                                size="compact"
                                icon={<IconPlayerPlay />}
                                disabled={isBusy}
                                onClick={() => handleCommandTrigger(command.id)}
                              >
                                {t("cc.plugins.detail.run")}
                              </Button>
                            </div>
                          ))}
                        </div>
                      </section>
                    )
                  )}

                  {marketplaceDetail && marketplaceDetail.screenshots.length > 0 && (
                    <ScreenshotsSection
                      detail={marketplaceDetail}
                      selectedScreenshot={selectedScreenshot}
                      onSelect={setSelectedScreenshot}
                    />
                  )}

                  {effectiveReadme && (
                    <section className="cc-plugin-section cc-plugin-about-card">
                      <h3>{t("marketplace.about")}</h3>
                      <SafeMarkdown source={effectiveReadme} className="cc-market-text" />
                    </section>
                  )}
                </div>
              )}

              {tab === "settings" && (
                <div className="cc-plugin-detail-stack">
                  {!!installedPlugin.configErrors?.length && (
                    <div className="cc-notice is-error">
                      <IconAlertTriangle aria-hidden="true" />
                      <span>
                        <strong>{t("plugins.inspector.needsAttention")}</strong>
                        {installedPlugin.configErrors.map((configError, index) => (
                          <span key={index} className="cc-plugin-config-error">
                            {configError.message || configError.code || configError.path}
                          </span>
                        ))}
                      </span>
                    </div>
                  )}

                  {schemaEntries.length > 0 ? (
                    <section className="cc-plugin-section cc-ov-card">
                      <h3>{t("plugins.inspector.settings")}</h3>
                      <div className="cc-plugin-form">
                        {schemaEntries.map(([key, field]) => (
                          <ConfigFieldEditor
                            key={key}
                            pluginId={installedPlugin.id}
                            fieldKey={key}
                            field={field}
                            value={configDraft[key] ?? initialConfigValue(field)}
                            onChange={(value) => setConfigEdits((current) => ({ ...current, [key]: value }))}
                            onPickSound={() => pickSound(key)}
                            spritePreviews={installedPlugin.spritePreviews}
                          />
                        ))}
                      </div>
                      <div className="cc-plugin-save-row">
                        <Button
                          variant="primary"
                          size="compact"
                          icon={<IconDeviceFloppy />}
                          disabled={isBusy}
                          onClick={() => void run(t("plugins.busy.saving"), async () => {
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
                              await refreshOverview();
                            }
                          })}
                        >
                          {t("cc.plugins.detail.save")}
                        </Button>
                      </div>
                    </section>
                  ) : (
                    <div className="cc-ov-card cc-ov-empty">
                      <span>{t("cc.plugins.detail.noSettings")}</span>
                    </div>
                  )}

                  <section className="cc-plugin-section">
                    <PluginPresenterSetting
                      key={installedPlugin.id}
                      pluginId={installedPlugin.id}
                      api={api}
                      disabled={isBusy}
                      onStatusMessage={onMessage}
                      onErrorMessage={onError}
                    />
                  </section>
                </div>
              )}

              {tab === "details" && (
                <div className="cc-plugin-detail-stack">
                  <section className="cc-plugin-section">
                    <h3>{t("cc.plugins.detail.permissions")}</h3>
                    {installedPlugin.approvedPermissions.length === 0 ? (
                      <p className="cc-muted">{t("plugins.inspector.noPermissions")}</p>
                    ) : (
                      <div className="cc-chip-row">
                        {installedPlugin.approvedPermissions.map((permission) => {
                          const sensitive = sensitivePermissions.has(permission);
                          return (
                            <span key={permission} className={`cc-chip-static ${sensitive ? "sensitive" : ""}`}>
                              {sensitive && <IconShieldExclamation aria-hidden="true" />}
                              {permissionLabel(permission, t)}
                            </span>
                          );
                        })}
                      </div>
                    )}
                    {(installedPlugin.approvedAuthScopes?.length ?? 0) > 0 && (
                      <div className="cc-plugin-pending-update-group">
                        <strong>{t("cc.plugins.detail.authScopes")}</strong>
                        <div className="cc-chip-row">
                          {installedPlugin.approvedAuthScopes!.map((scope) => (
                            <span key={scope} className="cc-chip-static">{scope}</span>
                          ))}
                        </div>
                      </div>
                    )}
                  </section>

                  {installedPlugin.source === "local" && installedPlugin.sourcePath && (
                    <div className="cc-list">
                      <div className="cc-row">
                        <div className="cc-row-text">
                          <strong>{t("plugins.inspector.sourceFolder")}</strong>
                          <code className="cc-plugin-path">{installedPlugin.sourcePath}</code>
                        </div>
                        {api.revealPluginFolder && (
                          <Button
                            variant="secondary"
                            size="compact"
                            icon={<IconFolderOpen />}
                            disabled={isBusy}
                            onClick={() => {
                              void api.revealPluginFolder!(installedPlugin.id).catch((err: unknown) => onError(errorText(err)));
                            }}
                          >
                            {t("cc.plugins.detail.revealFolder")}
                          </Button>
                        )}
                      </div>
                    </div>
                  )}

                  {marketplaceDetail && (
                    <>
                      <MarketplaceFactsGrid detail={marketplaceDetail} categoryLabel={categoryLabel} />
                      {marketplaceDetail.changelog && (
                        <section className="cc-plugin-section">
                          <h3>{t("marketplace.changelog")}</h3>
                          <SafeMarkdown source={marketplaceDetail.changelog} className="cc-market-text" />
                        </section>
                      )}
                      {marketplaceDetail.releases.length > 0 && (
                        <MarketplaceReleasesSection detail={marketplaceDetail} />
                      )}
                    </>
                  )}

                  {showInspector && (
                    <section className="cc-plugin-section cc-plugin-inspector">
                      <div className="cc-plugin-inspector-head">
                        <button
                          type="button"
                          className="cc-plugin-inspector-toggle"
                          aria-expanded={inspectorOpen}
                          onClick={() => setInspectorOpen((open) => !open)}
                        >
                          <IconChevronRight className={`cc-plugin-inspector-chevron ${inspectorOpen ? "is-open" : ""}`} aria-hidden="true" />
                          <h3>{t("cc.plugins.detail.inspector")}</h3>
                        </button>
                        <div className="cc-actions">
                          <Button variant="secondary" size="compact" disabled={isBusy} onClick={() => void refreshInspector()}>
                            {t("cc.plugins.detail.inspectorRefresh")}
                          </Button>
                          {api.resetPluginData && (
                            <Button variant="secondary" size="compact" disabled={isBusy} onClick={confirmResetData}>
                              {t("cc.plugins.detail.resetData")}
                            </Button>
                          )}
                        </div>
                      </div>
                      {inspectorOpen && (
                        <div className="cc-plugin-inspector-body">
                          {inspectorState && (
                            <p className="cc-plugin-inspector-summary">
                              {t("cc.plugins.detail.inspectorSummary", {
                                schedules: inspectorState.schedules.length,
                                commands: inspectorState.commands.length,
                                capabilities: inspectorState.assistantCapabilities?.length ?? 0,
                                bubbles: inspectorState.activeBubbles,
                                panels: inspectorState.activePanels,
                                listeners: inspectorState.eventSubscriptions,
                              })}
                            </p>
                          )}
                          {inspectorState?.assistantCapabilities && inspectorState.assistantCapabilities.length > 0 && (
                            <div className="cc-plugin-inspector-capabilities">
                              <span className="cc-plugin-inspector-capabilities-title">
                                {t("cc.plugins.detail.inspectorCapabilities")}
                              </span>
                              <ul className="cc-plugin-inspector-capabilities-list">
                                {inspectorState.assistantCapabilities.map((capability) => (
                                  <li key={capability.id} className="cc-plugin-inspector-capability">
                                    <code>{capability.id}</code>
                                    <span>{capability.label ?? capability.description}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {inspectorState?.lastError && (
                            <div className="cc-notice is-error">
                              <IconAlertTriangle aria-hidden="true" />
                              <span>
                                <strong>{t("cc.plugins.detail.inspectorLastError")}: </strong>
                                {inspectorState.lastError}
                              </span>
                            </div>
                          )}
                          <div className="cc-plugin-logs" role="log" aria-live="polite">
                            {inspectorState && inspectorState.logs.length > 0 ? (
                              inspectorState.logs.slice(-80).map((entry) => (
                                <div key={entry.seq} className={`cc-plugin-log-line is-${entry.level}`}>
                                  <span className="cc-plugin-log-time">{formatInspectorTime(entry.timestamp)}</span>
                                  <span className="cc-plugin-log-level">{entry.level}</span>
                                  <span className="cc-plugin-log-msg">{entry.message}</span>
                                </div>
                              ))
                            ) : (
                              <span className="cc-muted">{t("cc.plugins.detail.inspectorEmpty")}</span>
                            )}
                          </div>
                        </div>
                      )}
                    </section>
                  )}

                  <section className="cc-plugin-detail-foot">
                    {installedPlugin.source === "local" && installedPlugin.sourcePath ? (
                      <Button
                        variant="secondary"
                        size="compact"
                        icon={<IconRotateClockwise />}
                        disabled={isBusy}
                        onClick={() => void run(t("plugins.busy.refreshingSource"), async () => {
                          applyResult(await api.refreshLocalPlugin(installedPlugin.id), t("cc.plugins.toast.localReloaded"));
                          void refreshInspector();
                          void refreshOverview();
                        })}
                      >
                        {t("cc.plugins.detail.refreshFolder")}
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="compact"
                        icon={<IconRotateClockwise />}
                        disabled={isBusy}
                        onClick={() => void run(t("plugins.busy.reloading"), async () => {
                          applyResult(await api.reloadPlugin(installedPlugin.id), t("plugins.toast.pluginReloaded"));
                          void refreshOverview();
                        })}
                      >
                        {t("plugins.inspector.reload")}
                      </Button>
                    )}

                    {installedPlugin.source === "catalog" && (
                      <Button
                        variant={installedPlugin.update?.pendingApproval ? "primary" : "secondary"}
                        size="compact"
                        icon={<IconRefresh />}
                        disabled={isBusy}
                        onClick={() => void onUpdate(installedPlugin)}
                      >
                        {installedPlugin.update?.pendingApproval
                          ? t("cc.plugins.detail.approveUpdate")
                          : t("cc.plugins.detail.checkUpdate")}
                      </Button>
                    )}

                    {marketplaceDetail && (
                      <button
                        type="button"
                        className="cc-link-button"
                        onClick={() => onOpenExternal(`https://openpets.dev/plugins/${encodeURIComponent(marketplaceDetail.id)}`)}
                      >
                        {t("marketplace.projectLinks")}
                        <IconExternalLink aria-hidden="true" />
                      </button>
                    )}

                    <span className="cc-spacer" />

                    {installedPlugin.source === "local" && installedPlugin.localOverride && api.stopLocalOverride ? (
                      <Button variant="secondary" size="compact" disabled={isBusy} onClick={confirmStopLocalOverride}>
                        {t("cc.plugins.detail.stopLocalOverride")}
                      </Button>
                    ) : !installedPlugin.bundled ? (
                      <Button variant="danger" size="compact" icon={<IconTrash />} disabled={isBusy} onClick={confirmUninstall}>
                        {t("plugins.inspector.uninstall")}
                      </Button>
                    ) : null}
                  </section>
                </div>
              )}
            </>
          ) : marketplaceDetail ? (
            <div className="cc-plugin-detail-stack">
              <MarketplaceFactsGrid detail={marketplaceDetail} categoryLabel={categoryLabel} />

              {marketplaceDetail.screenshots.length > 0 && (
                <ScreenshotsSection
                  detail={marketplaceDetail}
                  selectedScreenshot={selectedScreenshot}
                  onSelect={setSelectedScreenshot}
                />
              )}

              {marketplaceDetail.permissions.length > 0 && (
                <section className="cc-plugin-section">
                  <h3>{t("cc.plugins.detail.permissions")}</h3>
                  <div className="cc-chip-row">
                    {marketplaceDetail.permissions.map((permission) => {
                      const sensitive = sensitivePermissions.has(permission);
                      return (
                        <span key={permission} className={`cc-chip-static ${sensitive ? "sensitive" : ""}`}>
                          {sensitive && <IconShieldExclamation aria-hidden="true" />}
                          {permissionLabel(permission, t)}
                        </span>
                      );
                    })}
                  </div>
                </section>
              )}

              {marketplaceDetail.readme && (
                <section className="cc-plugin-section cc-plugin-about-card">
                  <h3>{t("marketplace.about")}</h3>
                  <SafeMarkdown source={marketplaceDetail.readme} className="cc-market-text" />
                </section>
              )}

              {marketplaceDetail.changelog && (
                <section className="cc-plugin-section">
                  <h3>{t("marketplace.changelog")}</h3>
                  <SafeMarkdown source={marketplaceDetail.changelog} className="cc-market-text" />
                </section>
              )}

              {marketplaceDetail.releases.length > 0 && (
                <MarketplaceReleasesSection detail={marketplaceDetail} />
              )}

              <div className="cc-plugin-detail-foot">
                <button
                  type="button"
                  className="cc-link-button"
                  onClick={() => onOpenExternal(`https://openpets.dev/plugins/${encodeURIComponent(marketplaceDetail.id)}`)}
                >
                  {t("marketplace.projectLinks")}
                  <IconExternalLink aria-hidden="true" />
                </button>
                <span className="cc-spacer" />
                {teamManaged ? (
                  <span className="cc-market-state">{t("marketplace.teamManaged")}</span>
                ) : (
                  <Button
                    variant="primary"
                    size="compact"
                    icon={<IconDownload />}
                    disabled={isBusy}
                    onClick={() => void onInstall(marketplaceDetail.id)}
                  >
                    {isBusy ? t("marketplace.installing") : t("marketplace.installCompatible")}
                  </Button>
                )}
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

function MarketplaceFactsGrid({
  detail,
  categoryLabel,
}: {
  readonly detail: MarketplaceDetail;
  readonly categoryLabel: (id: string) => string;
}): React.ReactElement {
  const { t, locale } = useI18n();
  return (
    <div className="cc-market-facts">
      <div><small>{t("marketplace.category.label")}</small><strong>{categoryLabel(detail.category)}</strong></div>
      <div><small>{t("marketplace.downloads")}</small><strong>{detail.downloadCount.toLocaleString(locale)}</strong></div>
      <div>
        <small>{t("marketplace.rating")}</small>
        <strong>{detail.ratingAverage != null ? `${detail.ratingAverage.toFixed(1)} (${detail.ratingCount})` : t("marketplace.noRatings")}</strong>
      </div>
      <div><small>{t("marketplace.license")}</small><strong>{detail.license || t("marketplace.standard")}</strong></div>
    </div>
  );
}

function ScreenshotsSection({
  detail,
  selectedScreenshot,
  onSelect,
}: {
  readonly detail: MarketplaceDetail;
  readonly selectedScreenshot: string | null;
  readonly onSelect: (url: string | null) => void;
}): React.ReactElement {
  const { t } = useI18n();
  return (
    <section className="cc-plugin-section">
      <h3>{t("marketplace.screenshots")}</h3>
      <div className="cc-market-shots">
        {detail.screenshots.map((shot: string, index: number) => (
          <button
            type="button"
            key={shot}
            aria-label={t("marketplace.openScreenshot", { number: index + 1, name: detail.name })}
            onClick={() => onSelect(shot)}
          >
            <img src={shot} alt="" />
          </button>
        ))}
      </div>
      {selectedScreenshot && (
        <button
          type="button"
          className="cc-market-shot-large"
          aria-label={t("marketplace.closeScreenshot")}
          onClick={() => onSelect(null)}
        >
          <img src={selectedScreenshot} alt={t("marketplace.enlargedScreenshot")} />
        </button>
      )}
    </section>
  );
}

function MarketplaceReleasesSection({ detail }: { readonly detail: MarketplaceDetail }): React.ReactElement {
  const { t, locale } = useI18n();
  return (
    <section className="cc-plugin-section">
      <h3>{t("marketplace.approvedReleases")}</h3>
      <div className="cc-list">
        {detail.releases.map((release) => (
          <div key={release.releaseId} className="cc-row">
            <div className="cc-row-text">
              <strong>v{release.version}</strong>
              <small>{formatMarketplaceReleaseDate(release.createdAt, locale)}</small>
            </div>
            <span className="cc-chip-static active">
              <IconCheck aria-hidden="true" />
              {t("marketplace.approved")}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function MarketplaceHeroIcon({ url }: { readonly url: string | null }): React.ReactElement {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(url) && failedUrl !== url;
  return (
    <span className="cc-plugin-icon large" aria-hidden="true">
      {showImage && url ? (
        <img src={url} alt="" draggable={false} onError={() => setFailedUrl(url)} />
      ) : (
        <IconPuzzle />
      )}
    </span>
  );
}

function CommandForm({ pluginId, title, submitLabel, fields, draft, busy, onChange, onSubmit, onCancel }: {
  readonly pluginId: string;
  readonly title: string;
  readonly submitLabel: string;
  readonly fields: ReadonlyArray<{ readonly id: string; readonly field: ReturnType<typeof commandFieldToConfigField> }>;
  readonly draft: Record<string, unknown>;
  readonly busy: boolean;
  readonly onChange: (fieldId: string, value: unknown) => void;
  readonly onSubmit: (draft: Record<string, unknown>) => void;
  readonly onCancel: () => void;
}): React.ReactElement {
  const { t } = useI18n();
  return (
    <div className="cc-plugin-command-form">
      <strong>{title}</strong>
      <div className="cc-plugin-form">
        {fields.map(({ id, field }) => (
          <ConfigFieldEditor
            key={id}
            pluginId={pluginId}
            fieldKey={id}
            field={field}
            value={draft[id]}
            onChange={(value) => onChange(id, value)}
          />
        ))}
      </div>
      <div className="cc-actions">
        <Button variant="primary" size="compact" disabled={busy} onClick={() => onSubmit(draft)}>{submitLabel}</Button>
        <Button variant="secondary" size="compact" disabled={busy} onClick={onCancel}>{t("common.cancel")}</Button>
      </div>
    </div>
  );
}

function pluginSourceLabel(plugin: SafePluginRecord, t: (key: string) => string): string {
  if (plugin.source === "local") return t("plugins.badge.local");
  if (plugin.bundled) return t("plugins.badge.bundled");
  return t("cc.plugins.source.marketplace");
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function formatInspectorTime(timestamp: number): string {
  const date = new Date(timestamp);
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}
