import React, { useMemo } from "react";
import { IconArrowUpCircle, IconDownload, IconGift, IconSparkles } from "@tabler/icons-react";

import type {
  AnnouncementAction,
  AnnouncementActionSlot,
  ResolvedAnnouncement,
} from "../../../updates/announcements-contract.js";
import type { UpdateStatus } from "../../../updates/update-contract.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageTabs, type PageTab } from "../shell/page-kit.js";
import { AnnouncementFeedCard } from "../whats-new/WhatsNewPage.js";
import { matchesUpdatesFilter, type UpdatesCategoryFilter } from "./feed-storage.js";

/** Official announcements & releases sub-view for FeedPage (`tab === "updates"`). */
export function FeedUpdatesTab({
  officialPosts,
  updatesFilter,
  updateStatus,
  sessionNewAnnouncementIds,
  announcementBusy,
  onChangeFilter,
  onOpenUpdate,
  onAnnouncementAction,
}: {
  readonly officialPosts: readonly ResolvedAnnouncement[];
  readonly updatesFilter: UpdatesCategoryFilter;
  readonly updateStatus: UpdateStatus | null;
  readonly sessionNewAnnouncementIds: ReadonlySet<string>;
  readonly announcementBusy: boolean;
  readonly onChangeFilter: (next: UpdatesCategoryFilter) => void;
  readonly onOpenUpdate: () => void;
  readonly onAnnouncementAction: (
    post: ResolvedAnnouncement,
    action: AnnouncementAction,
    slot: AnnouncementActionSlot,
  ) => void;
}) {
  const { t, locale } = useI18n();

  const updatesCategoryTabs = useMemo<readonly PageTab<UpdatesCategoryFilter>[]>(() => {
    const counts = {
      all: officialPosts.length,
      releases: officialPosts.filter((p) => matchesUpdatesFilter(p.category, "releases")).length,
      pets: officialPosts.filter((p) => matchesUpdatesFilter(p.category, "pets")).length,
      plugins: officialPosts.filter((p) => matchesUpdatesFilter(p.category, "plugins")).length,
      events: officialPosts.filter((p) => matchesUpdatesFilter(p.category, "events")).length,
    };
    const items: PageTab<UpdatesCategoryFilter>[] = [{ id: "all", label: t("cc.whatsNew.filter.all"), count: counts.all }];
    if (counts.releases > 0) items.push({ id: "releases", label: t("cc.whatsNew.filter.releases"), count: counts.releases });
    if (counts.pets > 0) items.push({ id: "pets", label: t("cc.whatsNew.filter.pets"), count: counts.pets });
    if (counts.plugins > 0) items.push({ id: "plugins", label: t("cc.whatsNew.filter.plugins"), count: counts.plugins });
    if (counts.events > 0) items.push({ id: "events", label: t("cc.whatsNew.filter.events"), count: counts.events });
    return items;
  }, [officialPosts, t]);

  const activeUpdatesFilter: UpdatesCategoryFilter = updatesCategoryTabs.some((tItem) => tItem.id === updatesFilter)
    ? updatesFilter
    : "all";
  const visibleOfficialPosts = useMemo(
    () => officialPosts.filter((post) => matchesUpdatesFilter(post.category, activeUpdatesFilter)),
    [officialPosts, activeUpdatesFilter],
  );

  const updateAvailable = updateStatus?.state === "available" && Boolean(updateStatus.latestVersion);

  return (
    <div className="cc-feed-updates-view">
      {updateAvailable && updateStatus && (
        <section
          className="wn-update-card"
          aria-label={t("cc.whatsNew.updateReadyTitle", { version: updateStatus.latestVersion ?? "" })}
        >
          <div className="wn-update-card-icon" aria-hidden="true">
            <IconArrowUpCircle size={22} />
          </div>
          <div className="wn-update-card-copy">
            <strong>{t("cc.whatsNew.updateReadyTitle", { version: updateStatus.latestVersion ?? "" })}</strong>
            <p>{updateStatus.summary || t("cc.whatsNew.updateReadyBody")}</p>
          </div>
          <Button variant="primary" size="compact" icon={<IconDownload size={15} />} onClick={onOpenUpdate}>
            {t("cc.whatsNew.viewUpdate")}
          </Button>
        </section>
      )}

      {updatesCategoryTabs.length > 1 && (
        <div className="wn-tabs-wrap">
          <PageTabs
            tabs={updatesCategoryTabs}
            value={activeUpdatesFilter}
            onChange={onChangeFilter}
            label={t("cc.whatsNew.filtersLabel")}
          />
        </div>
      )}

      {visibleOfficialPosts.length === 0 ? (
        <div className="wn-empty">
          <span className="wn-empty-icon" aria-hidden="true">
            <IconGift size={22} />
          </span>
          <strong>{t("cc.whatsNew.emptyTitle")}</strong>
          <p>{t("cc.whatsNew.emptyBody")}</p>
        </div>
      ) : (
        <div className="wn-feed">
          {visibleOfficialPosts.map((post) => (
            <AnnouncementFeedCard
              key={post.id}
              post={post}
              isNew={sessionNewAnnouncementIds.has(post.id)}
              locale={locale}
              busy={announcementBusy}
              onAction={onAnnouncementAction}
            />
          ))}
        </div>
      )}

      <footer className="wn-footer">
        <IconSparkles size={14} aria-hidden="true" />
        <span>{t("cc.whatsNew.footerNote")}</span>
      </footer>
    </div>
  );
}
