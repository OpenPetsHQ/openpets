import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconClock,
  IconHeartFilled,
  IconLink,
  IconTrophy,
} from "@tabler/icons-react";

import { isPetChoiceRoundOpen, orderPetChoiceCandidates } from "../../../studio/feed-timeline.js";
import type { PetChoiceRound } from "../../../studio/studio-contract.js";
import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";

function formatCountdown(remainingSeconds: number): string {
  const safe = Math.max(0, Math.floor(remainingSeconds));
  const days = Math.floor(safe / 86400);
  const hours = String(Math.floor((safe % 86400) / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((safe % 3600) / 60)).padStart(2, "0");
  const seconds = String(safe % 60).padStart(2, "0");
  return `${days}d ${hours}:${minutes}:${seconds}`;
}

export function FeedBallotCard({
  round,
  viewerId,
  votingCandidateId,
  onVote,
  onCopyShareLink,
  onOpenDetails,
}: {
  readonly round: PetChoiceRound;
  readonly viewerId: string | null;
  readonly votingCandidateId: number | null;
  readonly onVote: (roundId: string, candidateId: number) => void;
  readonly onCopyShareLink: (roundId: string) => void;
  readonly onOpenDetails: (roundId: string) => void;
}) {
  const { t } = useI18n();
  const stripRef = useRef<HTMLDivElement>(null);
  const [nowSeconds, setNowSeconds] = useState(() => Date.now() / 1000);
  const isOpen = isPetChoiceRoundOpen(round, nowSeconds);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const timer = window.setInterval(() => {
      setNowSeconds(Date.now() / 1000);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isOpen]);

  const countdown = isOpen && round.closesAt !== null ? formatCountdown(round.closesAt - nowSeconds) : null;

  const orderedCandidates = useMemo(() => {
    const base = orderPetChoiceCandidates(round.candidates, round.id, viewerId);
    if (isOpen || round.winner === null) {
      return base;
    }
    return [...base].sort((left, right) => Number(right.id === round.winner) - Number(left.id === round.winner));
  }, [round.candidates, round.id, round.winner, viewerId, isOpen]);

  function scrollStrip(direction: -1 | 1): void {
    const node = stripRef.current;
    if (!node) return;
    node.scrollBy({ left: direction * node.clientWidth * 0.75, behavior: "smooth" });
  }

  return (
    <section className="cc-feed-ballot" aria-label={t("cc.feed.ballot.label")}>
      <header className="cc-feed-ballot-header">
        <div className="cc-feed-ballot-heading">
          <span className="cc-feed-eyebrow">
            <IconTrophy size={13} aria-hidden="true" />
            {t("cc.feed.ballot.badge")}
          </span>
          <h2>{isOpen ? t("cc.feed.ballot.titleOpen") : t("cc.feed.ballot.titleClosed")}</h2>
          <p className="cc-feed-ballot-sub">
            <span>{round.theme}</span>
            <span aria-hidden="true">·</span>
            <span>{t("cc.feed.ballot.totalVotes", { count: String(round.totalVotes) })}</span>
          </p>
        </div>

        <div className="cc-feed-ballot-actions">
          {countdown && (
            <span className="cc-feed-ballot-timer" aria-label={t("cc.feed.ballot.endsIn")}>
              <IconClock size={13} aria-hidden="true" />
              <span>{countdown}</span>
            </span>
          )}
          <Button
            variant="secondary"
            size="compact"
            icon={<IconLink size={14} />}
            onClick={() => onCopyShareLink(round.id)}
          >
            {t("cc.feed.share")}
          </Button>
        </div>
      </header>

      <div ref={stripRef} className="cc-feed-ballot-strip">
        {orderedCandidates.map((candidate, index) => {
          const isPicked = candidate.id === round.myVote;
          const isWinner = candidate.id === round.winner;
          const isSaving = votingCandidateId === candidate.id;
          const imageUrl = safeStudioMediaUrl(candidate.imageUrl ?? undefined);
          return (
            <button
              key={candidate.id}
              type="button"
              className={`cc-feed-ballot-option ${isPicked ? "is-picked" : ""} ${isWinner ? "is-winner" : ""}`}
              aria-pressed={isPicked}
              disabled={!isOpen || votingCandidateId !== null || isPicked}
              onClick={() => onVote(round.id, candidate.id)}
            >
              {isWinner && <span className="cc-feed-ballot-tag is-winner">{t("cc.feed.ballot.winner")}</span>}
              {!isWinner && isPicked && (
                <span className="cc-feed-ballot-tag is-picked">
                  <IconCheck size={11} aria-hidden="true" />
                  {t("cc.feed.ballot.yourVote")}
                </span>
              )}
              <div className="cc-feed-ballot-thumb">
                {imageUrl ? (
                  <img
                    src={imageUrl}
                    alt={candidate.name ?? t("cc.feed.ballot.candidateName", { number: String(candidate.id) })}
                    width={120}
                    height={120}
                    fetchPriority={index === 0 ? "high" : undefined}
                    loading={index > 3 ? "lazy" : undefined}
                  />
                ) : (
                  <div className="cc-feed-ballot-placeholder" aria-hidden="true" />
                )}
              </div>
              <span className="cc-feed-ballot-name">
                {candidate.name || t("cc.feed.ballot.candidateName", { number: String(candidate.id) })}
              </span>
              <span className="cc-feed-ballot-votes">
                <IconHeartFilled size={11} aria-hidden="true" />
                {isSaving ? t("cc.feed.ballot.saving") : candidate.votes}
              </span>
            </button>
          );
        })}
      </div>

      <footer className="cc-feed-ballot-footer">
        <span className="cc-feed-ballot-hint">
          {isOpen
            ? round.myVote !== null
              ? t("cc.feed.ballot.votedHint")
              : t("cc.feed.ballot.pickHint")
            : t("cc.feed.ballot.closedHint")}
        </span>
        <div className="cc-feed-ballot-nav">
          <button
            type="button"
            className="cc-feed-link-btn"
            onClick={() => onOpenDetails(round.id)}
          >
            {t("cc.feed.ballot.details")}
          </button>
          <button
            type="button"
            className="cc-feed-icon-btn"
            aria-label={t("cc.feed.previous")}
            onClick={() => scrollStrip(-1)}
          >
            <IconChevronLeft size={16} />
          </button>
          <button
            type="button"
            className="cc-feed-icon-btn"
            aria-label={t("cc.feed.next")}
            onClick={() => scrollStrip(1)}
          >
            <IconChevronRight size={16} />
          </button>
        </div>
      </footer>
    </section>
  );
}
