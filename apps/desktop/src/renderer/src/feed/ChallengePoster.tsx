import React from "react";

import type { StudioChallengeSummary } from "../../../studio/studio-contract.js";
import { useI18n } from "../i18n.js";
import { resolveChallengeArt } from "./challenge-art.js";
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

/** How long is left, or where a challenge that takes no entries stands. */
export function challengeStatusText(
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
 * One running challenge as an event poster: what to make, what you win, how
 * long is left, and a big trophy.
 */
export function ChallengePoster({ challenge, nowSeconds, onOpen, children }: {
  readonly challenge: StudioChallengeSummary;
  readonly nowSeconds: number;
  /** Opens the challenge's page. */
  readonly onOpen: () => void;
  /** The poster's action. */
  readonly children?: React.ReactNode;
}) {
  const { t, locale } = useI18n();
  const art = resolveChallengeArt(challenge);
  const prize = prizeText(challenge, t);

  return (
    <article className={`cc-poster ${art.toneClass}`}>
      <div className="cc-poster-body">
        <span className="cc-poster-status">{challengeStatusText(challenge, nowSeconds, locale, t)}</span>
        <h2><button type="button" onClick={onOpen}>{challenge.title}</button></h2>
        <p className="cc-poster-task">{challenge.tagline || challenge.description}</p>
        {prize && (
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
      <button type="button" className="cc-poster-art" tabIndex={-1} aria-hidden="true" onClick={onOpen}>
        <img src={art.imageUrl} alt="" className={`is-${art.kind}`} />
      </button>
    </article>
  );
}
