import React from "react";

import { PawMark, SkeletonGroup, SkeletonText } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";

/** Placeholder community posts: avatar, name, and the picture that usually follows. */
export function FeedCardSkeletons({ count }: { readonly count: number }) {
  const { t } = useI18n();
  return (
    <SkeletonGroup count={count} className="cc-feed-skeleton-list" label={t("cc.feed.loading")}>
      <div className="cc-feed-skeleton-card" aria-hidden="true">
        <div className="cc-feed-skel-head">
          <span className="cc-skeleton cc-feed-skel-avatar" />
          <SkeletonText />
        </div>
        <span className="cc-feed-skel-media"><PawMark /></span>
      </div>
    </SkeletonGroup>
  );
}
