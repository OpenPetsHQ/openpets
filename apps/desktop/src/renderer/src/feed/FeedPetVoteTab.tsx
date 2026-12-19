import React, { useMemo } from "react";
import { IconArrowRight, IconCheck, IconDownload, IconSparkles, IconTrophy } from "@tabler/icons-react";

import { isPetChoiceRoundOpen } from "../../../studio/feed-timeline.js";
import type { PetChoiceRound, StudioChallengeSummary } from "../../../studio/studio-contract.js";
import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { FeedBallotCard } from "./FeedBallotCard.js";

export function FeedPetVoteTab({
  rounds,
  pastChallenges,
  viewerId,
  votingCandidateId,
  installedPetIds,
  installingId,
  onVote,
  onCopyShareLink,
  onOpenRoundDetails,
  onInstallCommunityPet,
  onOpenFeedbackPets,
}: {
  readonly rounds: readonly PetChoiceRound[];
  readonly pastChallenges: readonly StudioChallengeSummary[];
  readonly viewerId: string | null;
  readonly votingCandidateId: number | null;
  readonly installedPetIds: ReadonlySet<string>;
  readonly installingId: string | null;
  readonly onVote: (roundId: string, candidateId: number) => void;
  readonly onCopyShareLink: (roundId: string) => void;
  readonly onOpenRoundDetails: (roundId: string) => void;
  readonly onInstallCommunityPet: (projectId: string, name: string) => void;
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

  const payoffPhoto = useMemo(
    () =>
      pastChallenges.find(
        (item) => item.winner !== null && item.photoPrize !== null && Boolean(item.photoPrize.projectId),
      ) ?? null,
    [pastChallenges],
  );

  return (
    <div className="cc-pet-vote-tab">
      {activeRound ? (
        <FeedBallotCard
          round={activeRound}
          viewerId={viewerId}
          votingCandidateId={votingCandidateId}
          onVote={onVote}
          onCopyShareLink={onCopyShareLink}
          onOpenDetails={onOpenRoundDetails}
        />
      ) : (
        <div className="cc-challenges-empty">
          <IconTrophy size={26} aria-hidden="true" />
          <strong>{t("cc.feed.petVote.noActiveTitle")}</strong>
          <p>{t("cc.feed.petVote.noActiveBody")}</p>
        </div>
      )}

      {/* Payoff celebration when a community-voted pet or photo prize ships */}
      {payoffPhoto && payoffPhoto.photoPrize?.projectId && (
        <section className="cc-payoff-banner">
          <div className="cc-payoff-copy">
            <span className="cc-feed-eyebrow is-challenge">
              <IconSparkles size={12} aria-hidden="true" />
              {t("cc.feed.petVote.payoffBadge")}
            </span>
            <h3>
              {t("cc.feed.petVote.payoffTitle", {
                name: payoffPhoto.winner?.user.name || payoffPhoto.title,
              })}
            </h3>
            <p>{t("cc.feed.petVote.payoffBody")}</p>
          </div>
          {installedPetIds.has(payoffPhoto.photoPrize.projectId) ? (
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
              onClick={() =>
                onInstallCommunityPet(
                  payoffPhoto.photoPrize!.projectId!,
                  payoffPhoto.winner?.user.name || payoffPhoto.title,
                )
              }
            >
              {t("cc.feed.installPet")}
            </Button>
          )}
        </section>
      )}

      {pastRounds.length > 0 && (
        <section className="cc-challenges-lane">
          <h3 className="cc-challenges-lane-title">{t("cc.feed.petVote.pastWinners")}</h3>
          <div className="cc-pet-vote-winners-grid">
            {pastRounds.map((round) => {
              const winner = round.candidates.find((c) => c.id === round.winner) ?? null;
              const winnerImg = safeStudioMediaUrl(winner?.imageUrl ?? undefined);
              const projectId = round.projectId;
              const isInstalled = projectId ? installedPetIds.has(projectId) : false;
              const winnerName = winner?.name || t("cc.feed.ballot.candidateName", { number: String(round.winner ?? 0) });
              return (
                <article key={round.id} className="cc-pet-vote-winner-card">
                  <div className="cc-pet-vote-winner-thumb">
                    {winnerImg ? (
                      <img src={winnerImg} alt={winnerName} width={76} height={76} loading="lazy" />
                    ) : (
                      <IconTrophy size={24} aria-hidden="true" />
                    )}
                  </div>
                  <div className="cc-pet-vote-winner-info">
                    <span className="cc-feed-muted">{round.theme}</span>
                    <strong>{winnerName}</strong>
                    <span className="cc-feed-muted">
                      {t("cc.feed.ballot.totalVotes", { count: String(round.totalVotes) })}
                    </span>
                  </div>
                  <div className="cc-pet-vote-winner-action">
                    {projectId ? (
                      isInstalled ? (
                        <span className="cc-feed-installed-chip">
                          <IconCheck size={13} aria-hidden="true" />
                          {t("cc.feed.installed")}
                        </span>
                      ) : (
                        <Button
                          variant="primary"
                          size="compact"
                          icon={<IconDownload size={13} />}
                          disabled={installingId !== null}
                          onClick={() => onInstallCommunityPet(projectId, winnerName)}
                        >
                          {t("cc.feed.installPet")}
                        </Button>
                      )
                    ) : (
                      <span className="cc-feed-pill-subtle">{t("cc.feed.petVote.generating")}</span>
                    )}
                  </div>
                </article>
              );
            })}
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
