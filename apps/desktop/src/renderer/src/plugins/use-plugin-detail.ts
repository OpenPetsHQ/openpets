import { useCallback, useEffect, useState } from "react";

import type { MarketplaceDetail } from "../../../plugins/plugin-marketplace-types.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";
import type { PluginsPageApi } from "./PluginsPage.js";
import { pluginHealth } from "./plugin-display.js";
import type {
  PluginInspectorState,
  PluginOverview,
  PluginServiceResult,
  SafePluginRecord,
} from "./plugin-types.js";

export function pluginErrorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Coordinates async lifecycle for PluginDetailPage: marks the inspected plugin
 * ID in main, fetches Marketplace metadata, loads and live-subscribes to
 * declarative Overview blocks, and polls Inspector state while open. All async
 * refreshes guard against unmounted views and stale request generations.
 */
export function usePluginDetail({
  pluginId,
  installedPlugin,
  inspectorTabActive,
  inspectorOpen,
  api,
  isBusy,
  applyResult,
  onError,
  t,
}: {
  readonly pluginId: string;
  readonly installedPlugin: SafePluginRecord | null;
  readonly inspectorTabActive: boolean;
  readonly inspectorOpen: boolean;
  readonly api: PluginsPageApi;
  readonly isBusy: boolean;
  readonly applyResult: (result: PluginServiceResult, success?: string) => boolean;
  readonly onError: (message: string) => void;
  readonly t: (key: string, vars?: Record<string, string | number>) => string;
}) {
  const [overview, setOverview] = useState<PluginOverview | null>(null);
  const [overviewBusy, setOverviewBusy] = useState(false);
  const [inspectorState, setInspectorState] = useState<PluginInspectorState | null>(null);
  const [marketplaceDetail, setMarketplaceDetail] = useState<MarketplaceDetail | null>(null);
  const [loadingMarketplace, setLoadingMarketplace] = useState(!installedPlugin);
  const [marketplaceError, setMarketplaceError] = useState<string | null>(null);
  const [detailRefreshCounter, setDetailRefreshCounter] = useState(0);

  const marketplaceRequests = useLatestRequest();
  const overviewRequests = useLatestRequest();
  const inspectorRequests = useLatestRequest();

  const installedId = installedPlugin?.id ?? null;
  const installedVersion = installedPlugin?.version;
  const installedEnabled = installedPlugin?.enabled;
  const installedBroken = installedPlugin?.brokenReason;
  const installedReloadError = installedPlugin?.lastReloadError;
  const canLoadOverview = Boolean(
    installedPlugin
    && installedPlugin.enabled
    && pluginHealth(installedPlugin) === "on"
    && api.getPluginOverview,
  );

  // Tell main which plugin is open so background auto-updates defer while viewing/editing.
  useEffect(() => {
    if (!installedId) return;
    const report = (err: unknown) => {
      console.error(`[ControlCenterPlugins] inspector update failed: ${pluginErrorText(err)}`);
    };
    void api.setInspectedPluginId(installedId).catch(report);
    return () => {
      void api.setInspectedPluginId(null).catch(report);
    };
  }, [api, installedId]);

  // Fetch Marketplace detail for uninstalled plugins and catalog-installed plugins.
  const shouldFetchMarketplace = !installedPlugin || installedPlugin.source === "catalog";
  useEffect(() => {
    if (!shouldFetchMarketplace) {
      marketplaceRequests.invalidate();
      setMarketplaceDetail(null);
      setLoadingMarketplace(false);
      setMarketplaceError(null);
      return;
    }
    const generation = marketplaceRequests.begin();
    if (!installedPlugin) {
      setLoadingMarketplace(true);
    }
    setMarketplaceError(null);
    void api.getMarketplacePlugin(pluginId)
      .then((detail) => {
        if (!marketplaceRequests.isCurrent(generation)) return;
        setMarketplaceDetail(detail);
        setLoadingMarketplace(false);
      })
      .catch((err: unknown) => {
        if (!marketplaceRequests.isCurrent(generation)) return;
        setLoadingMarketplace(false);
        if (!installedPlugin) {
          setMarketplaceError(err instanceof Error ? err.message : t("marketplace.error.detail"));
        }
      });
    return () => {
      marketplaceRequests.invalidate();
    };
  }, [api, pluginId, shouldFetchMarketplace, installedId, detailRefreshCounter, marketplaceRequests, t]);

  const refreshOverview = useCallback(async () => {
    if (!installedId || !canLoadOverview || !api.getPluginOverview) {
      overviewRequests.invalidate();
      if (overviewRequests.isMounted()) {
        setOverview(null);
      }
      return;
    }
    const generation = overviewRequests.begin();
    try {
      const next = await api.getPluginOverview(installedId);
      if (overviewRequests.isCurrent(generation)) {
        setOverview(next);
      }
    } catch {
      // Best-effort overview refresh.
    }
  }, [api, installedId, canLoadOverview, overviewRequests]);

  useEffect(() => {
    if (!canLoadOverview) {
      overviewRequests.invalidate();
      setOverview(null);
      return;
    }
    void refreshOverview();
  }, [canLoadOverview, refreshOverview, installedVersion, installedEnabled, overviewRequests]);

  useEffect(() => {
    if (!canLoadOverview || !installedId || !api.onPluginOverviewChanged) return;
    return api.onPluginOverviewChanged((changedId) => {
      if (changedId === installedId) {
        void refreshOverview();
      }
    });
  }, [api, canLoadOverview, installedId, refreshOverview]);

  const showInspector = Boolean(installedId && api.getPluginInspector);
  const refreshInspector = useCallback(async () => {
    if (!installedId || !api.getPluginInspector) return;
    const generation = inspectorRequests.begin();
    try {
      const next = await api.getPluginInspector(installedId);
      if (inspectorRequests.isCurrent(generation)) {
        setInspectorState(next);
      }
    } catch {
      // Inspector fetch is best effort while open.
    }
  }, [api, installedId, inspectorRequests]);

  useEffect(() => {
    if (!showInspector || !inspectorOpen || !inspectorTabActive) {
      inspectorRequests.invalidate();
      return;
    }
    void refreshInspector();
    const timer = window.setInterval(() => {
      void refreshInspector();
    }, 1500);
    return () => {
      inspectorRequests.invalidate();
      window.clearInterval(timer);
    };
  }, [showInspector, inspectorOpen, inspectorTabActive, refreshInspector, inspectorRequests, installedVersion, installedBroken, installedReloadError]);

  const handleOverviewAction = useCallback(async (actionId: string) => {
    if (!installedId || !api.executePluginOverviewAction || overviewBusy || isBusy) return;
    setOverviewBusy(true);
    onError("");
    try {
      const result = await api.executePluginOverviewAction(installedId, actionId);
      if (!overviewRequests.isMounted()) return;
      setOverview(result.overview);
      applyResult({
        ok: result.ok,
        snapshot: result.snapshot,
        ...(result.ok ? {} : { error: result.error }),
      } as PluginServiceResult);
    } catch (err) {
      if (overviewRequests.isMounted()) {
        onError(pluginErrorText(err));
      }
    } finally {
      if (overviewRequests.isMounted()) {
        setOverviewBusy(false);
      }
    }
  }, [installedId, api, overviewBusy, isBusy, onError, overviewRequests, applyResult]);

  const retryMarketplaceDetail = useCallback(() => {
    setDetailRefreshCounter((count) => count + 1);
  }, []);

  return {
    overview,
    overviewBusy,
    inspectorState,
    showInspector,
    marketplaceDetail,
    loadingMarketplace,
    marketplaceError,
    refreshOverview,
    refreshInspector,
    handleOverviewAction,
    retryMarketplaceDetail,
  };
}
