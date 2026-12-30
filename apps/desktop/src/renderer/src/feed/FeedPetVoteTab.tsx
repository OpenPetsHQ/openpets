import React, { useMemo } from "react";
import { IconArrowRight, IconRefresh } from "@tabler/icons-react";

import { isPetChoiceRoundOpen } from "../../../studio/feed-timeline.js";
import type { PetChoiceRound } from "../../../studio/studio-contract.js";
import { Button } from "../components/ui/Button.js";
import { TileSkeletons } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";
import { IllustratedEmpty, PageNotice } from "../shell/page-kit.js";
import { FeedBallotCard } from "./FeedBallotCard.js";
import type { PetLinkTarget } from "./PetLink.js";
import { PastVoteWinner } from "./WinnerCards.js";

export function FeedPetVoteTab({
  rounds,
  loading = false,
  error = null,
  viewerId,
  votingCandidateId,
  installedPetIds,
  installingId,
  onRetry,
  onVote,
  onCopyShareLink,
  onInstallCommunityPet,
  onOpenPet,
  onOpenFeedbackPets,
}: {
  readonly rounds: readonly PetChoiceRound[];
  readonly loading?: boolean;
  readonly error?: string | null;
  readonly viewerId: string | null;
  readonly votingCandidateId: number | null;
  readonly installedPetIds: ReadonlySet<string>;
  readonly installingId: string | null;
  readonly onRetry?: () => void;
  readonly onVote: (roundId: string, candidateId: number) => void;
  readonly onCopyShareLink: (roundId: string) => void;
  readonly onInstallCommunityPet: (projectId: string, name: string) => void;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
  readonly onOpenFeedbackPets: () => void;
}) {
  const { t } = useI18n();
  const nowSeconds = Date.now() / 1000;

  const activeRound = useMemo(
    () => rounds.find((round) => isPetChoiceRoundOpen(round, nowSeconds)) ?? null,
    [rounds, nowSeconds],
  );
  const pastRounds = useMemo(
    () =>
      rounds
        .filter((round) => round.id !== activeRound?.id && round.winner !== null)
        .sort((left, right) => (right.closesAt ?? right.opensAt ?? 0) - (left.closesAt ?? left.opensAt ?? 0)),
    [rounds, activeRound],
  );

  if (loading && rounds.length === 0) {
    return (
      <TileSkeletons count={2} className="cc-posters" label={t("cc.feed.loading")} />
    );
  }

  return (
    <div className="cc-pet-vote-tab">
      {error && (
        <PageNotice tone="warning">
          <div className="cc-feed-offline-notice">
            <span>{error}</span>
            {onRetry && (
              <Button variant="secondary" size="compact" icon={<IconRefresh size={14} />} onClick={onRetry}>
                {t("cc.feed.retry")}
              </Button>
            )}
          </div>
        </PageNotice>
      )}

      {activeRound ? (
        <FeedBallotCard
          round={activeRound}
          viewerId={viewerId}
          votingCandidateId={votingCandidateId}
          onVote={onVote}
          onCopyShareLink={onCopyShareLink}
        />
      ) : (
        <IllustratedEmpty
          art="empty-vote"
          title={t("cc.feed.petVote.noActiveTitle")}
          body={t("cc.feed.petVote.noActiveBody")}
        />
      )}

      {pastRounds.length > 0 && (
        <section className="cc-challenges-lane">
          <h2 className="cc-challenges-lane-title">{t("cc.feed.petVote.pastWinners")}</h2>
          <div className="cc-vote-winners">
            {pastRounds.map((round) => (
              <PastVoteWinner
                key={round.id}
                round={round}
                installedPetIds={installedPetIds}
                installingId={installingId}
                onInstallCommunityPet={onInstallCommunityPet}
                onOpenPet={onOpenPet}
              />
            ))}
          </div>
        </section>
      )}

      <footer className="cc-pet-vote-footer">
        <span>{t("cc.feed.petVote.suggestPrompt")}</span>
        <button type="button" className="cc-feed-link-btn" onClick={onOpenFeedbackPets}>
          {t("cc.feed.petVote.suggestLink")}
          <IconArrowRight size={13} aria-hidden="true" />
        </button>
      </footer>
    </div>
  );
}
