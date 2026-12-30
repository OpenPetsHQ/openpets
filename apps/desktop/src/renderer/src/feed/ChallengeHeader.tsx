import React from "react";

import type { StudioChallengeSummary } from "../../../studio/studio-contract.js";
import { useI18n } from "../i18n.js";
import { challengeWinnerPicture, resolveChallengeArt } from "./challenge-art.js";
import { challengeStatusText, prizeText } from "./ChallengePoster.js";

/**
 * The top of a challenge's own page: what it is, and either what you win or who
 * won. It has the challenge's color until the challenge is over.
 */
export function ChallengeHeader({ challenge, nowSeconds, onOpenCreator, children }: {
  readonly challenge: StudioChallengeSummary;
  readonly nowSeconds: number;
  readonly onOpenCreator: (username: string) => void;
  /** The challenge's action. */
  readonly children?: React.ReactNode;
}) {
  const { t, locale } = useI18n();
  const art = resolveChallengeArt(challenge);
  const prize = prizeText(challenge, t);
  const { winner } = challenge;
  const winnerPictureUrl = challengeWinnerPicture(challenge);
  const isOver = winner !== null || !["active", "judging", "upcoming"].includes(challenge.status);

  return (
    <header className={`cc-challenge-header ${isOver ? "is-over" : art.toneClass}`}>
      <img src={art.imageUrl} alt="" className={`cc-challenge-header-art is-${art.kind}`} />
      <div className="cc-challenge-header-copy">
        <span className="cc-challenge-header-status">{challengeStatusText(challenge, nowSeconds, locale, t)}</span>
        <h2>{challenge.title}</h2>
        <p>{challenge.tagline || challenge.description}</p>
      </div>
      <div className="cc-challenge-header-side">
        {winner && (
          <div className="cc-challenge-winner">
            {winnerPictureUrl && <img src={winnerPictureUrl} alt="" />}
            <div>
              <span>{t("cc.feed.challenges.wonBy")}</span>
              <button type="button" onClick={() => onOpenCreator(winner.user.username)}>
                {winner.user.name || winner.user.username}
              </button>
            </div>
          </div>
        )}
        {!winner && prize && (
          <div className="cc-challenge-prize">
            <span>{t("cc.feed.challenges.youWin")}</span>
            <strong>{prize}</strong>
          </div>
        )}
        {children}
      </div>
    </header>
  );
}
