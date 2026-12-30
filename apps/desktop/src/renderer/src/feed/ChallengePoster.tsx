import React from "react";

import type { StudioChallengeSummary } from "../../../studio/studio-contract.js";
import { useI18n } from "../i18n.js";
import { challengeWinnerPicture, resolveChallengeArt } from "./challenge-art.js";
import { formatDay, formatTimeLeft } from "./time-left.js";

export function prizeText(
  challenge: Pick<StudioChallengeSummary, "prizeLabel" | "prizeCredits">,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  const credits = challenge.prizeCredits > 0
    ? t("cc.feed.challenges.bonusCredits", { count: challenge.prizeCredits })
    : "";
  return [challenge.prizeLabel, credits].filter(Boolean).join(" ");
}

function statusText(
  challenge: StudioChallengeSummary,
  nowSeconds: number,
  locale: string,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  if (challenge.status === "active") {
    return formatTimeLeft(challenge.endsAt - nowSeconds, t);
  }
  if (challenge.status === "judging") {
    return t("cc.feed.challenges.judgingBadge");
  }
  if (challenge.status === "upcoming") {
    return t("cc.feed.challenges.upcomingBadge");
  }
  return `${t("cc.feed.challenges.finished")} · ${formatDay(challenge.endsAt, locale)}`;
}

/**
 * One challenge as an event poster: what to make, what you win, how long is
 * left, and a big trophy. On the challenge's own page it is the opening scene,
 * and once the challenge is decided the winner takes the prize's place.
 */
export function ChallengePoster({ challenge, nowSeconds, onOpen, onOpenCreator, children }: {
  readonly challenge: StudioChallengeSummary;
  readonly nowSeconds: number;
  /** Opens the challenge's page; left out on that page itself. */
  readonly onOpen?: () => void;
  readonly onOpenCreator?: (username: string) => void;
  /** The poster's action. */
  readonly children?: React.ReactNode;
}) {
  const { t, locale } = useI18n();
  const art = resolveChallengeArt(challenge);
  const prize = prizeText(challenge, t);
  const winner = onOpen ? null : challenge.winner;
  const winnerPictureUrl = winner ? challengeWinnerPicture(challenge) : undefined;
  const image = <img src={art.imageUrl} alt="" className={`is-${art.kind}`} />;

  return (
    <article className={`cc-poster ${art.toneClass} ${onOpen ? "" : "is-hero"} ${winnerPictureUrl ? "has-winner" : ""}`}>
      <div className="cc-poster-body">
        <span className="cc-poster-status">{statusText(challenge, nowSeconds, locale, t)}</span>
        <h2>
          {onOpen
            ? <button type="button" onClick={onOpen}>{challenge.title}</button>
            : challenge.title}
        </h2>
        <p className="cc-poster-task">{challenge.tagline || challenge.description}</p>
        {winner && (
          <p className="cc-poster-prize">
            <span>{t("cc.feed.challenges.wonBy")}</span>
            <button type="button" onClick={() => onOpenCreator?.(winner.user.username)}>
              {winner.user.name || winner.user.username}
            </button>
          </p>
        )}
        {!winner && prize && (
          <p className="cc-poster-prize">
            <span>{t("cc.feed.challenges.youWin")}</span>
            <strong>{prize}</strong>
          </p>
        )}
        <div className="cc-poster-actions">
          {children}
          {challenge.entries > 0 && (
            <span>
              {challenge.entries === 1
                ? t("cc.feed.challenges.entryCountOne")
                : t("cc.feed.challenges.entryCount", { count: String(challenge.entries) })}
            </span>
          )}
        </div>
      </div>
      {onOpen
        ? (
          <button type="button" className="cc-poster-art" tabIndex={-1} aria-hidden="true" onClick={onOpen}>
            {image}
          </button>
        )
        : (
          <div className="cc-poster-art">
            {image}
            {winnerPictureUrl && <img src={winnerPictureUrl} alt="" className="cc-winner-photo" />}
          </div>
        )}
    </article>
  );
}
