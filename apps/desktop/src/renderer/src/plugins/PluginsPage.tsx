import React, { useEffect, useMemo, useRef, useState } from "react";
import { IconChevronRight, IconFolderOpen, IconRotateClockwise } from "@tabler/icons-react";

import type { CompanionSnapshot } from "../../../state/companion-state.js";
import type { MarketplaceDetail, MarketplacePage, MarketplaceQuery } from "../../../plugins/plugin-marketplace-types.js";
import { MarketplaceBrowser, type MarketplaceBrowseFilters } from "../components/MarketplaceBrowser.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n";
import { PageHeader, PageNotice, PageTabs, Switch } from "../shell/page-kit.js";
import { PluginDetailPage } from "./PluginDetailPage.js";
import {
  PluginIconTile,
  pluginCanToggle,
  pluginDescription,
  pluginHealth,
  pluginName,
} from "./plugin-display.js";
import type {
  PluginConfig,
  PluginConfigSoundPickResult,
  PluginInspectorState,
  PluginOverview,
  PluginOverviewActionResult,
  PluginServiceResult,
  PluginServiceSnapshot,
  SafePluginRecord,
} from "./plugin-types.js";
import { PluginPermissionsPanel } from "./PluginPermissionsPanel.js";
import "./plugins-page.css";

/** The slice of the Control Center bridge the Plugins page uses. */
export type PluginsPageApi = {
  getPluginsSnapshot(): Promise<PluginServiceSnapshot>;
  setInspectedPluginId(id: string | null): Promise<void>;
  onPluginsRefresh(callback: () => void): () => void;
  onPluginOverviewChanged?(callback: (pluginId: string) => void): () => void;
  setPluginEnabled(id: string, enabled: boolean): Promise<PluginServiceResult>;
  savePluginConfig(id: string, config: PluginConfig): Promise<PluginServiceResult>;
  pickPluginConfigSound(id: string): Promise<PluginConfigSoundPickResult>;
  reloadPlugin(id: string): Promise<PluginServiceResult>;
  refreshLocalPlugin(id: string): Promise<PluginServiceResult>;
  executePluginCommand(id: string, commandId: string, args?: Record<string, unknown>): Promise<PluginServiceResult>;
  getPluginOverview?(id: string): Promise<PluginOverview | null>;
  executePluginOverviewAction?(id: string, actionId: string): Promise<PluginOverviewActionResult>;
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
type SelectedPlugin = {
  readonly id: string;
  readonly origin: "installed" | "browse";
};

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

export type PluginsDeepLink = {
  readonly pluginId?: string;
  readonly tab?: "installed" | "browse";
  readonly seq: number;
};

/**
 * Plugins: installed plugins, Marketplace discovery, and global permissions.
 * Selecting any plugin (installed or from Browse) navigates to PluginDetailPage.
 */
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
}): React.ReactElement {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<PluginServiceSnapshot | null>(null);
  const [tab, setTab] = useState<PluginsTab>("installed");
  const [selected, setSelected] = useState<SelectedPlugin | null>(null);
  const [browseFilters, setBrowseFilters] = useState<MarketplaceBrowseFilters>({
    query: "",
    category: "",
    sort: "popular",
    offset: 0,
  });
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
      setSelected({ id: deepLink.pluginId, origin: "installed" });
    } else if (deepLink.pluginId) {
      setTab("browse");
      setSelected({ id: deepLink.pluginId, origin: "browse" });
    } else if (deepLink.tab === "browse" || deepLink.tab === "installed") {
      setTab(deepLink.tab);
      setSelected(null);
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
    setSelected((current) => {
      if (!current || current.origin === "browse") return current;
      return next.plugins.some((plugin) => plugin.id === current.id) ? current : null;
    });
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
  const selectedInstalled = selected ? (plugins.find((plugin) => plugin.id === selected.id) ?? null) : null;
  const selectedTeamManaged = Boolean(
    selected && snapshot?.plugins.some((plugin) => plugin.id === selected.id && plugin.source === "team"),
  );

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

  function openExternalMarketplace(value: string) {
    try {
      const pluginId = marketplacePluginIdFromUrl(value);
      void api.openMarketplacePage(pluginId).catch((err: unknown) => setError(errorText(err)));
    } catch (err) {
      setError(errorText(err));
    }
  }

  function chooseTab(next: PluginsTab) {
    tabChosen.current = true;
    setTab(next);
  }

  if (selected) {
    return (
      <PluginDetailPage
        key={selected.id}
        pluginId={selected.id}
        installedPlugin={selectedInstalled}
        teamManaged={selectedTeamManaged}
        origin={selected.origin}
        api={api}
        busy={busy}
        error={error}
        message={message}
        onDismissError={() => setError("")}
        run={run}
        applyResult={applyResult}
        onInstall={(id) => run(t("plugins.busy.installing"), () => installFromCatalog(id))}
        onUpdate={(plugin) => run(t("plugins.busy.updating"), () => updateFromCatalog(plugin))}
        onOpenExternal={openExternalMarketplace}
        onMessage={setMessage}
        onError={setError}
        onBack={() => {
          setError("");
          setSelected(null);
        }}
        onUninstalled={() => setSelected(null)}
      />
    );
  }

  const renderRows = (list: readonly SafePluginRecord[]) => (
    <div className="cc-list">
      {list.map((plugin) => (
        <PluginRow
          key={plugin.id}
          plugin={plugin}
          busy={!!busy}
          onOpen={() => setSelected({ id: plugin.id, origin: "installed" })}
          onToggle={(enabled) => setEnabled(plugin, enabled)}
          onReloadLocal={plugin.source === "local" && plugin.sourcePath ? () => reloadLocalRow(plugin) : undefined}
        />
      ))}
    </div>
  );

  return (
    <div className="cc-page cc-plugins-page">
      <PageHeader title={t("cc.plugins.title")} description={t("cc.plugins.description")} art="plugins" />

      {error && <PageNotice tone="error" onDismiss={() => setError("")}>{error}</PageNotice>}
      {message && <PageNotice tone="success">{message}</PageNotice>}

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
          filters={browseFilters}
          onFiltersChange={setBrowseFilters}
          onOpenPlugin={(id) => setSelected({ id, origin: "browse" })}
          onRequestPlugin={onRequestPlugin}
          onInstall={async (id) => {
            await run(t("plugins.busy.installing"), () => installFromCatalog(id));
          }}
          onUpdate={async (id) => {
            const plugin = snapshot?.plugins.find((item) => item.id === id);
            if (!plugin) throw new Error(t("cc.plugins.error.notInstalled"));
            await run(t("plugins.busy.updating"), () => updateFromCatalog(plugin));
          }}
          onOpenExternal={openExternalMarketplace}
        />
      )}

      {tab === "permissions" && <PluginPermissionsPanel />}
    </div>
  );
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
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
