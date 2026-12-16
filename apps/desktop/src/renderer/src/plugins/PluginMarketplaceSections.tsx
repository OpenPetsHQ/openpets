import React, { useState } from "react";
import { IconCheck, IconDownload, IconExternalLink, IconPuzzle, IconShieldExclamation } from "@tabler/icons-react";

import { formatMarketplaceReleaseDate } from "../../../plugins/plugin-marketplace-format.js";
import type { MarketplaceDetail } from "../../../plugins/plugin-marketplace-types.js";
import { SafeMarkdown } from "../components/SafeMarkdown.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { permissionLabel, sensitivePermissions } from "./plugin-display.js";
import type { SafePluginRecord } from "./plugin-types.js";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

export function pluginSourceLabel(plugin: SafePluginRecord, t: Translate): string {
  if (plugin.source === "local") return t("plugins.badge.local");
  if (plugin.bundled) return t("plugins.badge.bundled");
  return t("cc.plugins.source.marketplace");
}

export function pluginCategoryLabel(id: string, t: Translate): string {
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
}

export function MarketplaceFactsGrid({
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

export function ScreenshotsSection({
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

export function MarketplaceReleasesSection({ detail }: { readonly detail: MarketplaceDetail }): React.ReactElement {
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

export function MarketplaceHeroIcon({ url }: { readonly url: string | null }): React.ReactElement {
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

/** Detail body shown for an uninstalled Marketplace plugin before installation. */
export function PluginMarketplaceBrowseBody({
  detail,
  teamManaged,
  isBusy,
  selectedScreenshot,
  onSelectScreenshot,
  onOpenExternal,
  onInstall,
}: {
  readonly detail: MarketplaceDetail;
  readonly teamManaged: boolean;
  readonly isBusy: boolean;
  readonly selectedScreenshot: string | null;
  readonly onSelectScreenshot: (url: string | null) => void;
  readonly onOpenExternal: (url: string) => void;
  readonly onInstall: (pluginId: string) => Promise<void>;
}): React.ReactElement {
  const { t } = useI18n();
  return (
    <div className="cc-plugin-detail-stack">
      <MarketplaceFactsGrid detail={detail} categoryLabel={(id) => pluginCategoryLabel(id, t)} />

      {detail.screenshots.length > 0 && (
        <ScreenshotsSection
          detail={detail}
          selectedScreenshot={selectedScreenshot}
          onSelect={onSelectScreenshot}
        />
      )}

      {detail.permissions.length > 0 && (
        <section className="cc-plugin-section">
          <h3>{t("cc.plugins.detail.permissions")}</h3>
          <div className="cc-chip-row">
            {detail.permissions.map((permission) => {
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

      {detail.readme && (
        <section className="cc-plugin-section cc-plugin-about-card">
          <h3>{t("marketplace.about")}</h3>
          <SafeMarkdown source={detail.readme} className="cc-market-text" />
        </section>
      )}

      {detail.changelog && (
        <section className="cc-plugin-section">
          <h3>{t("marketplace.changelog")}</h3>
          <SafeMarkdown source={detail.changelog} className="cc-market-text" />
        </section>
      )}

      {detail.releases.length > 0 && (
        <MarketplaceReleasesSection detail={detail} />
      )}

      <div className="cc-plugin-detail-foot">
        <button
          type="button"
          className="cc-link-button"
          onClick={() => onOpenExternal(`https://openpets.dev/plugins/${encodeURIComponent(detail.id)}`)}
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
            onClick={() => void onInstall(detail.id)}
          >
            {isBusy ? t("marketplace.installing") : t("marketplace.installCompatible")}
          </Button>
        )}
      </div>
    </div>
  );
}
