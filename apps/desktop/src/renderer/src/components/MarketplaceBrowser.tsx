import React, { useState, useEffect, useRef, useMemo } from "react";
import { formatMarketplaceReleaseDate } from "../../../plugin-marketplace-format.js";
import { IconCheck, IconChevronLeft, IconChevronRight, IconDownload, IconExternalLink, IconHeart, IconPuzzle, IconRefresh, IconRosetteDiscountCheck, IconSearch, IconX } from "@tabler/icons-react";
import { useI18n } from "../i18n.js";
import { Select } from "../shell/page-kit.js";
import { AccessibleDialog } from "./ui/AccessibleDialog.js";
import { Button } from "./ui/Button.js";
import { SafeMarkdown } from "./SafeMarkdown.js";
import type { MarketplacePlugin, MarketplaceDetail, MarketplacePage, MarketplaceQuery } from "../../../plugin-marketplace-types.js";

export type MarketplaceBrowserApi = {
  readonly getMarketplacePlugins: (query?: MarketplaceQuery) => Promise<MarketplacePage>;
  readonly getMarketplacePlugin: (id: string) => Promise<MarketplaceDetail>;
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
  readonly requestedPlugin?: { readonly id: string; readonly seq: number } | null;
  readonly onInstall: (id: string) => Promise<void>;
  readonly onUpdate: (id: string) => Promise<void>;
  readonly onOpenExternal: (url: string) => void;
  readonly onRequestPlugin?: () => void;
};

export function MarketplaceBrowser({
  installed,
  api,
  requestedPlugin,
  onInstall,
  onUpdate,
  onOpenExternal,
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
  const legacyCategoryLabels: Record<string, string> = {
    extension: t("marketplace.category.extension"),
    theme: t("marketplace.category.theme"),
    utility: t("marketplace.category.utility"),
  };
  const categoryLabel = (id: string) => {
    const normalized = id.trim().toLowerCase();
    return categories.find((category) => category.id === normalized)?.label ?? legacyCategoryLabels[normalized] ?? id;
  };
  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [selectedSort, setSelectedSort] = useState<"popular" | "newest" | "rating" | "name">("popular");
  const [offset, setOffset] = useState(0);
  const [refreshCounter, setRefreshCounter] = useState(0);
  const limit = 24;

  const [pageData, setPageData] = useState<MarketplacePage | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailData, setDetailData] = useState<MarketplaceDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const lastRequestedSeqRef = useRef(0);

  useEffect(() => {
    if (!requestedPlugin || requestedPlugin.seq === lastRequestedSeqRef.current) {
      return;
    }
    lastRequestedSeqRef.current = requestedPlugin.seq;
    setSelectedId(requestedPlugin.id);
  }, [requestedPlugin]);

  const [actionInProgress, setActionInProgress] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedScreenshot, setSelectedScreenshot] = useState<string | null>(null);

  const fetchGenerationRef = useRef(0);
  const detailGenerationRef = useRef(0);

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
  }, [query, selectedCategory, selectedSort, offset, refreshCounter, api, limit, locale]);

  // Fetch detail for selected plugin
  useEffect(() => {
    if (!selectedId) {
      setDetailData(null);
      setLoadingDetail(false);
      setDetailError(null);
      return;
    }

    const generation = ++detailGenerationRef.current;
    setLoadingDetail(true);
    setDetailError(null);

    api
      .getMarketplacePlugin(selectedId)
      .then((detail) => {
        if (generation === detailGenerationRef.current) {
          setDetailData(detail);
          setLoadingDetail(false);
        }
      })
      .catch((err: unknown) => {
        if (generation === detailGenerationRef.current) {
          setDetailError(err instanceof Error ? err.message : t("marketplace.error.detail"));
          setLoadingDetail(false);
        }
      });

    return () => {
      detailGenerationRef.current++;
    };
  }, [selectedId, refreshCounter, api, locale]);

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setQuery(e.target.value);
    setOffset(0);
  };

  const handleCategoryChange = (cat: string) => {
    setSelectedCategory(cat);
    setOffset(0);
  };

  const handleSortChange = (sort: "popular" | "newest" | "rating" | "name") => {
    setSelectedSort(sort);
    setOffset(0);
  };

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
      if (selectedId === pluginId) {
        const generation = ++detailGenerationRef.current;
        const fresh = await api.getMarketplacePlugin(pluginId);
        if (generation === detailGenerationRef.current) {
          setDetailData(fresh);
        }
      }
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

  function renderAction(plugin: MarketplacePlugin, size: "card" | "detail") {
    const state = installState(plugin);
    const busy = actionInProgress === plugin.id;
    const compact = size === "card";
    if (state.kind === "bundled") {
      return <span className="cc-market-state">{t(compact ? "marketplace.appManaged" : "marketplace.bundledDetail")}</span>;
    }
    if (state.kind === "local") {
      return <span className="cc-market-state">{t(compact ? "marketplace.localDev" : "marketplace.localDetail")}</span>;
    }
    if (state.kind === "team") {
      return <span className="cc-market-state">{t("marketplace.teamManaged")}</span>;
    }
    if (state.kind === "installed") {
      return (
        <span className="cc-market-state installed">
          <IconCheck aria-hidden="true" />
          {compact ? t("marketplace.installed") : t("marketplace.installedVersion", { version: state.version })}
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
      <Button variant={compact ? "secondary" : "primary"} size="compact" icon={<IconDownload />} disabled={busy} onClick={() => void handleAction(plugin.id, false)}>
        {t(busy ? "marketplace.installing" : compact ? "marketplace.install" : "marketplace.installCompatible")}
      </Button>
    );
  }

  return (
    <div className="cc-market">
      <div className="cc-gallery-toolbar">
        <label className="cc-search">
          <IconSearch aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={handleSearchChange}
            placeholder={t("cc.plugins.browse.search")}
            aria-label={t("marketplace.search")}
          />
        </label>
        <Select
          label={t("marketplace.category.label")}
          options={categories.map((category) => ({ value: category.id, label: category.label }))}
          value={selectedCategory}
          onChange={handleCategoryChange}
        />
        <Select
          label={t("marketplace.sort.label")}
          options={sorts.map((sort) => ({ value: sort.id, label: sort.label }))}
          value={selectedSort}
          onChange={(value) => handleSortChange(value as "popular" | "newest" | "rating" | "name")}
        />
        <span className="cc-spacer" />
        <button type="button" className="cc-link-button" onClick={() => onOpenExternal("https://openpets.dev/plugins/publish")}>
          {t("cc.plugins.browse.publish")}
          <IconExternalLink aria-hidden="true" />
        </button>
      </div>

      {!selectedId && actionError && (
        <div className="cc-notice is-error" role="alert">
          <span>{actionError}</span>
          <button type="button" className="cc-notice-dismiss" aria-label={t("marketplace.dismissError")} onClick={() => setActionError(null)}>×</button>
        </div>
      )}

      {loadingList ? (
        <div className="cc-market-grid" aria-busy="true" aria-label={t("marketplace.loadingList")}>
          {Array.from({ length: 6 }, (_, index) => <div key={index} className="cc-market-card cc-market-skeleton" />)}
        </div>
      ) : listError ? (
        <div className="cc-empty">
          <strong>{listError}</strong>
          <Button variant="secondary" size="compact" onClick={() => setRefreshCounter((count) => count + 1)}>{t("marketplace.retry")}</Button>
        </div>
      ) : !pageData || pageData.plugins.length === 0 ? (
        <div className="cc-empty">
          <strong>{t("marketplace.empty")}</strong>
          <span>{t("marketplace.emptyHint")}</span>
          {onRequestPlugin && (
            <Button variant="primary" size="compact" onClick={onRequestPlugin}>
              {t("cc.feedback.cta.requestPlugin")}
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="cc-market-grid">
            {pageData.plugins.map((plugin: MarketplacePlugin) => (
              <article key={plugin.id} className="cc-market-card">
                <button
                  type="button"
                  className="cc-market-open"
                  aria-label={t("marketplace.openDetails", { name: plugin.name })}
                  onClick={() => setSelectedId(plugin.id)}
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
                  {renderAction(plugin, "card")}
                </div>
              </article>
            ))}
          </div>
          {pageData.total > limit && (
            <div className="cc-pager">
              <Button variant="secondary" size="compact" icon={<IconChevronLeft />} disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))}>
                {t("marketplace.previous")}
              </Button>
              <span className="cc-muted">
                {t("marketplace.pagination", { start: offset + 1, end: Math.min(offset + limit, pageData.total), total: pageData.total })}
              </span>
              <Button variant="secondary" size="compact" icon={<IconChevronRight />} iconPosition="right" disabled={offset + limit >= pageData.total} onClick={() => setOffset(offset + limit)}>
                {t("marketplace.next")}
              </Button>
            </div>
          )}
          {onRequestPlugin && (
            <div className="fb-inline-cta">
              <span>
                <strong>{t("cc.feedback.cta.pluginBannerTitle")}</strong>{" "}
                {t("cc.feedback.cta.pluginBannerBody")}
              </span>
              <Button variant="secondary" size="compact" icon={<IconChevronRight />} iconPosition="right" onClick={onRequestPlugin}>
                {t("cc.feedback.cta.requestPlugin")}
              </Button>
            </div>
          )}
        </>
      )}

      <AccessibleDialog
        isOpen={selectedId !== null}
        onClose={() => setSelectedId(null)}
        ariaLabel={detailData?.name ?? t("marketplace.loadingDetail")}
        className="cc-dialog cc-plugin-dialog"
      >
        {loadingDetail ? (
          <p className="cc-muted">{t("marketplace.loadingDetail")}</p>
        ) : detailError ? (
          <div className="cc-empty">
            <strong>{detailError}</strong>
            <Button variant="secondary" size="compact" onClick={() => setRefreshCounter((count) => count + 1)}>{t("marketplace.retry")}</Button>
          </div>
        ) : detailData ? (
          <>
            <div className="cc-plugin-dialog-head">
              <MarketplaceIcon url={detailData.iconUrl} large />
              <div className="cc-plugin-dialog-title">
                <h2>{detailData.name}</h2>
                <p>{detailData.description}</p>
                <span className="cc-badges">
                  <span className="cc-badge">{t("marketplace.by", { name: detailData.publisher.displayName })}</span>
                  {detailData.publisher.publisherType === "official" && (
                    <span className="cc-badge cc-badge-accent"><IconRosetteDiscountCheck />{t("marketplace.official")}</span>
                  )}
                </span>
              </div>
              <button type="button" className="cc-icon-button" aria-label={t("marketplace.closeDetails")} onClick={() => setSelectedId(null)}>
                <IconX />
              </button>
            </div>
            {actionError && (
              <div className="cc-notice is-error" role="alert">
                <span>{actionError}</span>
                <button type="button" className="cc-notice-dismiss" aria-label={t("marketplace.dismissError")} onClick={() => setActionError(null)}>×</button>
              </div>
            )}

            <div className="cc-plugin-dialog-body">
              <div className="cc-market-facts">
                <div><small>{t("marketplace.category.label")}</small><strong>{categoryLabel(detailData.category)}</strong></div>
                <div><small>{t("marketplace.downloads")}</small><strong>{detailData.downloadCount.toLocaleString(locale)}</strong></div>
                <div>
                  <small>{t("marketplace.rating")}</small>
                  <strong>{detailData.ratingAverage != null ? `${detailData.ratingAverage.toFixed(1)} (${detailData.ratingCount})` : t("marketplace.noRatings")}</strong>
                </div>
                <div><small>{t("marketplace.license")}</small><strong>{detailData.license || t("marketplace.standard")}</strong></div>
              </div>

              {detailData.screenshots.length > 0 && (
                <section className="cc-plugin-section">
                  <h3>{t("marketplace.screenshots")}</h3>
                  <div className="cc-market-shots">
                    {detailData.screenshots.map((shot: string, index: number) => (
                      <button
                        type="button"
                        key={shot}
                        aria-label={t("marketplace.openScreenshot", { number: index + 1, name: detailData.name })}
                        onClick={() => setSelectedScreenshot(shot)}
                      >
                        <img src={shot} alt="" />
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {selectedScreenshot && (
                <button type="button" className="cc-market-shot-large" aria-label={t("marketplace.closeScreenshot")} onClick={() => setSelectedScreenshot(null)}>
                  <img src={selectedScreenshot} alt={t("marketplace.enlargedScreenshot")} />
                </button>
              )}

              {detailData.readme && (
                <section className="cc-plugin-section">
                  <h3>{t("marketplace.about")}</h3>
                  <SafeMarkdown source={detailData.readme} className="cc-market-text" />
                </section>
              )}

              {detailData.changelog && (
                <section className="cc-plugin-section">
                  <h3>{t("marketplace.changelog")}</h3>
                  <SafeMarkdown source={detailData.changelog} className="cc-market-text" />
                </section>
              )}

              {detailData.releases.length > 0 && (
                <section className="cc-plugin-section">
                  <h3>{t("marketplace.approvedReleases")}</h3>
                  <div className="cc-list">
                    {detailData.releases.map((release: MarketplaceDetail["releases"][number]) => (
                      <div key={release.releaseId} className="cc-row">
                        <div className="cc-row-text">
                          <strong>v{release.version}</strong>
                          <small>{formatMarketplaceReleaseDate(release.createdAt, locale)}</small>
                        </div>
                        <span className="cc-chip-static active">{t("marketplace.approved")}</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>

            <div className="cc-plugin-dialog-foot">
              <button
                type="button"
                className="cc-link-button"
                onClick={() => onOpenExternal(`https://openpets.dev/plugins/${encodeURIComponent(detailData.id)}`)}
              >
                {t("marketplace.projectLinks")}
                <IconExternalLink aria-hidden="true" />
              </button>
              <span className="cc-spacer" />
              {renderAction(detailData, "detail")}
            </div>
          </>
        ) : null}
      </AccessibleDialog>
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

function isMarketplaceVersionNewer(candidate: string, current: string): boolean {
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
function MarketplaceIcon({ url, large }: { readonly url: string | null; readonly large?: boolean }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(url) && failedUrl !== url;
  return (
    <span className={`cc-plugin-icon ${large ? "large" : ""}`} aria-hidden="true">
      {showImage && url ? (
        <img src={url} alt="" draggable={false} onError={() => setFailedUrl(url)} />
      ) : (
        <IconPuzzle />
      )}
    </span>
  );
}
