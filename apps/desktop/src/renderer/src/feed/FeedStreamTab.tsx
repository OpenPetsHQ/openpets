import React from "react";
import {
  IconCheck,
  IconDownload,
  IconFlame,
  IconGift,
  IconLink,
  IconSparkles,
  IconTrophy,
} from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { PetInstallProgress } from "../../../pets/pet-installation.js";
import { composeFeedTimeline } from "../../../studio/feed-timeline.js";
import type {
  ShareLinkTarget,
  StudioChallengeSummary,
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
import type { GetPetsCardPet } from "../pets/GetPetsPage.js";
import { PageNotice } from "../shell/page-kit.js";
import { AnnouncementFeedCard } from "../whats-new/WhatsNewPage.js";
import { challengeThemeClass, resolveDesktopChallengeCover } from "./challenge-theme.js";
import { FeedBallotCard } from "./FeedBallotCard.js";
import { FeedItemCard } from "./FeedItemCard.js";
import { MotionDropsCard } from "./MotionDropsCard.js";

/**
 * Main stream view for Community -> Feed:
 * - Slot 0: smart yielding hero (unseen pinned announcement -> unvoted Pet Vote -> unentered featured Challenge)
 * - Slot 1: compact "Happening Now" rail for live items NOT occupying Slot 0
 * - Stream: chronological announcements, moments, payoff celebrations, and selective limited_claim drops.
 */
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
  onOpenChallenge,
  onEnterChallenge,
  onOpenPetVoteTab,
  onOpenCreator,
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
  readonly onOpenChallenge: (slug: string) => void;
  readonly onEnterChallenge: (challenge: StudioChallengeSummary) => void;
  readonly onOpenPetVoteTab: () => void;
  readonly onOpenCreator: (username: string) => void;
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

      {/* Slot 0: Max ONE smart yielding hero */}
      {timeline.hero?.kind === "announcement" && (
        <AnnouncementFeedCard
          post={timeline.hero.post}
          isNew={sessionNewAnnouncementIds.has(timeline.hero.post.id)}
          locale={locale}
          busy={announcementBusy}
          onAction={onAnnouncementAction}
        />
      )}

      {timeline.hero?.kind === "pet-choice" && (
        <FeedBallotCard
          round={timeline.hero.round}
          viewerId={session?.user?.id ?? null}
          votingCandidateId={votingCandidateId}
          onVote={onVote}
          onCopyShareLink={(roundId) => onCopyShareLink({ kind: "pet-choice", roundId })}
          onOpenDetails={() => onOpenPetVoteTab()}
        />
      )}

      {timeline.hero?.kind === "challenge" && (() => {
        const challenge = timeline.hero.challenge;
        const cover = resolveDesktopChallengeCover(challenge.coverImage, challenge.category);
        return (
          <section className={`cc-challenge-hero is-compact ${challengeThemeClass(challenge.theme)}`}>
            <button
              type="button"
              className="cc-challenge-hero-art"
              onClick={() => onOpenChallenge(challenge.slug)}
              aria-label={challenge.title}
            >
              <img
                src={cover}
                alt=""
                className={challenge.coverFit === "contain" ? "is-contain" : undefined}
              />
            </button>
            <div className="cc-challenge-hero-body">
              <span className="cc-feed-eyebrow is-challenge">
                <IconTrophy size={12} aria-hidden="true" />
                {t("cc.feed.challenge.badge")}
              </span>
              <h2 className="cc-challenge-hero-title">
                <button type="button" onClick={() => onOpenChallenge(challenge.slug)}>
                  {challenge.title}
                </button>
              </h2>
              <p className="cc-challenge-hero-tagline">
                {challenge.tagline || challenge.description}
              </p>
              {challenge.prizeLabel && (
                <span className="cc-challenge-prize-chip is-primary">
                  <IconTrophy size={12} aria-hidden="true" />
                  {challenge.prizeLabel}
                </span>
              )}
              <div className="cc-challenge-hero-actions">
                <Button
                  variant="primary"
                  size="compact"
                  icon={<IconTrophy size={14} />}
                  onClick={() => onEnterChallenge(challenge)}
                >
                  {t("cc.feed.challenges.enter")}
                </Button>
                <Button
                  variant="secondary"
                  size="compact"
                  onClick={() => onOpenChallenge(challenge.slug)}
                >
                  {t("cc.feed.challenge.view")}
                </Button>
                <Button
                  variant="secondary"
                  size="compact"
                  icon={<IconLink size={14} />}
                  onClick={() => onCopyShareLink({ kind: "challenge", slug: challenge.slug })}
                >
                  {t("cc.feed.share")}
                </Button>
              </div>
            </div>
          </section>
        );
      })()}

      {/* Slot 1: Compact "Happening Now" rail */}
      {timeline.railItems.length > 0 && (
        <div className="cc-happening-rail" role="region" aria-label={t("cc.feed.rail.label")}>
          <span className="cc-happening-label">{t("cc.feed.rail.label")}</span>
          <div className="cc-happening-pills">
            {timeline.railItems.map((item) => {
              if (item.kind === "pet-vote") {
                return (
                  <button
                    key={item.key}
                    type="button"
                    className="cc-happening-pill is-vote"
                    onClick={onOpenPetVoteTab}
                  >
                    <IconFlame size={13} aria-hidden="true" />
                    <span>{t("cc.feed.rail.petVoteLive")}</span>
                  </button>
                );
              }
              if (item.kind === "challenge") {
                return (
                  <button
                    key={item.key}
                    type="button"
                    className="cc-happening-pill is-challenge"
                    onClick={() => onOpenChallenge(item.featuredSlug)}
                  >
                    <IconTrophy size={13} aria-hidden="true" />
                    <span>
                      {item.count > 1
                        ? t("cc.feed.rail.challengesCount", { count: String(item.count) })
                        : item.title}
                    </span>
                  </button>
                );
              }
              return (
                <button
                  key={item.key}
                  type="button"
                  className="cc-happening-pill is-drop"
                  onClick={onBrowseAllPets}
                >
                  <IconGift size={13} aria-hidden="true" />
                  <span>{t("cc.feed.rail.limitedDrop", { count: String(item.count) })}</span>
                </button>
              );
            })}
          </div>
        </div>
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
                onOpenDetails={() => onOpenPetVoteTab()}
              />
            );
          }
          if (entry.kind === "challenge-payoff") {
            const prizePetId = entry.challenge.photoPrize?.projectId ?? null;
            const prizeName = entry.challenge.winner?.user.name || entry.challenge.title;
            const isInstalled = prizePetId ? effectiveInstalledPetIds.has(prizePetId) : false;
            return (
              <section key={entry.key} className="cc-payoff-banner">
                <div className="cc-payoff-copy">
                  <span className="cc-feed-eyebrow is-challenge">
                    <IconSparkles size={12} aria-hidden="true" />
                    {t("cc.feed.petVote.payoffBadge")}
                  </span>
                  <h3>{t("cc.feed.petVote.payoffTitle", { name: prizeName })}</h3>
                  <p>{t("cc.feed.petVote.payoffBody")}</p>
                </div>
                {prizePetId && (
                  isInstalled ? (
                    <span className="cc-feed-installed-chip">
                      <IconCheck size={14} aria-hidden="true" />
                      {t("cc.feed.installed")}
                    </span>
                  ) : (
                    <Button
                      variant="primary"
                      size="compact"
                      icon={<IconDownload size={14} />}
                      disabled={installingId !== null}
                      onClick={() => onInstallCommunityPet(prizePetId, prizeName)}
                    >
                      {t("cc.feed.installPet")}
                    </Button>
                  )
                )}
              </section>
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
              onOpenCreator={onOpenCreator}
              onOpenChallenge={onOpenChallenge}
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
