import React, { useEffect, useRef } from "react";

import { Button } from "../components/ui/Button.js";
import { PawTrail } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";

const LOAD_AHEAD_PX = 800;

/** Loads the next page as it scrolls near; after a failure it waits for a click instead of retrying. */
export function NextPage({ cursor, loading, failed, onLoadMore }: {
  readonly cursor: number;
  readonly loading: boolean;
  readonly failed: boolean;
  readonly onLoadMore: () => void;
}) {
  const { t } = useI18n();
  const markerRef = useRef<HTMLDivElement>(null);
  const onLoadMoreRef = useRef(onLoadMore);
  onLoadMoreRef.current = onLoadMore;

  useEffect(() => {
    const marker = markerRef.current;
    if (!marker || loading || failed) {
      return;
    }
    const observer = new IntersectionObserver(
      (observed) => {
        if (observed.some((entry) => entry.isIntersecting)) {
          onLoadMoreRef.current();
        }
      },
      { root: marker.closest(".cc-main"), rootMargin: `${LOAD_AHEAD_PX}px` },
    );
    observer.observe(marker);
    return () => observer.disconnect();
  }, [cursor, loading, failed]);

  return (
    <div ref={markerRef} className="cc-feed-load-more">
      {failed ? (
        <Button variant="secondary" disabled={loading} onClick={onLoadMore}>
          {t("cc.feed.loadMore")}
        </Button>
      ) : (
        <PawTrail label={t("cc.feed.loadingMore")} />
      )}
    </div>
  );
}
