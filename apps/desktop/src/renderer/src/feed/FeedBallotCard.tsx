import React, { useMemo } from "react";
import { IconCheck, IconHeartFilled } from "@tabler/icons-react";

import autumnStage from "../../../../assets/vote-stages/autumn.webp";
import halloweenStage from "../../../../assets/vote-stages/halloween.webp";
import loveStage from "../../../../assets/vote-stages/love.webp";
import newYearStage from "../../../../assets/vote-stages/new-year.webp";
import springStage from "../../../../assets/vote-stages/spring.webp";
import summerStage from "../../../../assets/vote-stages/summer.webp";
import winterStage from "../../../../assets/vote-stages/winter.webp";
import { orderPetChoiceCandidates } from "../../../studio/feed-timeline.js";
import type { PetChoiceCandidate, PetChoiceRound } from "../../../studio/studio-contract.js";
import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { useI18n } from "../i18n.js";
import { formatTimeLeft, useMinuteClock } from "./time-left.js";
import { voteSeason, type VoteSeason } from "./vote-season.js";

const STAGE_IMAGES: Readonly<Record<VoteSeason, string>> = {
  autumn: autumnStage,
  halloween: halloweenStage,
  love: loveStage,
  "new-year": newYearStage,
  spring: springStage,
  summer: summerStage,
  winter: winterStage,
};

/** The open weekly Pet Vote, on a stage dressed for the season. */
export function FeedBallotCard({
  round,
  viewerId,
  votingCandidateId,
  onVote,
  onCopyShareLink,
}: {
  readonly round: PetChoiceRound;
  readonly viewerId: string | null;
  readonly votingCandidateId: number | null;
  readonly onVote: (roundId: string, candidateId: number) => void;
  readonly onCopyShareLink: (roundId: string) => void;
}) {
  const { t } = useI18n();
  const nowSeconds = useMinuteClock();
  const picked = round.candidates.find((candidate) => candidate.id === round.myVote) ?? null;
  const hasVoted = picked !== null;
  const candidates = useMemo(
    () => orderPetChoiceCandidates(round.candidates, round.id, viewerId),
    [round.candidates, round.id, viewerId],
  );

  const season = voteSeason(round.opensAt ?? nowSeconds);

  return (
    <section className={`cc-ballot is-${season}`} aria-label={t("cc.feed.ballot.label")}>
      <header className="cc-ballot-stage">
        <img src={STAGE_IMAGES[season]} alt="" />
        <div className="cc-ballot-heading">
          <span>{round.theme}</span>
          <h2>{t("cc.feed.ballot.titleOpen")}</h2>
          <p>
            {round.closesAt !== null && formatTimeLeft(round.closesAt - nowSeconds, t)}
            {picked && ` · ${t("cc.feed.now.votedFor", { name: candidateName(picked, t) })}`}
          </p>
        </div>
      </header>

      <div className="cc-ballot-grid">
        {candidates.map((candidate, index) => (
          <BallotOption
            key={candidate.id}
            candidate={candidate}
            eager={index < 5}
            isPicked={candidate.id === round.myVote}
            isSaving={candidate.id === votingCandidateId}
            showVotes={hasVoted}
            disabled={votingCandidateId !== null}
            onPick={() => onVote(round.id, candidate.id)}
          />
        ))}
      </div>

      <footer className="cc-ballot-footer">
        <span>{hasVoted ? t("cc.feed.ballot.votedHint") : t("cc.feed.ballot.pickHint")}</span>
        <button type="button" onClick={() => onCopyShareLink(round.id)}>
          {t("cc.feed.share")}
        </button>
      </footer>
    </section>
  );
}

function candidateName(
  candidate: PetChoiceCandidate,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  return candidate.name || t("cc.feed.ballot.candidateName", { number: String(candidate.id) });
}

function BallotOption({
  candidate,
  eager,
  isPicked,
  isSaving,
  showVotes,
  disabled,
  onPick,
}: {
  readonly candidate: PetChoiceCandidate;
  readonly eager: boolean;
  readonly isPicked: boolean;
  readonly isSaving: boolean;
  /** Counts stay hidden until the viewer votes, so they don't sway the pick. */
  readonly showVotes: boolean;
  readonly disabled: boolean;
  readonly onPick: () => void;
}) {
  const { t } = useI18n();
  const imageUrl = safeStudioMediaUrl(candidate.imageUrl ?? undefined);
  const name = candidateName(candidate, t);

  return (
    <button
      type="button"
      className={`cc-ballot-option ${isPicked ? "is-picked" : ""}`}
      aria-pressed={isPicked}
      disabled={disabled || isPicked}
      onClick={onPick}
    >
      <span className="cc-ballot-art">
        {imageUrl && <img src={imageUrl} alt="" loading={eager ? undefined : "lazy"} />}
      </span>
      <span className="cc-ballot-caption">
        <strong>{name}</strong>
        <BallotOptionStatus
          isPicked={isPicked}
          isSaving={isSaving}
          votes={showVotes ? candidate.votes : null}
        />
      </span>
    </button>
  );
}

function BallotOptionStatus({ isPicked, isSaving, votes }: {
  readonly isPicked: boolean;
  readonly isSaving: boolean;
  readonly votes: number | null;
}) {
  const { t } = useI18n();
  if (isSaving) {
    return <span className="cc-ballot-status is-action">{t("cc.feed.ballot.saving")}</span>;
  }
  if (votes === null) {
    return <span className="cc-ballot-status is-action">{t("cc.feed.ballot.votePill")}</span>;
  }
  if (!isPicked && votes === 0) {
    return null;
  }
  return (
    <span className={`cc-ballot-status ${isPicked ? "is-action" : ""}`}>
      {isPicked
        ? <IconCheck size={13} aria-label={t("cc.feed.ballot.votedPill")} />
        : <IconHeartFilled size={12} aria-hidden="true" />}
      {votes}
    </span>
  );
}
