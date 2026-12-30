import React, { useMemo, useRef } from "react";
import { IconDownload } from "@tabler/icons-react";

import type {
  AnnouncementAction,
  AnnouncementActionSlot,
  ResolvedAnnouncement,
} from "../../../updates/announcements-contract.js";
import type { UpdateStatus } from "../../../updates/update-contract.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { IllustratedEmpty } from "../shell/page-kit.js";
import { matchesUpdatesFilter, type UpdatesCategoryFilter } from "./feed-storage.js";
import { UPDATE_ART } from "./update-art.js";
import { LeadUpdate, UpdateRow } from "./UpdatePost.js";
import "./updates.css";

interface FilterChipItem {
  readonly id: UpdatesCategoryFilter;
  readonly label: string;
  readonly count: number;
}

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
  const { t } = useI18n();
  const chipRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const filterChips = useMemo<readonly FilterChipItem[]>(() => {
    const counts = {
      all: officialPosts.length,
      releases: officialPosts.filter((p) => matchesUpdatesFilter(p.category, "releases")).length,
      pets: officialPosts.filter((p) => matchesUpdatesFilter(p.category, "pets")).length,
      plugins: officialPosts.filter((p) => matchesUpdatesFilter(p.category, "plugins")).length,
      events: officialPosts.filter((p) => matchesUpdatesFilter(p.category, "events")).length,
    };
    const items: FilterChipItem[] = [{ id: "all", label: t("cc.whatsNew.filter.all"), count: counts.all }];
    if (counts.releases > 0) items.push({ id: "releases", label: t("cc.whatsNew.filter.releases"), count: counts.releases });
    if (counts.pets > 0) items.push({ id: "pets", label: t("cc.whatsNew.filter.pets"), count: counts.pets });
    if (counts.plugins > 0) items.push({ id: "plugins", label: t("cc.whatsNew.filter.plugins"), count: counts.plugins });
    if (counts.events > 0) items.push({ id: "events", label: t("cc.whatsNew.filter.events"), count: counts.events });
    return items;
  }, [officialPosts, t]);

  const activeUpdatesFilter: UpdatesCategoryFilter = filterChips.some((item) => item.id === updatesFilter)
    ? updatesFilter
    : "all";
  const visibleOfficialPosts = useMemo(
    () => officialPosts.filter((post) => matchesUpdatesFilter(post.category, activeUpdatesFilter)),
    [officialPosts, activeUpdatesFilter],
  );

  const leadPost = visibleOfficialPosts.find((post) => post.pinned) ?? visibleOfficialPosts[0] ?? null;
  const olderPosts = visibleOfficialPosts.filter((post) => post !== leadPost);

  const handleChipKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % filterChips.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + filterChips.length) % filterChips.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = filterChips.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const target = filterChips[nextIndex];
    if (target) {
      onChangeFilter(target.id);
      chipRefs.current[nextIndex]?.focus();
    }
  };

  const updateAvailable = updateStatus?.state === "available" && Boolean(updateStatus.latestVersion);

  return (
    <div className="cc-updates">
      {updateAvailable && updateStatus && (
        <section className="cc-update-ready">
          <img src={UPDATE_ART.release} alt="" />
          <div>
            <strong>{t("cc.whatsNew.updateReadyTitle", { version: updateStatus.latestVersion ?? "" })}</strong>
            <span>{updateStatus.summary || t("cc.whatsNew.updateReadyBody")}</span>
          </div>
          <Button variant="primary" size="compact" icon={<IconDownload size={15} />} onClick={onOpenUpdate}>
            {t("cc.whatsNew.viewUpdate")}
          </Button>
        </section>
      )}

      {/* "All" and one category would show the same posts twice. */}
      {filterChips.length > 2 && (
        <div className="cc-chip-row" role="radiogroup" aria-label={t("cc.whatsNew.filtersLabel")}>
          {filterChips.map((chip, index) => {
            const selected = chip.id === activeUpdatesFilter;
            return (
              <button
                key={chip.id}
                ref={(node) => {
                  chipRefs.current[index] = node;
                }}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                className={`cc-chip ${selected ? "active" : ""}`}
                onClick={() => onChangeFilter(chip.id)}
                onKeyDown={(event) => handleChipKeyDown(event, index)}
              >
                {chip.label}
                <span className="cc-chip-count">{chip.count}</span>
              </button>
            );
          })}
        </div>
      )}

      {leadPost === null ? (
        <IllustratedEmpty
          art="empty-community"
          title={t("cc.whatsNew.emptyTitle")}
          body={t("cc.whatsNew.emptyBody")}
        />
      ) : (
        <LeadUpdate
          key={leadPost.id}
          post={leadPost}
          isNew={sessionNewAnnouncementIds.has(leadPost.id)}
          busy={announcementBusy}
          onAction={onAnnouncementAction}
        />
      )}

      {olderPosts.length > 0 && (
        <div className="cc-update-list">
          {olderPosts.map((post) => (
            <UpdateRow
              key={post.id}
              post={post}
              isNew={sessionNewAnnouncementIds.has(post.id)}
              busy={announcementBusy}
              onAction={onAnnouncementAction}
            />
          ))}
        </div>
      )}
    </div>
  );
}
