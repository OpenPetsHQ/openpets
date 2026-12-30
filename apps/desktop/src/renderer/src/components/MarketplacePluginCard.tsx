import React, { useState } from "react";
import { IconDownload, IconHeart, IconPuzzle, IconRosetteDiscountCheck } from "@tabler/icons-react";

import type { MarketplacePlugin } from "../../../plugins/plugin-marketplace-types.js";
import { useI18n } from "../i18n.js";

import "./marketplace-plugin-card.css";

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

/** A published plugin, on the Plugins page and on its maker's profile. */
export function MarketplacePluginCard({ plugin, action, onOpen }: {
  readonly plugin: MarketplacePlugin;
  /** Install, update, or what already happened to it. */
  readonly action: React.ReactNode;
  readonly onOpen: () => void;
}) {
  const { t, locale } = useI18n();
  const { publisher } = plugin;

  return (
    <article className="cc-market-card">
      <button
        type="button"
        className="cc-market-open"
        aria-label={t("marketplace.openDetails", { name: plugin.name })}
        onClick={onOpen}
      >
        <span className="cc-market-head">
          <MarketplaceIcon url={plugin.iconUrl} />
          <span className="cc-market-name">
            <strong>{plugin.name}</strong>
            <small>
              {publisher.displayName}
              {publisher.publisherType === "official" && (
                <IconRosetteDiscountCheck className="cc-market-official" aria-label={t("marketplace.official")} />
              )}
            </small>
          </span>
        </span>
        <span className="cc-market-description">{plugin.description}</span>
      </button>
      <div className="cc-card-foot">
        <span className="cc-market-stats">
          <span title={t("marketplace.downloads")}>
            <IconDownload aria-hidden="true" />
            {plugin.downloadCount.toLocaleString(locale)}
          </span>
          <span>
            <IconHeart aria-hidden="true" />
            {plugin.heartCount.toLocaleString(locale)}
          </span>
        </span>
        <span className="cc-spacer" />
        {action}
      </div>
    </article>
  );
}
