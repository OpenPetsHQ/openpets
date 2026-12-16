import React from "react";
import { IconExternalLink, IconLink, IconTrophy } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { PetInstallProgress } from "../../../pets/pet-installation.js";
import { composeFeedTimeline } from "../../../studio/feed-timeline.js";
import type { GetPetsCardPet } from "../pets/GetPetsPage.js";
import type {
  ShareLinkTarget,
  StudioCommentTargetKind,
  StudioHeartTargetKind,
  StudioReportTargetKind,
  StudioSessionSnapshot,
} from "../../../studio/studio-contract.js";
import type {
  AnnouncementAction,
  AnnouncementActionSlot,
  ResolvedAnnouncement,
} from "../../../updates/announcements-contract.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice } from "../shell/page-kit.js";
import { AnnouncementFeedCard } from "../whats-new/WhatsNewPage.js";
import { FeedBallotCard } from "./FeedBallotCard.js";
import { FeedItemCard } from "./FeedItemCard.js";
import { MotionDropsCard } from "./MotionDropsCard.js";

/** Main stream view for FeedPage (`tab === "all"`): hero card, interleaved feed entries, and pagination. */
export function FeedStreamTab({
  api,
  timeline,
  session,
  loading,
  loadingMore,
  nextCursor,
  communityError,
  sessionNewAnnouncementIds,
  announcementBusy,
  votingCandidateId,
  petInstallBusy,
  installProgress,
  claimingTargetKey,
  effectiveInstalledPetIds,
  installedPluginIds,
  installingId,
  heartBusyKey,
  onRetryCommunity,
  onVote,
  onCopyShareLink,
  onAnnouncementAction,
  onInstallCatalogPet,
  onClaimCatalogPet,
  onOpenPet,
  onBrowseAllPets,
  onToggleHeart,
  onOpenComments,
  onInstallCommunityPet,
  onInstallPlugin,
  onDeleteMoment,
  onReport,
  onLoadMore,
}: {
  readonly api: ControlCenterApi;
  readonly timeline: ReturnType<typeof composeFeedTimeline<GetPetsCardPet>>;
  readonly session: StudioSessionSnapshot | null;
  readonly loading: boolean;
  readonly loadingMore: boolean;
  readonly nextCursor: number | null;
  readonly communityError: string | null;
  readonly sessionNewAnnouncementIds: ReadonlySet<string>;
  readonly announcementBusy: boolean;
  readonly votingCandidateId: number | null;
  readonly petInstallBusy: boolean;
  readonly installProgress: PetInstallProgress | null;
  readonly claimingTargetKey?: string | null;
  readonly effectiveInstalledPetIds: ReadonlySet<string>;
  readonly installedPluginIds: ReadonlySet<string>;
  readonly installingId: string | null;
  readonly heartBusyKey: string | null;
  readonly onRetryCommunity: () => void;
  readonly onVote: (roundId: string, candidateId: number) => void;
  readonly onCopyShareLink: (target: ShareLinkTarget) => void;
  readonly onAnnouncementAction: (
    post: ResolvedAnnouncement,
    action: AnnouncementAction,
    slot: AnnouncementActionSlot,
  ) => void;
  readonly onInstallCatalogPet: (petId: string) => void;
  readonly onClaimCatalogPet?: (targetKey: string) => void;
  readonly onOpenPet: (petId: string) => void;
  readonly onBrowseAllPets: () => void;
  readonly onToggleHeart: (kind: StudioHeartTargetKind, id: string, nextOn: boolean) => void;
  readonly onOpenComments: (kind: StudioCommentTargetKind, id: string, title: string) => void;
  readonly onInstallCommunityPet: (projectId: string, name: string) => void;
  readonly onInstallPlugin: (pluginId: string) => void;
  readonly onDeleteMoment: (momentId: string) => void;
  readonly onReport: (kind: StudioReportTargetKind, id: string) => void;
  readonly onLoadMore: () => void;
}) {
  const { t, locale } = useI18n();
  return (
    <div className="cc-feed-stream">
      {communityError && (
        <PageNotice tone="warning">
          <div className="cc-feed-offline-notice">
            <span>{communityError}</span>
            <Button variant="secondary" size="compact" onClick={onRetryCommunity}>
              {t("cc.feed.retry")}
            </Button>
          </div>
        </PageNotice>
      )}

      {/* Max ONE top hero: active Pet Choice ballot OR pinned official announcement */}
      {timeline.hero?.kind === "pet-choice" && (
        <FeedBallotCard
          round={timeline.hero.round}
          viewerId={session?.user?.id ?? null}
          votingCandidateId={votingCandidateId}
          onVote={onVote}
          onCopyShareLink={(roundId) => onCopyShareLink({ kind: "pet-choice", roundId })}
          onOpenDetails={(roundId) => void api.openStudioWebPath?.(`/studio/pet-choice?round=${encodeURIComponent(roundId)}`)}
        />
      )}

      {timeline.hero?.kind === "announcement" && (
        <AnnouncementFeedCard
          post={timeline.hero.post}
          isNew={sessionNewAnnouncementIds.has(timeline.hero.post.id)}
          locale={locale}
          busy={announcementBusy}
          onAction={onAnnouncementAction}
        />
      )}

      {loading && timeline.entries.length === 0 ? (
        <div className="cc-feed-loading">{t("cc.feed.loading")}</div>
      ) : (
        timeline.entries.map((entry) => {
          if (entry.kind === "announcement") {
            return (
              <AnnouncementFeedCard
                key={entry.key}
                post={entry.post}
                isNew={sessionNewAnnouncementIds.has(entry.post.id)}
                locale={locale}
                busy={announcementBusy}
                onAction={onAnnouncementAction}
              />
            );
          }
          if (entry.kind === "pet-choice-result") {
            return (
              <FeedBallotCard
                key={entry.key}
                round={entry.round}
                viewerId={session?.user?.id ?? null}
                votingCandidateId={votingCandidateId}
                onVote={onVote}
                onCopyShareLink={(roundId) => onCopyShareLink({ kind: "pet-choice", roundId })}
                onOpenDetails={(roundId) =>
                  void api.openStudioWebPath?.(`/studio/pet-choice?round=${encodeURIComponent(roundId)}`)
                }
              />
            );
          }
          if (entry.kind === "motion-drops") {
            return (
              <MotionDropsCard
                key={entry.key}
                pets={entry.pets}
                busy={petInstallBusy}
                installProgress={installProgress}
                claimingTargetKey={claimingTargetKey ?? null}
                onInstallPet={onInstallCatalogPet}
                onClaimPet={onClaimCatalogPet}
                onOpenPet={onOpenPet}
                onCopyShareLink={(petId) => onCopyShareLink({ kind: "catalog-pet", id: petId })}
                onBrowseAll={onBrowseAllPets}
              />
            );
          }
          if (entry.kind === "challenge") {
            return (
              <section key={entry.key} className="cc-feed-challenge-card">
                <div className="cc-feed-challenge-copy">
                  <span className="cc-feed-eyebrow is-challenge">
                    <IconTrophy size={13} aria-hidden="true" />
                    {t("cc.feed.challenge.badge")}
                  </span>
                  <h3>{entry.challenge.title}</h3>
                  {entry.challenge.description && <p>{entry.challenge.description}</p>}
                </div>
                <div className="cc-feed-challenge-actions">
                  <Button
                    variant="primary"
                    size="compact"
                    icon={<IconExternalLink size={14} />}
                    onClick={() =>
                      void api.openStudioWebPath?.(`/studio/challenges/${encodeURIComponent(entry.challenge.slug)}`)
                    }
                  >
                    {t("cc.feed.challenge.view")}
                  </Button>
                  <Button
                    variant="secondary"
                    size="compact"
                    icon={<IconLink size={14} />}
                    onClick={() => onCopyShareLink({ kind: "challenge", slug: entry.challenge.slug })}
                  >
                    {t("cc.feed.share")}
                  </Button>
                </div>
              </section>
            );
          }
          return (
            <FeedItemCard
              key={entry.key}
              item={entry.item}
              installedPetIds={effectiveInstalledPetIds}
              installedPluginIds={installedPluginIds}
              installingId={installingId}
              heartBusyKey={heartBusyKey}
              onToggleHeart={onToggleHeart}
              onOpenComments={onOpenComments}
              onInstallCommunityPet={onInstallCommunityPet}
              onInstallPlugin={onInstallPlugin}
              onCopyShareLink={onCopyShareLink}
              onOpenStudioPath={(path) => void api.openStudioWebPath?.(path)}
              onDeleteMoment={onDeleteMoment}
              onReport={onReport}
            />
          );
        })
      )}

      {nextCursor !== null && (
        <div className="cc-feed-load-more">
          <Button variant="secondary" disabled={loadingMore} onClick={onLoadMore}>
            {loadingMore ? t("cc.feed.loadingMore") : t("cc.feed.loadMore")}
          </Button>
        </div>
      )}
    </div>
  );
}
