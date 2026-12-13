import React, { useEffect, useMemo, useRef, useState } from "react";
import { IconAlertTriangle, IconChevronRight, IconDeviceFloppy, IconFolderOpen, IconPlayerPlay, IconRefresh, IconRotateClockwise, IconShieldExclamation, IconTrash, IconX } from "@tabler/icons-react";

import type { CompanionSnapshot } from "../../../companion-state.js";
import type { MarketplaceDetail, MarketplacePage, MarketplaceQuery } from "../../../plugin-marketplace-types.js";
import { MarketplaceBrowser } from "../components/MarketplaceBrowser.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n";
import { PageHeader, PageNotice, PageTabs, Switch } from "../shell/page-kit.js";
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
import type {
  PluginConfig,
  PluginConfigSoundPickResult,
  PluginInspectorState,
  PluginServiceResult,
  PluginServiceSnapshot,
  SafePluginRecord,
} from "./plugin-types.js";
import { PluginPermissionsPanel } from "./PluginPermissionsPanel.js";
import { PluginPresenterSetting } from "./PluginPresenterSetting.js";
import { SafeMarkdown } from "../components/SafeMarkdown.js";
import "./plugins-page.css";

/** The slice of the Control Center bridge the Plugins page uses. */
export type PluginsPageApi = {
  getPluginsSnapshot(): Promise<PluginServiceSnapshot>;
  setInspectedPluginId(id: string | null): Promise<void>;
  onPluginsRefresh(callback: () => void): () => void;
  setPluginEnabled(id: string, enabled: boolean): Promise<PluginServiceResult>;
  savePluginConfig(id: string, config: PluginConfig): Promise<PluginServiceResult>;
  pickPluginConfigSound(id: string): Promise<PluginConfigSoundPickResult>;
  reloadPlugin(id: string): Promise<PluginServiceResult>;
  refreshLocalPlugin(id: string): Promise<PluginServiceResult>;
  executePluginCommand(id: string, commandId: string, args?: Record<string, unknown>): Promise<PluginServiceResult>;
  loadLocalPlugin(): Promise<PluginServiceResult>;
  installCatalogPlugin(id: string): Promise<PluginServiceResult>;
  updateCatalogPlugin(id: string): Promise<PluginServiceResult>;
  uninstallPlugin(id: string): Promise<PluginServiceResult>;
  stopLocalOverride?(id: string): Promise<PluginServiceResult>;
  resetPluginData?(id: string): Promise<PluginServiceResult>;
  revealPluginFolder?(id: string): Promise<void>;
  getPluginInspector?(id: string): Promise<PluginInspectorState>;
  getMarketplacePlugins(query?: MarketplaceQuery): Promise<MarketplacePage>;
  getMarketplacePlugin(id: string): Promise<MarketplaceDetail>;
  openMarketplacePage(pluginId?: string): Promise<void>;
  getCompanions(): Promise<CompanionSnapshot>;
  getPetsState(): Promise<{ pets: { installed: readonly { id: string; broken?: boolean }[] } }>;
  setPluginPresenter(pluginId: string, id: string | null): Promise<CompanionSnapshot>;
};

type PluginsTab = "installed" | "browse" | "permissions";

const marketplacePagePattern = /^\/plugins\/([a-z0-9][a-z0-9._-]{1,62}[a-z0-9])$/;

/** Only openpets.dev plugin pages open from the marketplace; anything else is refused. */
function marketplacePluginIdFromUrl(value: string): string | undefined {
  const url = new URL(value);
  const match = marketplacePagePattern.exec(url.pathname);
  const clean = !url.username && !url.password && !url.search && !url.hash;
  if (url.origin !== "https://openpets.dev" || !clean || !match) {
    throw new Error("Only OpenPets marketplace pages can be opened here.");
  }
  return match[1] === "publish" ? undefined : match[1];
}

/**
 * Plugins: the installed plugins with their on/off switches, the marketplace
 * to find more, and the permissions every plugin shares. A plugin's settings,
 * commands and presenter open in a dialog from its row.
 */
export type PluginsDeepLink = {
  readonly pluginId?: string;
  readonly tab?: "installed" | "browse";
  readonly seq: number;
};

export function PluginsPage({
  api,
  deepLink,
  onDeepLinkHandled,
  onRequestPlugin,
}: {
  readonly api: PluginsPageApi;
  readonly deepLink?: PluginsDeepLink | null;
  readonly onDeepLinkHandled?: () => void;
  readonly onRequestPlugin?: () => void;
}) {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<PluginServiceSnapshot | null>(null);
  const [tab, setTab] = useState<PluginsTab>("installed");
  const [selectedId, setSelectedId] = useState("");
  const [requestedMarketplacePlugin, setRequestedMarketplacePlugin] = useState<{ readonly id: string; readonly seq: number } | null>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const tabChosen = useRef(false);
  const handledDeepLinkSeq = useRef(0);
  const onDeepLinkHandledRef = useRef(onDeepLinkHandled);
  onDeepLinkHandledRef.current = onDeepLinkHandled;

  useEffect(() => {
    if (!deepLink || !snapshot || deepLink.seq === handledDeepLinkSeq.current) {
      return;
    }
    handledDeepLinkSeq.current = deepLink.seq;
    tabChosen.current = true;
    const isInstalled = deepLink.pluginId
      ? snapshot.plugins.some((plugin) => plugin.id === deepLink.pluginId)
      : false;

    if (deepLink.pluginId && isInstalled && deepLink.tab !== "browse") {
      setTab("installed");
      setSelectedId(deepLink.pluginId);
      setRequestedMarketplacePlugin(null);
    } else if (deepLink.pluginId) {
      setTab("browse");
      setSelectedId("");
      setRequestedMarketplacePlugin({ id: deepLink.pluginId, seq: deepLink.seq });
    } else if (deepLink.tab === "browse" || deepLink.tab === "installed") {
      setTab(deepLink.tab);
      setSelectedId("");
      setRequestedMarketplacePlugin(null);
    }
    onDeepLinkHandledRef.current?.();
  }, [deepLink, snapshot]);

  async function load(clearError = true) {
    if (clearError) setError("");
    const next = await api.getPluginsSnapshot();
    setSnapshot(next);
    if (!tabChosen.current) {
      tabChosen.current = true;
      setTab(next.plugins.length > 0 ? "installed" : "browse");
    }
    setSelectedId((current) => (next.plugins.some((plugin) => plugin.id === current) ? current : ""));
  }

  useEffect(() => {
    void load().catch((err: unknown) => setError(errorText(err)));
  }, []);

  // Locale and catalog changes re-fetch translated records without moving the user.
  useEffect(() => api.onPluginsRefresh(() => {
    void load(false).catch((err: unknown) => setError(errorText(err)));
  }), []);

  useEffect(() => {
    if (!message) return;
    const timeout = window.setTimeout(() => setMessage(""), 2200);
    return () => window.clearTimeout(timeout);
  }, [message]);

  const plugins = useMemo(() => {
    const list = (snapshot?.plugins ?? []).filter((plugin) => plugin.source !== "team");
    return [...list].sort((left, right) => pluginName(left).localeCompare(pluginName(right)));
  }, [snapshot]);
  const activePlugins = plugins.filter((plugin) => pluginHealth(plugin) === "on");
  const otherPlugins = plugins.filter((plugin) => pluginHealth(plugin) !== "on");
  const selected = plugins.find((plugin) => plugin.id === selectedId) ?? null;

  async function run(label: string, task: () => Promise<void>) {
    try {
      setBusy(label);
      setError("");
      setMessage("");
      await task();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  }

  function applyResult(result: PluginServiceResult, success?: string): boolean {
    setSnapshot(result.snapshot);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    if (result.cancelled) {
      return false;
    }
    if (success) setMessage(success);
    return true;
  }

  function setEnabled(plugin: SafePluginRecord, enabled: boolean) {
    void run(t("plugins.busy.saving"), async () => {
      const result = await api.setPluginEnabled(plugin.id, enabled);
      applyResult(result, enabled ? t("plugins.toast.pluginEnabled") : t("plugins.toast.pluginDisabled"));
    });
  }

  async function installFromCatalog(id: string) {
    const result = await api.installCatalogPlugin(id);
    if (!applyResult(result)) return;
    const installed = result.snapshot.plugins.some((plugin) => plugin.id === id);
    await load(false);
    setMessage(installed ? t("plugins.toast.pluginInstalled") : t("plugins.toast.noPluginInstalled"));
  }

  async function updateFromCatalog(plugin: SafePluginRecord) {
    const previousVersion = plugin.version;
    const result = await api.updateCatalogPlugin(plugin.id);
    if (!result.ok) {
      setSnapshot(result.snapshot);
      if (/already up to date/i.test(result.error)) {
        setMessage(t("cc.plugins.toast.upToDate"));
        return;
      }
      setError(result.error);
      return;
    }
    setSnapshot(result.snapshot);
    const updated = result.snapshot.plugins.find((next) => next.id === plugin.id);
    await load(false);
    const changed = updated !== undefined && updated.version !== previousVersion;
    setMessage(changed ? t("plugins.toast.pluginUpdated") : t("plugins.toast.noPluginUpdate"));
  }

  function loadLocalFolder() {
    void run(t("plugins.busy.loading"), async () => {
      const beforeIds = new Set(plugins.map((plugin) => plugin.id));
      const result = await api.loadLocalPlugin();
      if (!applyResult(result) || !result.ok) return;
      if (result.pluginId) {
        const wasExisting = beforeIds.has(result.pluginId);
        setMessage(wasExisting ? t("cc.plugins.toast.localReloaded") : t("plugins.toast.localLoaded"));
        return;
      }
      const loaded = result.snapshot.plugins.find((plugin) => plugin.source === "local" && !beforeIds.has(plugin.id));
      setMessage(loaded ? t("plugins.toast.localLoaded") : t("plugins.toast.noLocalLoaded"));
    });
  }

  function reloadLocalRow(plugin: SafePluginRecord) {
    void run(t("plugins.busy.refreshingSource"), async () => {
      applyResult(await api.refreshLocalPlugin(plugin.id), t("cc.plugins.toast.localReloaded"));
    });
  }

  function chooseTab(next: PluginsTab) {
    tabChosen.current = true;
    setTab(next);
  }

  const renderRows = (list: readonly SafePluginRecord[]) => (
    <div className="cc-list">
      {list.map((plugin) => (
        <PluginRow
          key={plugin.id}
          plugin={plugin}
          busy={!!busy}
          onOpen={() => setSelectedId(plugin.id)}
          onToggle={(enabled) => setEnabled(plugin, enabled)}
          onReloadLocal={plugin.source === "local" && plugin.sourcePath ? () => reloadLocalRow(plugin) : undefined}
        />
      ))}
    </div>
  );

  return (
    <div className="cc-page cc-plugins-page">
      <PageHeader title={t("cc.plugins.title")} description={t("cc.plugins.description")} art="plugins" />

      {!selected && error && <PageNotice tone="error" onDismiss={() => setError("")}>{error}</PageNotice>}
      {!selected && message && <PageNotice tone="success">{message}</PageNotice>}

      <PageTabs
        label={t("cc.plugins.title")}
        value={tab}
        onChange={chooseTab}
        tabs={[
          { id: "installed", label: t("plugins.filter.installed"), count: snapshot ? plugins.length : undefined },
          { id: "browse", label: t("plugins.tab.browse") },
          { id: "permissions", label: t("cc.plugins.tab.permissions") },
        ]}
      />

      {tab === "installed" && (
        <>
          {snapshot && plugins.length === 0 ? (
            <div className="cc-empty cc-empty-large">
              <strong>{t("cc.plugins.empty.title")}</strong>
              <span>{t("cc.plugins.empty.body")}</span>
              <Button variant="primary" size="compact" onClick={() => chooseTab("browse")}>{t("cc.plugins.empty.action")}</Button>
            </div>
          ) : (
            <>
              {activePlugins.length > 0 && (
                <section className="cc-group">
                  <h2 className="cc-group-title">
                    {t("cc.plugins.group.on")}
                    <span className="cc-count">{activePlugins.length}</span>
                  </h2>
                  {renderRows(activePlugins)}
                </section>
              )}
              {otherPlugins.length > 0 && (
                <section className="cc-group">
                  <h2 className="cc-group-title">
                    {t("cc.plugins.group.off")}
                    <span className="cc-count">{otherPlugins.length}</span>
                  </h2>
                  {renderRows(otherPlugins)}
                </section>
              )}
            </>
          )}

          <div className="cc-plugin-developer">
            <span className="cc-muted">{t("cc.plugins.developer.hint")}</span>
            <button type="button" className="cc-link-button" disabled={!!busy} onClick={loadLocalFolder}>
              <IconFolderOpen aria-hidden="true" />
              {t("cc.plugins.developer.load")}
            </button>
          </div>
        </>
      )}

      {tab === "browse" && (
        <MarketplaceBrowser
          api={api}
          installed={snapshot?.plugins ?? []}
          requestedPlugin={requestedMarketplacePlugin}
          onRequestPlugin={onRequestPlugin}
          onInstall={async (id) => {
            await run(t("plugins.busy.installing"), () => installFromCatalog(id));
          }}
          onUpdate={async (id) => {
            const plugin = snapshot?.plugins.find((item) => item.id === id);
            if (!plugin) throw new Error(t("cc.plugins.error.notInstalled"));
            await run(t("plugins.busy.updating"), () => updateFromCatalog(plugin));
          }}
          onOpenExternal={(value) => {
            try {
              const pluginId = marketplacePluginIdFromUrl(value);
              void api.openMarketplacePage(pluginId).catch((err: unknown) => setError(errorText(err)));
            } catch (err) {
              setError(errorText(err));
            }
          }}
        />
      )}

      {tab === "permissions" && <PluginPermissionsPanel />}

      {selected && (
        <PluginDetailDialog
          key={selected.id}
          plugin={selected}
          api={api}
          busy={busy}
          error={error}
          message={message}
          onDismissError={() => setError("")}
          run={run}
          applyResult={applyResult}
          onUpdate={() => run(t("plugins.busy.updating"), () => updateFromCatalog(selected))}
          onMessage={setMessage}
          onError={setError}
          onClose={() => setSelectedId("")}
          onUninstalled={() => setSelectedId("")}
        />
      )}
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

/** A plugin row: the row opens the plugin; the switch turns it on or off. */
function PluginRow({ plugin, busy, onOpen, onToggle, onReloadLocal }: {
  readonly plugin: SafePluginRecord;
  readonly busy: boolean;
  readonly onOpen: () => void;
  readonly onToggle: (enabled: boolean) => void;
  readonly onReloadLocal?: () => void;
}) {
  const { t } = useI18n();
  const name = pluginName(plugin);
  const health = pluginHealth(plugin);

  return (
    <div className={`cc-row cc-plugin-row ${health === "on" ? "" : "is-off"}`}>
      <button type="button" className="cc-plugin-row-open" onClick={onOpen} aria-label={t("cc.plugins.row.open", { name })}>
        <PluginIconTile plugin={plugin} />
        <span className="cc-row-text">
          <span className="cc-plugin-row-title">
            <strong>{name}</strong>
            {plugin.source === "local" && (
              <span className="cc-badge">
                {plugin.localOverride ? t("cc.plugins.badge.localOverride") : t("plugins.badge.local")}
              </span>
            )}
            {plugin.update?.pendingApproval ? (
              <span className="cc-badge cc-badge-warning">{t("cc.plugins.badge.approvalNeeded")}</span>
            ) : plugin.update?.availableVersion ? (
              <span className="cc-badge cc-badge-accent">
                {t("cc.plugins.badge.updateAvailable", { version: plugin.update.availableVersion })}
              </span>
            ) : null}
          </span>
          {plugin.lastReloadError ? (
            <small className="cc-plugin-note danger">{plugin.lastReloadError}</small>
          ) : health === "broken" ? (
            <small className="cc-plugin-note danger">{plugin.brokenReason}</small>
          ) : health === "catalogDisabled" ? (
            <small className="cc-plugin-note warning">{plugin.catalogStatusReason || t("plugins.inspector.catalogDisabledNote")}</small>
          ) : (
            <small>{pluginDescription(plugin, t)}</small>
          )}
        </span>
        <IconChevronRight className="cc-plugin-row-chevron" aria-hidden="true" />
      </button>
      {onReloadLocal && (
        <button
          type="button"
          className="cc-icon-button cc-plugin-row-reload"
          disabled={busy}
          aria-label={t("cc.plugins.row.reloadLocal", { name })}
          title={t("cc.plugins.detail.refreshFolder")}
          onClick={onReloadLocal}
        >
          <IconRotateClockwise aria-hidden="true" />
        </button>
      )}
      <Switch
        checked={plugin.enabled}
        label={t(plugin.enabled ? "cc.plugins.row.turnOff" : "cc.plugins.row.turnOn", { name })}
        disabled={busy || !pluginCanToggle(plugin)}
        onChange={onToggle}
      />
    </div>
  );
}

type DetailProps = {
  readonly plugin: SafePluginRecord;
  readonly api: PluginsPageApi;
  readonly busy: string;
  readonly error: string;
  readonly message: string;
  readonly onDismissError: () => void;
  readonly run: (label: string, task: () => Promise<void>) => Promise<void>;
  readonly applyResult: (result: PluginServiceResult, success?: string) => boolean;
  readonly onUpdate: () => Promise<void>;
  readonly onMessage: (message: string) => void;
  readonly onError: (message: string) => void;
  readonly onClose: () => void;
  readonly onUninstalled: () => void;
};

/** One plugin: status, switch, permissions, settings, commands, presenter and maintenance. */
function PluginDetailDialog({
  plugin,
  api,
  busy,
  error,
  message,
  onDismissError,
  run,
  applyResult,
  onUpdate,
  onMessage,
  onError,
  onClose,
  onUninstalled,
}: DetailProps) {
  const { t } = useI18n();
  const name = pluginName(plugin);
  const titleId = `plugin-detail-${plugin.id}`;
  const isBusy = !!busy;
  const [configEdits, setConfigEdits] = useState<PluginConfig>({});
  const configDraft = materializeConfigDraft(plugin.configSchema, { ...plugin.effectiveConfig, ...configEdits });
  const [commandDrafts, setCommandDrafts] = useState<Record<string, Record<string, unknown>>>({});
  const [activeCommandId, setActiveCommandId] = useState("");
  const [inspectorOpen, setInspectorOpen] = useState(plugin.source === "local" || pluginHealth(plugin) === "broken");
  const [inspectorState, setInspectorState] = useState<PluginInspectorState | null>(null);
  const [guideOpen, setGuideOpen] = useState(true);
  const [remoteReadme, setRemoteReadme] = useState("");
  const effectiveReadme = plugin.readme || remoteReadme;
  const schemaEntries = Object.entries(plugin.configSchema ?? {});
  const activeCommand = plugin.commands?.find((command) => command.id === activeCommandId);
  const health = pluginHealth(plugin);
  const statusReason = plugin.brokenReason || plugin.catalogStatusReason;
  const showInspector = Boolean(api.getPluginInspector) && (plugin.source === "local" || health === "broken");

  useEffect(() => {
    const report = (error: unknown) => console.error(`[ControlCenterPlugins] inspector update failed: ${errorText(error)}`);
    void api.setInspectedPluginId(plugin.id).catch(report);
    return () => {
      void api.setInspectedPluginId(null).catch(report);
    };
  }, [api, plugin.id]);

  useEffect(() => {
    setRemoteReadme("");
    if (plugin.readme || plugin.source !== "catalog") return;
    let active = true;
    void api.getMarketplacePlugin(plugin.id)
      .then((detail) => {
        if (active && detail.readme) {
          setRemoteReadme(detail.readme);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api, plugin.id, plugin.readme, plugin.source]);

  async function refreshInspector() {
    if (!api.getPluginInspector) return;
    try {
      const next = await api.getPluginInspector(plugin.id);
      setInspectorState(next);
    } catch {
      // Inspector fetch is best effort while dialog is open.
    }
  }

  useEffect(() => {
    if (!showInspector || !inspectorOpen) return;
    void refreshInspector();
    const timer = window.setInterval(() => {
      void refreshInspector();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [api, plugin.id, showInspector, inspectorOpen, plugin.version, plugin.brokenReason, plugin.lastReloadError]);

  async function pickSound(key: string) {
    try {
      onError("");
      const result = await api.pickPluginConfigSound(plugin.id);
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
    void run(t("plugins.busy.running"), async () => {
      const ok = applyResult(await api.executePluginCommand(plugin.id, commandId, args), t("plugins.toast.commandRan"));
      if (ok && args) setActiveCommandId("");
    });
  }

  function confirmUninstall() {
    if (!window.confirm(t("plugins.inspector.uninstallConfirm", { name }))) return;
    void run(t("plugins.busy.uninstalling"), async () => {
      if (applyResult(await api.uninstallPlugin(plugin.id), t("plugins.toast.pluginUninstalled"))) onUninstalled();
    });
  }

  function confirmStopLocalOverride() {
    if (!api.stopLocalOverride) return;
    if (!window.confirm(t("cc.plugins.detail.stopLocalOverrideConfirm", { name }))) return;
    void run(t("plugins.busy.reloading"), async () => {
      applyResult(await api.stopLocalOverride!(plugin.id), t("cc.plugins.toast.overrideStopped"));
    });
  }

  function confirmResetData() {
    if (!api.resetPluginData) return;
    if (!window.confirm(t("cc.plugins.detail.resetDataConfirm", { name }))) return;
    void run(t("plugins.busy.saving"), async () => {
      if (applyResult(await api.resetPluginData!(plugin.id), t("cc.plugins.toast.dataReset"))) {
        setConfigEdits({});
        void refreshInspector();
      }
    });
  }

  return (
    <AccessibleDialog isOpen onClose={onClose} titleId={titleId} isBusy={isBusy} className="cc-dialog cc-plugin-dialog">
      <div className="cc-plugin-dialog-head">
        <PluginIconTile plugin={plugin} size="large" />
        <div className="cc-plugin-dialog-title">
          <h2 id={titleId}>{name}</h2>
          <p>{pluginDescription(plugin, t)}</p>
          <span className="cc-badges">
            <span className="cc-badge">{t("cc.plugins.detail.version", { version: plugin.version })}</span>
            <span className="cc-badge">{pluginSourceLabel(plugin, t)}</span>
            {plugin.catalogDeprecated && <span className="cc-badge cc-badge-danger">{t("plugins.badge.deprecated")}</span>}
          </span>
        </div>
        <button type="button" className="cc-icon-button" aria-label={t("plugins.inspector.closeAria")} onClick={onClose}>
          <IconX />
        </button>
      </div>

      <div className="cc-plugin-dialog-body">
        {error && <PageNotice tone="error" onDismiss={onDismissError}>{error}</PageNotice>}
        {message && <PageNotice tone="success">{message}</PageNotice>}
        {plugin.lastReloadError && (
          <div className="cc-notice is-error">
            <IconAlertTriangle aria-hidden="true" />
            <span>{plugin.lastReloadError}</span>
          </div>
        )}
        {health !== "on" && health !== "off" && statusReason && (
          <div className={`cc-notice ${health === "broken" ? "is-error" : "is-warning"}`}>
            <IconAlertTriangle aria-hidden="true" />
            <span>{statusReason}</span>
          </div>
        )}
        {plugin.update?.pendingApproval && (
          <div className="cc-plugin-pending-update">
            <div className="cc-plugin-pending-update-head">
              <IconShieldExclamation aria-hidden="true" />
              <strong>
                {t("cc.plugins.detail.pendingUpdateTitle", { version: plugin.update.pendingApproval.version })}
              </strong>
            </div>
            <p>{t("cc.plugins.detail.pendingUpdateBody")}</p>
            {plugin.update.pendingApproval.addedPermissions.length > 0 && (
              <div className="cc-plugin-pending-update-group">
                <strong>{t("cc.plugins.detail.addedPermissions")}</strong>
                <div className="cc-chip-row">
                  {plugin.update.pendingApproval.addedPermissions.map((permission) => {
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
            {plugin.update.pendingApproval.addedNetworkHosts.length > 0 && (
              <div className="cc-plugin-pending-update-group">
                <strong>{t("cc.plugins.detail.addedHosts")}</strong>
                <div className="cc-chip-row">
                  {plugin.update.pendingApproval.addedNetworkHosts.map((host) => (
                    <span key={host} className="cc-chip-static sensitive">{host}</span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="cc-list">
          <div className="cc-row">
            <div className="cc-row-text">
              <strong>{plugin.enabled ? t("plugins.inspector.enabled") : t("plugins.inspector.disabled")}</strong>
              <small>{plugin.status?.text || t("cc.plugins.detail.toggleHint")}</small>
            </div>
            <Switch
              checked={plugin.enabled}
              label={t(plugin.enabled ? "cc.plugins.row.turnOff" : "cc.plugins.row.turnOn", { name })}
              disabled={isBusy || !pluginCanToggle(plugin)}
              onChange={(enabled) => void run(t("plugins.busy.saving"), async () => {
                applyResult(await api.setPluginEnabled(plugin.id, enabled), enabled ? t("plugins.toast.pluginEnabled") : t("plugins.toast.pluginDisabled"));
              })}
            />
          </div>
          {plugin.source === "local" && plugin.sourcePath && (
            <div className="cc-row">
              <div className="cc-row-text">
                <strong>{t("plugins.inspector.sourceFolder")}</strong>
                <code className="cc-plugin-path">{plugin.sourcePath}</code>
              </div>
              {api.revealPluginFolder && (
                <Button
                  variant="secondary"
                  size="compact"
                  icon={<IconFolderOpen />}
                  disabled={isBusy}
                  onClick={() => {
                    void api.revealPluginFolder!(plugin.id).catch((err: unknown) => onError(errorText(err)));
                  }}
                >
                  {t("cc.plugins.detail.revealFolder")}
                </Button>
              )}
            </div>
          )}
        </div>

        {effectiveReadme && (
          <section className="cc-plugin-section">
            <button
              type="button"
              className="cc-plugin-inspector-toggle"
              aria-expanded={guideOpen}
              onClick={() => setGuideOpen((open) => !open)}
            >
              <IconChevronRight className={`cc-plugin-inspector-chevron ${guideOpen ? "is-open" : ""}`} aria-hidden="true" />
              <h3>{t("marketplace.about")}</h3>
            </button>
            {guideOpen && <SafeMarkdown source={effectiveReadme} className="cc-market-text" />}
          </section>
        )}

        <section className="cc-plugin-section">
          <h3>{t("cc.plugins.detail.permissions")}</h3>
          {plugin.approvedPermissions.length === 0 ? (
            <p className="cc-muted">{t("plugins.inspector.noPermissions")}</p>
          ) : (
            <div className="cc-chip-row">
              {plugin.approvedPermissions.map((permission) => {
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
        </section>

        {!!plugin.configErrors?.length && (
          <div className="cc-notice is-error">
            <IconAlertTriangle aria-hidden="true" />
            <span>
              <strong>{t("plugins.inspector.needsAttention")}</strong>
              {plugin.configErrors.map((configError, index) => (
                <span key={index} className="cc-plugin-config-error">{configError.message || configError.code || configError.path}</span>
              ))}
            </span>
          </div>
        )}

        {schemaEntries.length > 0 && (
          <section className="cc-plugin-section">
            <h3>{t("plugins.inspector.settings")}</h3>
            <div className="cc-plugin-form">
              {schemaEntries.map(([key, field]) => (
                <ConfigFieldEditor
                  key={key}
                  pluginId={plugin.id}
                  fieldKey={key}
                  field={field}
                  value={configDraft[key] ?? initialConfigValue(field)}
                  onChange={(value) => setConfigEdits((current) => ({ ...current, [key]: value }))}
                  onPickSound={() => pickSound(key)}
                  spritePreviews={plugin.spritePreviews}
                />
              ))}
            </div>
            <div>
              <Button
                variant="primary"
                size="compact"
                icon={<IconDeviceFloppy />}
                disabled={isBusy}
                onClick={() => void run(t("plugins.busy.saving"), async () => {
                  if (applyResult(await api.savePluginConfig(plugin.id, configDraft), t("plugins.toast.configSaved"))) {
                    setConfigEdits((current) => {
                      const remaining = { ...current };
                      for (const [key, savedValue] of Object.entries(configEdits)) {
                        if (Object.is(current[key], savedValue)) {
                          delete remaining[key];
                        }
                      }
                      return remaining;
                    });
                  }
                })}
              >
                {t("cc.plugins.detail.save")}
              </Button>
            </div>
          </section>
        )}

        {!!plugin.commands?.length && (
          <section className="cc-plugin-section">
            <h3>{t("plugins.inspector.commands")}</h3>
            <div className="cc-list">
              {plugin.commands.map((command) => (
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
                    onClick={() => {
                      if (command.form) {
                        setActiveCommandId((current) => (current === command.id ? "" : command.id));
                        return;
                      }
                      runCommand(command.id);
                    }}
                  >
                    {t("cc.plugins.detail.run")}
                  </Button>
                </div>
              ))}
            </div>
            {activeCommand?.form && (
              <CommandForm
                pluginId={plugin.id}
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
          </section>
        )}

        <section className="cc-plugin-section">
          <PluginPresenterSetting
            key={plugin.id}
            pluginId={plugin.id}
            api={api}
            disabled={isBusy}
            onStatusMessage={onMessage}
            onErrorMessage={onError}
          />
        </section>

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
      </div>

      <div className="cc-plugin-dialog-foot">
        {plugin.source === "local" && plugin.sourcePath ? (
          <Button
            variant="secondary"
            size="compact"
            icon={<IconRotateClockwise />}
            disabled={isBusy}
            onClick={() => void run(t("plugins.busy.refreshingSource"), async () => {
              applyResult(await api.refreshLocalPlugin(plugin.id), t("cc.plugins.toast.localReloaded"));
              void refreshInspector();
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
              applyResult(await api.reloadPlugin(plugin.id), t("plugins.toast.pluginReloaded"));
            })}
          >
            {t("plugins.inspector.reload")}
          </Button>
        )}
        {plugin.source === "catalog" && (
          <Button
            variant={plugin.update?.pendingApproval ? "primary" : "secondary"}
            size="compact"
            icon={<IconRefresh />}
            disabled={isBusy}
            onClick={() => void onUpdate()}
          >
            {plugin.update?.pendingApproval
              ? t("cc.plugins.detail.approveUpdate")
              : t("cc.plugins.detail.checkUpdate")}
          </Button>
        )}
        <span className="cc-spacer" />
        {plugin.source === "local" && plugin.localOverride && api.stopLocalOverride ? (
          <Button variant="secondary" size="compact" disabled={isBusy} onClick={confirmStopLocalOverride}>
            {t("cc.plugins.detail.stopLocalOverride")}
          </Button>
        ) : !plugin.bundled ? (
          <Button variant="danger" size="compact" icon={<IconTrash />} disabled={isBusy} onClick={confirmUninstall}>
            {t("plugins.inspector.uninstall")}
          </Button>
        ) : null}
      </div>
    </AccessibleDialog>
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
}) {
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
