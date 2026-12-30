import React, { useState, useEffect, useRef, useMemo } from "react";
import { IconCheck, IconChevronLeft, IconChevronRight, IconDownload, IconFilterOff, IconHeart, IconPuzzle, IconRefresh, IconRosetteDiscountCheck } from "@tabler/icons-react";
import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import { useI18n } from "../i18n.js";
import { IllustratedEmpty, PageNotice, SearchInput, Select } from "../shell/page-kit.js";
import { Button } from "./ui/Button.js";
import { LinkTile, LinkTiles } from "./ui/LinkTile.js";
import { PawMark, SkeletonGroup, SkeletonText } from "./ui/Loading.js";
import type { MarketplacePlugin, MarketplacePage } from "../../../plugins/plugin-marketplace-types.js";

export type MarketplaceBrowserApi = Pick<
  ControlCenterApi,
  "getMarketplacePlugins" | "getMarketplacePlugin"
>;

export type MarketplaceBrowseFilters = {
  readonly query: string;
  readonly category: string;
  readonly sort: "popular" | "newest" | "rating" | "name";
  readonly offset: number;
};

export type MarketplaceBrowserProps = {
  readonly installed: ReadonlyArray<{
    readonly id: string;
    readonly version: string;
    readonly bundled?: boolean;
    readonly source?: string;
    readonly enabled?: boolean;
  }>;
  readonly api: MarketplaceBrowserApi;
  readonly filters?: MarketplaceBrowseFilters;
  readonly onFiltersChange?: (next: MarketplaceBrowseFilters) => void;
  readonly onOpenPlugin: (id: string) => void;
  readonly onInstall: (id: string) => Promise<void>;
  readonly onUpdate: (id: string) => Promise<void>;
  readonly onRequestPlugin?: () => void;
};

export function MarketplaceBrowser({
  installed,
  api,
  filters,
  onFiltersChange,
  onOpenPlugin,
  onInstall,
  onUpdate,
  onRequestPlugin,
}: MarketplaceBrowserProps): React.ReactElement {
  const { t, locale } = useI18n();
  const categories = [
    { id: "", label: t("marketplace.category.all") },
    { id: "productivity", label: t("marketplace.category.productivity") },
    { id: "wellness", label: t("marketplace.category.wellness") },
    { id: "companion", label: t("marketplace.category.companion") },
    { id: "tools", label: t("marketplace.category.tools") },
  ];
  const sorts = [
    { id: "popular", label: t("marketplace.sort.popular") },
    { id: "newest", label: t("marketplace.sort.newest") },
    { id: "rating", label: t("marketplace.sort.rating") },
    { id: "name", label: t("marketplace.sort.name") },
  ];

  const [localFilters, setLocalFilters] = useState<MarketplaceBrowseFilters>({
    query: "",
    category: "",
    sort: "popular",
    offset: 0,
  });
  const activeFilters = filters ?? localFilters;
  const updateFilters = (patch: Partial<MarketplaceBrowseFilters>) => {
    const next = { ...activeFilters, ...patch };
    if (onFiltersChange) {
      onFiltersChange(next);
    } else {
      setLocalFilters(next);
    }
  };

  const { query, category: selectedCategory, sort: selectedSort, offset } = activeFilters;
  const [refreshCounter, setRefreshCounter] = useState(0);
  const limit = 24;

  const [pageData, setPageData] = useState<MarketplacePage | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [actionInProgress, setActionInProgress] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const fetchGenerationRef = useRef(0);

  const installedMap = useMemo(() => {
    const map = new Map<string, { version: string; bundled?: boolean; source?: string; enabled?: boolean }>();
    for (const item of installed) {
      map.set(item.id, { version: item.version, bundled: item.bundled, source: item.source, enabled: item.enabled });
    }
    return map;
  }, [installed]);

  // Fetch list of plugins
  useEffect(() => {
    const generation = ++fetchGenerationRef.current;
    setLoadingList(true);
    setListError(null);

    const timer = setTimeout(async () => {
      try {
        const result = await api.getMarketplacePlugins({
          q: query.trim() || undefined,
          category: selectedCategory || undefined,
          sort: selectedSort,
          offset,
          limit,
        });
        if (generation === fetchGenerationRef.current) {
          setPageData(result);
          setLoadingList(false);
        }
      } catch (err: unknown) {
        if (generation === fetchGenerationRef.current) {
          setListError(err instanceof Error ? err.message : t("marketplace.error.list"));
          setLoadingList(false);
        }
      }
    }, 200);

    return () => {
      clearTimeout(timer);
      fetchGenerationRef.current++;
    };
  }, [query, selectedCategory, selectedSort, offset, refreshCounter, api, limit, locale, t]);

  const handleAction = async (pluginId: string, isUpdate: boolean) => {
    setActionInProgress(pluginId);
    setActionError(null);
    try {
      if (isUpdate) {
        await onUpdate(pluginId);
      } else {
        await onInstall(pluginId);
      }
      setRefreshCounter((c) => c + 1);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : t("marketplace.error.action"));
    } finally {
      setActionInProgress(null);
    }
  };

  function installState(plugin: MarketplacePlugin): InstallState {
    const record = installedMap.get(plugin.id);
    if (!record) return { kind: "available" };
    if (record.source === "local") return { kind: "local" };
    if (record.source === "team") return { kind: "team" };
    if (isMarketplaceVersionNewer(plugin.version, record.version)) return { kind: "update" };
    if (record.bundled) return { kind: "bundled" };
    return { kind: "installed", version: record.version };
  }

  function renderAction(plugin: MarketplacePlugin) {
    const state = installState(plugin);
    const busy = actionInProgress === plugin.id;
    if (state.kind === "bundled") {
      return <span className="cc-market-state">{t("marketplace.appManaged")}</span>;
    }
    if (state.kind === "local") {
      return <span className="cc-market-state">{t("marketplace.localDev")}</span>;
    }
    if (state.kind === "team") {
      return <span className="cc-market-state">{t("marketplace.teamManaged")}</span>;
    }
    if (state.kind === "installed") {
      return (
        <span className="cc-market-state installed">
          <IconCheck aria-hidden="true" />
          {t("marketplace.installed")}
        </span>
      );
    }
    if (state.kind === "update") {
      return (
        <Button variant="secondary" size="compact" icon={<IconRefresh />} disabled={busy} onClick={() => void handleAction(plugin.id, true)}>
          {t(busy ? "marketplace.updating" : "marketplace.update")}
        </Button>
      );
    }
    return (
      <Button variant="secondary" size="compact" icon={<IconDownload />} disabled={busy} onClick={() => void handleAction(plugin.id, false)}>
        {t(busy ? "marketplace.installing" : "marketplace.install")}
      </Button>
    );
  }

  const hasActiveFilters = query.trim().length > 0 || selectedCategory !== "";

  return (
    <div className="cc-market">
      <div className="cc-market-toolbar">
        <SearchInput
          value={query}
          onChange={(next) => updateFilters({ query: next, offset: 0 })}
          placeholder={t("cc.plugins.browse.search")}
          ariaLabel={t("marketplace.search")}
        />
        <Select
          label={t("marketplace.category.label")}
          options={categories.map((category) => ({ value: category.id, label: category.label }))}
          value={selectedCategory}
          onChange={(category) => updateFilters({ category, offset: 0 })}
        />
        <Select
          label={t("marketplace.sort.label")}
          options={sorts.map((sort) => ({ value: sort.id, label: sort.label }))}
          value={selectedSort}
          onChange={(value) => updateFilters({ sort: value as "popular" | "newest" | "rating" | "name", offset: 0 })}
        />
      </div>

      {actionError && (
        <PageNotice tone="error" onDismiss={() => setActionError(null)}>
          <span>{actionError}</span>
        </PageNotice>
      )}

      {loadingList ? (
        <SkeletonGroup count={6} className="cc-market-grid" label={t("marketplace.loadingList")}>
          <div className="cc-market-card cc-loading-card" aria-hidden="true">
            <span className="cc-market-open">
              <span className="cc-market-head">
                <span className="cc-row-icon"><PawMark /></span>
                <SkeletonText />
              </span>
              <span className="cc-skeleton cc-skeleton-line" />
            </span>
            <span className="cc-card-foot">
              <span className="cc-skeleton cc-skeleton-line" />
              <span className="cc-spacer" />
              <span className="cc-skeleton cc-skeleton-pill" />
            </span>
          </div>
        </SkeletonGroup>
      ) : listError ? (
        <IllustratedEmpty
          art="empty-offline"
          title={t("cc.plugins.browse.offlineTitle")}
          body={listError}
          actions={(
            <div className="cc-actions">
              <Button variant="primary" size="compact" icon={<IconRefresh />} onClick={() => setRefreshCounter((count) => count + 1)}>
                {t("marketplace.retry")}
              </Button>
              {onRequestPlugin && (
                <Button variant="secondary" size="compact" onClick={onRequestPlugin}>
                  {t("cc.feedback.cta.requestPlugin")}
                </Button>
              )}
            </div>
          )}
        />
      ) : !pageData || pageData.plugins.length === 0 ? (
        <IllustratedEmpty
          art={hasActiveFilters ? "empty-search" : "empty-plugins"}
          title={hasActiveFilters ? t("marketplace.empty") : t("cc.plugins.browse.emptyCatalogTitle")}
          body={hasActiveFilters ? t("marketplace.emptyHint") : t("cc.plugins.browse.emptyCatalogBody")}
          actions={(
            <div className="cc-actions">
              {hasActiveFilters && (
                <Button
                  variant="secondary"
                  size="compact"
                  icon={<IconFilterOff />}
                  onClick={() => updateFilters({ query: "", category: "", offset: 0 })}
                >
                  {t("cc.getPets.filter.clear")}
                </Button>
              )}
              {onRequestPlugin && (
                <Button variant="primary" size="compact" onClick={onRequestPlugin}>
                  {t("cc.feedback.cta.requestPlugin")}
                </Button>
              )}
            </div>
          )}
        />
      ) : (
        <>
          <div className="cc-market-grid">
            {pageData.plugins.map((plugin: MarketplacePlugin) => (
              <article key={plugin.id} className="cc-market-card">
                <button
                  type="button"
                  className="cc-market-open"
                  aria-label={t("marketplace.openDetails", { name: plugin.name })}
                  onClick={() => onOpenPlugin(plugin.id)}
                >
                  <span className="cc-market-head">
                    <MarketplaceIcon url={plugin.iconUrl} />
                    <span className="cc-market-name">
                      <strong>{plugin.name}</strong>
                      <small>
                        {plugin.publisher.displayName}
                        {plugin.publisher.publisherType === "official" && <IconRosetteDiscountCheck className="cc-market-official" aria-label={t("marketplace.official")} />}
                      </small>
                    </span>
                  </span>
                  <span className="cc-market-description">{plugin.description}</span>
                </button>
                <div className="cc-card-foot">
                  <span className="cc-market-stats">
                    <span title={t("marketplace.downloads")}><IconDownload aria-hidden="true" />{plugin.downloadCount.toLocaleString(locale)}</span>
                    <span><IconHeart aria-hidden="true" />{plugin.heartCount.toLocaleString(locale)}</span>
                  </span>
                  <span className="cc-spacer" />
                  {renderAction(plugin)}
                </div>
              </article>
            ))}
          </div>
          {pageData.total > limit && (
            <div className="cc-pager">
              <Button variant="secondary" size="compact" icon={<IconChevronLeft />} disabled={offset === 0} onClick={() => updateFilters({ offset: Math.max(0, offset - limit) })}>
                {t("marketplace.previous")}
              </Button>
              <span className="cc-muted">
                {t("marketplace.pagination", { start: offset + 1, end: Math.min(offset + limit, pageData.total), total: pageData.total })}
              </span>
              <Button variant="secondary" size="compact" icon={<IconChevronRight />} iconPosition="right" disabled={offset + limit >= pageData.total} onClick={() => updateFilters({ offset: offset + limit })}>
                {t("marketplace.next")}
              </Button>
            </div>
          )}
          {onRequestPlugin && (
            <LinkTiles>
              <LinkTile
                art="illustrations/empty-plugins.webp"
                tone="mint"
                title={t("cc.feedback.cta.pluginBannerTitle")}
                body={t("cc.feedback.cta.pluginBannerBody")}
                action={t("cc.feedback.cta.requestPlugin")}
                onClick={onRequestPlugin}
              />
            </LinkTiles>
          )}
        </>
      )}
    </div>
  );
}

type InstallState =
  | { readonly kind: "available" }
  | { readonly kind: "bundled" }
  | { readonly kind: "local" }
  | { readonly kind: "update" }
  | { readonly kind: "team" }
  | { readonly kind: "installed"; readonly version: string };

export function isMarketplaceVersionNewer(candidate: string, current: string): boolean {
  const parse = (value: string): { readonly core: readonly [number, number, number]; readonly pre: readonly (number | string)[] } | null => {
    const match = value.trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
    if (!match) return null;
    const pre = match[4]
      ? match[4].split(".").map((part) => (/^\d+$/.test(part) ? Number(part) : part))
      : [];
    return { core: [Number(match[1]), Number(match[2]), Number(match[3])], pre };
  };
  const left = parse(candidate);
  const right = parse(current);
  if (!left || !right) {
    return candidate !== current;
  }
  for (let index = 0; index < 3; index += 1) {
    if (left.core[index] > right.core[index]) return true;
    if (left.core[index] < right.core[index]) return false;
  }
  if (left.pre.length === 0 && right.pre.length === 0) return false;
  if (left.pre.length === 0) return true;
  if (right.pre.length === 0) return false;
  const maxLen = Math.max(left.pre.length, right.pre.length);
  for (let index = 0; index < maxLen; index += 1) {
    const l = left.pre[index];
    const r = right.pre[index];
    if (l === undefined) return false;
    if (r === undefined) return true;
    if (l === r) continue;
    const lNum = typeof l === "number";
    const rNum = typeof r === "number";
    if (lNum && rNum) return l > r;
    if (lNum && !rNum) return false;
    if (!lNum && rNum) return true;
    return String(l) > String(r);
  }
  return false;
}

/** The plugin's published icon, or a neutral plugin glyph when it has none. */
function MarketplaceIcon({ url }: { readonly url: string | null }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(url) && failedUrl !== url;
  return (
    <span className="cc-plugin-icon" aria-hidden="true">
      {showImage && url ? (
        <img src={url} alt="" draggable={false} onError={() => setFailedUrl(url)} />
      ) : (
        <IconPuzzle />
      )}
    </span>
  );
}
