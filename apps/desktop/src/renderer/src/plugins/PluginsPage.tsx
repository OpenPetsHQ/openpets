import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  IconAdjustments,
  IconChevronRight,
  IconCompass,
  IconDots,
  IconExternalLink,
  IconFolderOpen,
  IconPuzzle,
  IconRotateClockwise,
  IconShieldCheck,
  IconTrash,
} from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import { MarketplaceBrowser, type MarketplaceBrowseFilters } from "../components/MarketplaceBrowser.js";
import { ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useAnchoredPopover } from "../hooks/useAnchoredPopover.js";
import { useTransientToast } from "../hooks/useTransientToast.js";
import { useI18n } from "../i18n";
import { IllustratedEmpty, PageHeader, PageNotice, PageTabs, SearchInput, Switch } from "../shell/page-kit.js";
import { PluginDetailPage } from "./PluginDetailPage.js";
import {
  PluginIconTile,
  pluginCanToggle,
  pluginDescription,
  pluginHealth,
  pluginName,
} from "./plugin-display.js";
import type {
  PluginServiceResult,
  PluginServiceSnapshot,
  SafePluginRecord,
} from "./plugin-types.js";
import { PluginPermissionsPanel } from "./PluginPermissionsPanel.js";
import "./plugins-page.css";

/** The slice of the Control Center bridge the Plugins page uses. */
export type PluginsPageApi = Pick<
  ControlCenterApi,
  | "getPluginsSnapshot"
  | "setInspectedPluginId"
  | "onPluginsRefresh"
  | "onPluginOverviewChanged"
  | "setPluginEnabled"
  | "savePluginConfig"
  | "pickPluginConfigSound"
  | "reloadPlugin"
  | "refreshLocalPlugin"
  | "executePluginCommand"
  | "getPluginOverview"
  | "executePluginOverviewAction"
  | "loadLocalPlugin"
  | "installCatalogPlugin"
  | "updateCatalogPlugin"
  | "uninstallPlugin"
  | "stopLocalOverride"
  | "resetPluginData"
  | "revealPluginFolder"
  | "getPluginInspector"
  | "getMarketplacePlugins"
  | "getMarketplacePlugin"
  | "openMarketplacePage"
  | "getCompanions"
  | "getPetsState"
  | "setPluginPresenter"
>;

type PluginsTab = "installed" | "browse" | "permissions";
type PluginGroupKey = "attention" | "active" | "off";
type SelectedPlugin = {
  readonly id: string;
  readonly origin: "installed" | "browse";
};

function pluginGroupFor(plugin: SafePluginRecord): PluginGroupKey {
  const health = pluginHealth(plugin);
  if (
    health === "broken"
    || health === "catalogDisabled"
    || Boolean(plugin.lastReloadError)
    || Boolean(plugin.update?.pendingApproval)
  ) {
    return "attention";
  }
  return health === "on" ? "active" : "off";
}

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
  const [installedQuery, setInstalledQuery] = useState("");
  const [pinnedGroups, setPinnedGroups] = useState<Readonly<Record<string, PluginGroupKey>>>({});
  const [uninstallTarget, setUninstallTarget] = useState<SafePluginRecord | null>(null);
  const [browseFilters, setBrowseFilters] = useState<MarketplaceBrowseFilters>({
    query: "",
    category: "",
    sort: "popular",
    offset: 0,
  });
  const [busy, setBusy] = useState("");
  const { toast: rawMessage, showToast: showMessage, clearToast: clearMessage } = useTransientToast(2200);
  const message = rawMessage ?? "";
  const setMessage = (next: string) => {
    if (next) showMessage(next);
    else clearMessage();
  };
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

  const plugins = useMemo(() => {
    const list = (snapshot?.plugins ?? []).filter((plugin) => plugin.source !== "team");
    return [...list].sort((left, right) => pluginName(left).localeCompare(pluginName(right)));
  }, [snapshot]);

  // Pin each plugin's group so toggling a row on/off never teleports it mid-interaction.
  // Re-bucket cleanly on tab switches, search filter changes, or plugin additions/removals.
  const pluginIdsKey = useMemo(() => plugins.map((plugin) => plugin.id).join("\0"), [plugins]);
  useEffect(() => {
    const next: Record<string, PluginGroupKey> = {};
    for (const plugin of plugins) {
      next[plugin.id] = pluginGroupFor(plugin);
    }
    setPinnedGroups(next);
  }, [tab, installedQuery, pluginIdsKey]);

  const filteredPlugins = useMemo(() => {
    const q = installedQuery.trim().toLowerCase();
    if (!q) return plugins;
    return plugins.filter((plugin) => (
      `${pluginName(plugin)} ${pluginDescription(plugin, t)} ${plugin.id}`.toLowerCase().includes(q)
    ));
  }, [plugins, installedQuery, t]);

  const groupOf = (plugin: SafePluginRecord): PluginGroupKey => pinnedGroups[plugin.id] ?? pluginGroupFor(plugin);
  const attentionPlugins = filteredPlugins.filter((plugin) => groupOf(plugin) === "attention");
  const activePlugins = filteredPlugins.filter((plugin) => groupOf(plugin) === "active");
  const offPlugins = filteredPlugins.filter((plugin) => groupOf(plugin) === "off");

  const attentionCount = useMemo(
    () => plugins.filter((plugin) => (
      pluginGroupFor(plugin) === "attention" || Boolean(plugin.update?.availableVersion)
    )).length,
    [plugins],
  );

  const activePermissionUsage = useMemo(() => {
    let dynamicSpeech = 0;
    let microphone = 0;
    for (const plugin of plugins) {
      if (!plugin.enabled) continue;
      if (
        plugin.approvedPermissions.includes("voice:speak")
        || plugin.approvedPermissions.includes("pet:speak:dynamic")
      ) {
        dynamicSpeech += 1;
      }
      if (plugin.approvedPermissions.includes("voice:listen")) {
        microphone += 1;
      }
    }
    return { dynamicSpeech, microphone };
  }, [plugins]);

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

  function reloadPluginRow(plugin: SafePluginRecord) {
    if (plugin.source === "local" && plugin.sourcePath) {
      void run(t("plugins.busy.refreshingSource"), async () => {
        applyResult(await api.refreshLocalPlugin(plugin.id), t("cc.plugins.toast.localReloaded"));
      });
      return;
    }
    void run(t("plugins.busy.reloading"), async () => {
      applyResult(await api.reloadPlugin(plugin.id), t("plugins.toast.pluginReloaded"));
    });
  }

  function confirmUninstallRow() {
    if (!uninstallTarget) return;
    const target = uninstallTarget;
    setUninstallTarget(null);
    void run(t("plugins.busy.uninstalling"), async () => {
      applyResult(await api.uninstallPlugin(target.id), t("plugins.toast.pluginUninstalled"));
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
          onReload={() => reloadPluginRow(plugin)}
          onUninstall={!plugin.bundled ? () => setUninstallTarget(plugin) : undefined}
        />
      ))}
    </div>
  );

  return (
    <div className="cc-page cc-plugins-page">
      <PageHeader title={t("cc.plugins.title")} description={t("cc.plugins.description")} art="plugins" />

      {error && <PageNotice tone="error" onDismiss={() => setError("")}>{error}</PageNotice>}
      {message && <PageNotice tone="success">{message}</PageNotice>}

      <div className={`cc-plugins-tabbar ${tab !== "browse" ? "is-bounded" : ""}`}>
        <PageTabs
          label={t("cc.plugins.title")}
          value={tab}
          onChange={chooseTab}
          tabs={[
            {
              id: "installed",
              label: t("plugins.filter.installed"),
              count: snapshot ? plugins.length : undefined,
              dot: attentionCount > 0,
              icon: <IconPuzzle size={14} />,
            },
            {
              id: "browse",
              label: t("plugins.tab.browse"),
              icon: <IconCompass size={14} />,
            },
            {
              id: "permissions",
              label: t("cc.plugins.tab.permissions"),
              icon: <IconShieldCheck size={14} />,
            },
          ]}
        />
        <span className="cc-spacer" />
        {tab === "installed" && plugins.length > 6 && (
          <div className="cc-plugins-quick-search">
            <SearchInput
              value={installedQuery}
              onChange={setInstalledQuery}
              placeholder={t("cc.plugins.installed.searchPlaceholder")}
              ariaLabel={t("cc.plugins.installed.searchPlaceholder")}
            />
          </div>
        )}
        {tab === "browse" && (
          <button
            type="button"
            className="cc-link-button"
            onClick={() => openExternalMarketplace("https://openpets.dev/plugins/publish")}
          >
            {t("cc.plugins.browse.publish")}
            <IconExternalLink aria-hidden="true" />
          </button>
        )}
      </div>

      {tab === "installed" && (
        <div className="cc-bounded cc-stack" role="tabpanel" aria-label={t("plugins.filter.installed")}>
          {!snapshot && !error ? (
            <div className="cc-list" aria-busy="true">
              {Array.from({ length: 4 }, (_, index) => (
                <div key={index} className="cc-row cc-plugin-skeleton-row" aria-hidden="true">
                  <span className="cc-skeleton cc-plugin-skel-icon" />
                  <div className="cc-row-text">
                    <span className="cc-skeleton cc-plugin-skel-title" />
                    <span className="cc-skeleton cc-plugin-skel-desc" />
                  </div>
                  <span className="cc-skeleton cc-plugin-skel-toggle" />
                </div>
              ))}
            </div>
          ) : snapshot && plugins.length === 0 ? (
            <IllustratedEmpty
              art="empty-plugins"
              title={t("cc.plugins.empty.title")}
              body={t("cc.plugins.empty.body")}
              actions={(
                <Button variant="primary" size="compact" onClick={() => chooseTab("browse")}>
                  {t("cc.plugins.empty.action")}
                </Button>
              )}
            />
          ) : filteredPlugins.length === 0 ? (
            <IllustratedEmpty
              art="empty-search"
              title={t("cc.plugins.installed.noMatchTitle", { query: installedQuery.trim() })}
              body={t("cc.plugins.installed.noMatchBody")}
              actions={(
                <Button variant="secondary" size="compact" onClick={() => setInstalledQuery("")}>
                  {t("common.clearSearch")}
                </Button>
              )}
            />
          ) : (
            <>
              {attentionPlugins.length > 0 && (
                <section className="cc-group">
                  <h2 className="cc-group-title">
                    {t("cc.plugins.group.attention")}
                    <span className="cc-count">{attentionPlugins.length}</span>
                  </h2>
                  {renderRows(attentionPlugins)}
                </section>
              )}
              {activePlugins.length > 0 && (
                <section className="cc-group">
                  <h2 className="cc-group-title">
                    {t("cc.plugins.group.on")}
                    <span className="cc-count">{activePlugins.length}</span>
                  </h2>
                  {renderRows(activePlugins)}
                </section>
              )}
              {offPlugins.length > 0 && (
                <section className="cc-group">
                  <h2 className="cc-group-title">
                    {t("cc.plugins.group.off")}
                    <span className="cc-count">{offPlugins.length}</span>
                  </h2>
                  {renderRows(offPlugins)}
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
        </div>
      )}

      {tab === "browse" && (
        <div role="tabpanel" aria-label={t("plugins.tab.browse")}>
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
          />
        </div>
      )}

      {tab === "permissions" && (
        <div className="cc-bounded" role="tabpanel" aria-label={t("cc.plugins.tab.permissions")}>
          <PluginPermissionsPanel
            activePermissionUsage={activePermissionUsage}
            onStatusMessage={setMessage}
            onErrorMessage={setError}
          />
        </div>
      )}

      <ConfirmDialog
        isOpen={uninstallTarget !== null}
        title={t("plugins.inspector.uninstall")}
        message={t("plugins.inspector.uninstallConfirm", {
          name: uninstallTarget ? pluginName(uninstallTarget) : "",
        })}
        confirmLabel={t("plugins.inspector.uninstall")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        busy={!!busy}
        onClose={() => setUninstallTarget(null)}
        onConfirm={confirmUninstallRow}
      />
    </div>
  );
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** A plugin row: the row opens the plugin; the switch toggles it; `···` holds secondary actions. */
function PluginRow({ plugin, busy, onOpen, onToggle, onReload, onUninstall }: {
  readonly plugin: SafePluginRecord;
  readonly busy: boolean;
  readonly onOpen: () => void;
  readonly onToggle: (enabled: boolean) => void;
  readonly onReload: () => void;
  readonly onUninstall?: () => void;
}) {
  const { t } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useAnchoredPopover({
    open: menuOpen,
    onClose: () => setMenuOpen(false),
    triggerRef,
    popoverRef,
    placement: "bottom-end",
    offset: 6,
  });

  const name = pluginName(plugin);
  const health = pluginHealth(plugin);
  const showDevBadge = plugin.source === "local" && (!plugin.bundled || plugin.localOverride);

  return (
    <div className={`cc-row cc-plugin-row ${health === "on" ? "" : "is-off"}`}>
      <button type="button" className="cc-plugin-row-open" onClick={onOpen} aria-label={t("cc.plugins.row.open", { name })}>
        <PluginIconTile plugin={plugin} />
        <span className="cc-row-text">
          <span className="cc-plugin-row-title">
            <strong>{name}</strong>
            {showDevBadge && (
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
            ) : health === "broken" ? (
              <span className="cc-badge cc-badge-danger">{t("pets.badge.broken")}</span>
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

      <Switch
        checked={plugin.enabled}
        label={t(plugin.enabled ? "cc.plugins.row.turnOff" : "cc.plugins.row.turnOn", { name })}
        disabled={busy || !pluginCanToggle(plugin)}
        onChange={onToggle}
      />

      <div className="cc-plugin-row-menu-wrap">
        <button
          ref={triggerRef}
          type="button"
          className={`cc-icon-button ${menuOpen ? "is-open" : ""}`}
          disabled={busy}
          aria-label={t("cc.feed.moreActions")}
          aria-expanded={menuOpen}
          title={t("cc.feed.moreActions")}
          onClick={() => setMenuOpen((prev) => !prev)}
        >
          <IconDots size={16} aria-hidden="true" />
        </button>

        <div
          ref={popoverRef}
          popover="manual"
          className="cc-popover-layer cc-plugin-menu-popover"
        >
          {menuOpen && (
            <div className="cc-popover-menu-list">
              <button
                type="button"
                className="cc-popover-menu-item"
                onClick={() => {
                  setMenuOpen(false);
                  onOpen();
                }}
              >
                <IconAdjustments size={14} aria-hidden="true" />
                <span>{t("cc.plugins.row.configure")}</span>
              </button>
              <button
                type="button"
                className="cc-popover-menu-item"
                onClick={() => {
                  setMenuOpen(false);
                  onReload();
                }}
              >
                <IconRotateClockwise size={14} aria-hidden="true" />
                <span>
                  {plugin.source === "local" && plugin.sourcePath
                    ? t("cc.plugins.detail.refreshFolder")
                    : t("plugins.inspector.reload")}
                </span>
              </button>
              {onUninstall && (
                <button
                  type="button"
                  className="cc-popover-menu-item is-danger"
                  onClick={() => {
                    setMenuOpen(false);
                    onUninstall();
                  }}
                >
                  <IconTrash size={14} aria-hidden="true" />
                  <span>{t("plugins.inspector.uninstall")}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
