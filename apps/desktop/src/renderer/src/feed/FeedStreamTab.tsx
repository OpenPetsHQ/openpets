import React, { useEffect, useRef } from "react";
import { IconPlus, IconRefresh } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { PetInstallProgress } from "../../../pets/pet-installation.js";
import type { FeedStreamEntry } from "../../../studio/feed-timeline.js";
import type {
  PetChoiceRound,
  ShareLinkTarget,
  StudioChallengeSummary,
  StudioCommentTargetKind,
  StudioHeartTargetKind,
  StudioReportTargetKind,
  StudioSessionSnapshot,
} from "../../../studio/studio-contract.js";
import type { ResolvedAnnouncement } from "../../../updates/announcements-contract.js";
import { PetPreviewCard, safeStudioMediaUrl } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { PawTrail } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";
import type { GetPetsCardPet } from "../pets/GetPetsPage.js";
import { IllustratedEmpty, PageNotice } from "../shell/page-kit.js";
import { FeedCardSkeletons } from "./FeedCardSkeletons.js";
import { FeedHappeningNow, FeedVoteStrip } from "./FeedHappeningNow.js";
import { FeedItemCard } from "./FeedItemCard.js";
import type { PetLinkTarget } from "./PetLink.js";
import { MotionDropsCard } from "./MotionDropsCard.js";
import { NextPage } from "./NextPage.js";
import { PetChoiceWinnerCard, PhotoPrizeCard } from "./WinnerCards.js";
import { petTone } from "../pets/pet-tone.js";

/** Start loading the next page well before the reader reaches the last post. */

/**
 * Community -> Feed: one column of posts that keeps loading, with everything
 * live ("Happening now") in a second column that stays put while scrolling.
 */
export function FeedStreamTab({
  api,
  entries,
  openRound,
  activeChallenges,
  latestUpdate,
  suggestedPets,
  session,
  loading,
  loadingMore,
  loadMoreFailed,
  nextCursor,
  communityError,
  petInstallBusy,
  installProgress,
  claimingTargetKey,
  installedPetIds,
  installedPluginIds,
  installingId,
  heartBusyKey,
  onRetryCommunity,
  onCopyShareLink,
  onInstallCatalogPet,
  onClaimCatalogPet,
  onOpenPet,
  onOpenPlugin,
  onBrowseAllPets,
  onOpenChallenge,
  onOpenPetVoteTab,
  onOpenUpdatesTab,
  onOpenCreators,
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
  readonly entries: readonly FeedStreamEntry<GetPetsCardPet>[];
  readonly openRound: PetChoiceRound | null;
  readonly activeChallenges: readonly StudioChallengeSummary[];
  readonly latestUpdate: ResolvedAnnouncement | null;
  readonly suggestedPets: readonly GetPetsCardPet[];
  readonly session: StudioSessionSnapshot | null;
  readonly loading: boolean;
  readonly loadingMore: boolean;
  readonly loadMoreFailed: boolean;
  readonly nextCursor: number | null;
  readonly communityError: string | null;
  readonly petInstallBusy: boolean;
  readonly installProgress: PetInstallProgress | null;
  readonly claimingTargetKey?: string | null;
  readonly installedPetIds: ReadonlySet<string>;
  readonly installedPluginIds: ReadonlySet<string>;
  readonly installingId: string | null;
  readonly heartBusyKey: string | null;
  readonly onRetryCommunity: () => void;
  readonly onCopyShareLink: (target: ShareLinkTarget) => void;
  readonly onInstallCatalogPet: (petId: string) => void;
  readonly onClaimCatalogPet?: (targetKey: string) => void;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
  readonly onOpenPlugin: (pluginId: string) => void;
  readonly onBrowseAllPets: () => void;
  readonly onOpenChallenge: (slug: string) => void;
  readonly onOpenPetVoteTab: () => void;
  readonly onOpenUpdatesTab: () => void;
  readonly onOpenCreators: () => void;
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
  const viewerId = session?.user?.id ?? null;
  const reachedEnd = !loading && !communityError && nextCursor === null && entries.length > 0;

  function openCatalogPet(petId: string): void {
    onOpenPet({ source: "catalog", id: petId });
  }

  function renderEntry(entry: FeedStreamEntry<GetPetsCardPet>): React.ReactNode {
    switch (entry.kind) {
      case "community":
        return (
          <FeedItemCard
            key={entry.key}
            item={entry.item}
            activeChallenges={activeChallenges}
            installedPetIds={installedPetIds}
            installedPluginIds={installedPluginIds}
            installingId={installingId}
            heartBusyKey={heartBusyKey}
            onToggleHeart={onToggleHeart}
            onOpenComments={onOpenComments}
            onInstallCommunityPet={onInstallCommunityPet}
            onInstallPlugin={onInstallPlugin}
            onCopyShareLink={onCopyShareLink}
            onOpenCreator={onOpenCreator}
            onOpenChallenge={onOpenChallenge}
            onOpenPet={onOpenPet}
            onOpenPlugin={onOpenPlugin}
            onDeleteMoment={onDeleteMoment}
            onReport={onReport}
          />
        );
      case "pet-choice-result":
        return (
          <PetChoiceWinnerCard
            key={entry.key}
            round={entry.round}
            installedPetIds={installedPetIds}
            installingId={installingId}
            onInstallCommunityPet={onInstallCommunityPet}
            onOpenPet={onOpenPet}
          />
        );
      case "challenge-payoff":
        return (
          <PhotoPrizeCard
            key={entry.key}
            challenge={entry.challenge}
            installedPetIds={installedPetIds}
            installingId={installingId}
            onInstallCommunityPet={onInstallCommunityPet}
            onOpenPet={onOpenPet}
          />
        );
      case "motion-drops":
        return (
          <MotionDropsCard
            key={entry.key}
            pets={entry.pets}
            busy={petInstallBusy}
            installProgress={installProgress}
            claimingTargetKey={claimingTargetKey ?? null}
            onInstallPet={onInstallCatalogPet}
            onClaimPet={onClaimCatalogPet}
            onOpenPet={openCatalogPet}
            onCopyShareLink={(petId) => onCopyShareLink({ kind: "catalog-pet", id: petId })}
            onBrowseAll={onBrowseAllPets}
          />
        );
    }
  }

  function renderPosts(): React.ReactNode {
    if (entries.length > 0) {
      return entries.map(renderEntry);
    }
    if (loading) {
      return <FeedCardSkeletons count={2} />;
    }
    return (
      <IllustratedEmpty
        art={communityError ? "empty-offline" : "empty-community"}
        title={t("cc.feed.stream.emptyTitle")}
        body={t("cc.feed.stream.emptyBody")}
      />
    );
  }

  return (
    <div className="cc-feed-layout">
      <div className="cc-feed-columns">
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

          {openRound && <FeedVoteStrip round={openRound} viewerId={viewerId} onOpen={onOpenPetVoteTab} />}
          <PostPrompt avatarUrl={session?.user?.avatarUrl ?? null} onPost={onPostMoment} />

          {renderPosts()}

          {nextCursor !== null && entries.length > 0 && (
            <NextPage
              cursor={nextCursor}
              loading={loadingMore}
              failed={loadMoreFailed}
              onLoadMore={onLoadMore}
            />
          )}
          {reachedEnd && <FeedEnd pets={suggestedPets} onOpenPet={openCatalogPet} />}
        </div>

        <FeedHappeningNow
          openRound={openRound}
          viewerId={viewerId}
          challenges={activeChallenges}
          latestUpdate={latestUpdate}
          onOpenPetVote={onOpenPetVoteTab}
          onOpenChallenge={onOpenChallenge}
          onOpenUpdates={onOpenUpdatesTab}
          onOpenCreators={onOpenCreators}
        />
      </div>
    </div>
  );
}

function PostPrompt({ avatarUrl, onPost }: { readonly avatarUrl: string | null; readonly onPost: () => void }) {
  const { t } = useI18n();
  const safeAvatar = safeStudioMediaUrl(avatarUrl ?? undefined);
  return (
    <div className="cc-feed-prompt">
      {safeAvatar && <img src={safeAvatar} alt="" className="cc-feed-avatar" />}
      <button type="button" className="cc-feed-prompt-text" onClick={onPost}>
        {t("cc.feed.prompt.text")}
      </button>
      <Button variant="primary" size="compact" icon={<IconPlus size={14} />} onClick={onPost}>
        {t("cc.feed.prompt.post")}
      </Button>
    </div>
  );
}

function FeedEnd({ pets, onOpenPet }: {
  readonly pets: readonly GetPetsCardPet[];
  readonly onOpenPet: (petId: string) => void;
}) {
  const { t } = useI18n();
  return (
    <section className="cc-feed-end">
      <h2>{t("cc.feed.end.title")}</h2>
      {pets.length > 0 && (
        <>
          <p>{t("cc.feed.end.body")}</p>
          <div className="cc-feed-end-pets">
            {pets.map((pet) => (
              <button key={pet.id} type="button" onClick={() => onOpenPet(pet.id)}>
                <span className="cc-feed-end-art" data-pet-tone={petTone(pet)}>
                  <PetPreviewCard
                    src={pet.previewClip ?? pet.preview ?? pet.spritesheet}
                    label={pet.displayName}
                    previewFormat={pet.previewFormat ?? "image"}
                    previewWidth={pet.previewWidth}
                    previewHeight={pet.previewHeight}
                    spriteLayout={pet.spriteLayout}
                    size="detail"
                  />
                </span>
                <strong>{pet.displayName}</strong>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
