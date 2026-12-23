import React, { useState } from "react";
import {
  IconArrowRight,
  IconCheck,
  IconDownload,
  IconLink,
  IconPlus,
  IconRefresh,
  IconSparkles,
  IconTrophy,
  IconX,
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
import type { ResolvedAnnouncement } from "../../../updates/announcements-contract.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import type { GetPetsCardPet } from "../pets/GetPetsPage.js";
import { IllustratedEmpty, PageNotice } from "../shell/page-kit.js";
import { challengeThemeClass, resolveDesktopChallengeCover } from "./challenge-theme.js";
import { FeedBallotCard } from "./FeedBallotCard.js";
import { FeedItemCard } from "./FeedItemCard.js";
import { MotionDropsCard } from "./MotionDropsCard.js";

/**
 * Clean bounded single-column stream for Community -> Feed (`max-width: 720px`):
 * - Optional slim 1-row dismissible release strip linking to Updates
 * - Active non-announcement hero (unvoted Pet Vote or unentered Challenge)
 * - Chronological community moments, payoffs, and limited drops.
 */
export function FeedStreamTab({
  api,
  timeline,
  latestReleaseAnnouncement,
  session,
  loading,
  loadingMore,
  nextCursor,
  communityError,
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
  onInstallCatalogPet,
  onClaimCatalogPet,
  onOpenPet,
  onBrowseAllPets,
  onOpenChallenge,
  onEnterChallenge,
  onOpenPetVoteTab,
  onOpenUpdatesTab,
  onPostMoment,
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
  readonly latestReleaseAnnouncement: ResolvedAnnouncement | null;
  readonly session: StudioSessionSnapshot | null;
  readonly loading: boolean;
  readonly loadingMore: boolean;
  readonly nextCursor: number | null;
  readonly communityError: string | null;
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
  readonly onInstallCatalogPet: (petId: string) => void;
  readonly onClaimCatalogPet?: (targetKey: string) => void;
  readonly onOpenPet: (petId: string) => void;
  readonly onBrowseAllPets: () => void;
  readonly onOpenChallenge: (slug: string) => void;
  readonly onEnterChallenge: (challenge: StudioChallengeSummary) => void;
  readonly onOpenPetVoteTab: () => void;
  readonly onOpenUpdatesTab: () => void;
  readonly onPostMoment: () => void;
  readonly onOpenCreator: (username: string) => void;
  readonly onToggleHeart: (kind: StudioHeartTargetKind, id: string, nextOn: boolean) => void;
  readonly onOpenComments: (kind: StudioCommentTargetKind, id: string, title: string) => void;
  readonly onInstallCommunityPet: (projectId: string, name: string) => void;
  readonly onInstallPlugin: (pluginId: string) => void;
  readonly onDeleteMoment: (momentId: string) => void;
  readonly onReport: (kind: StudioReportTargetKind, id: string) => void;
  readonly onLoadMore: () => void;
}) {
  const { t } = useI18n();
  const [dismissedReleaseId, setDismissedReleaseId] = useState<string | null>(null);

  const releaseStripPost = timeline.hero?.kind === "announcement"
    ? timeline.hero.post
    : latestReleaseAnnouncement;
  const showReleaseStrip = Boolean(releaseStripPost && releaseStripPost.id !== dismissedReleaseId);

  // Full official announcement cards live exclusively in the Updates tab.
  const streamEntries = timeline.entries.filter((entry) => entry.kind !== "announcement");
  const hasInteractiveHero = timeline.hero !== null && timeline.hero.kind !== "announcement";

  return (
    <div className="cc-feed-stream">
      {communityError && (
        <PageNotice tone="warning">
          <div className="cc-feed-offline-notice">
            <span>{communityError}</span>
            <Button variant="secondary" size="compact" icon={<IconRefresh size={14} />} onClick={onRetryCommunity}>
              {t("cc.feed.retry")}
            </Button>
          </div>
        </PageNotice>
      )}

      {showReleaseStrip && releaseStripPost && (
        <div className="cc-feed-release-strip" role="region" aria-label={releaseStripPost.title}>
          <span className="cc-feed-release-pill">
            <IconSparkles size={12} aria-hidden="true" />
            {releaseStripPost.version
              ? `v${releaseStripPost.version.replace(/^v/i, "")}`
              : releaseStripPost.eyebrow}
          </span>
          <span className="cc-feed-release-title">{releaseStripPost.title}</span>
          <button
            type="button"
            className="cc-feed-link-btn"
            onClick={onOpenUpdatesTab}
          >
            {t("cc.feed.releaseStrip.readNotes")}
            <IconArrowRight size={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="cc-feed-icon-btn"
            aria-label={t("cc.feed.close")}
            title={t("cc.feed.close")}
            onClick={() => setDismissedReleaseId(releaseStripPost.id)}
          >
            <IconX size={14} />
          </button>
        </div>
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
                  variant="secondary"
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
                <button
                  type="button"
                  className="cc-feed-icon-btn"
                  aria-label={t("cc.feed.share")}
                  title={t("cc.feed.share")}
                  onClick={() => onCopyShareLink({ kind: "challenge", slug: challenge.slug })}
                >
                  <IconLink size={15} />
                </button>
              </div>
            </div>
          </section>
        );
      })()}

      {loading && streamEntries.length === 0 ? (
        <div className="cc-feed-skeleton-list" aria-busy="true" aria-label={t("cc.feed.loading")}>
          {[false, false, true].map((short, index) => (
            <div key={index} className={`cc-feed-skeleton-card ${short ? "is-short" : ""}`} aria-hidden="true">
              <div className="cc-feed-skel-head">
                <span className="cc-skeleton cc-feed-skel-avatar" />
                <div className="cc-feed-skel-meta">
                  <span className="cc-skeleton cc-feed-skel-name" />
                  <span className="cc-skeleton cc-feed-skel-sub" />
                </div>
              </div>
              <span className="cc-skeleton cc-feed-skel-line" />
              {!short && <span className="cc-skeleton cc-feed-skel-media" />}
            </div>
          ))}
        </div>
      ) : streamEntries.length === 0 && !hasInteractiveHero ? (
        <IllustratedEmpty
          art={communityError ? "empty-offline" : "empty-community"}
          title={t("cc.feed.stream.emptyTitle")}
          body={t("cc.feed.stream.emptyBody")}
          actions={(
            <div className="cc-actions">
              <Button variant="secondary" size="compact" icon={<IconPlus size={14} />} onClick={onPostMoment}>
                {t("cc.feed.postMoment")}
              </Button>
              {communityError && (
                <Button variant="secondary" size="compact" icon={<IconRefresh size={14} />} onClick={onRetryCommunity}>
                  {t("cc.feed.retry")}
                </Button>
              )}
            </div>
          )}
        />
      ) : (
        streamEntries.map((entry) => {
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
                      variant="secondary"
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
          if (entry.kind !== "community") {
            return null;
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
