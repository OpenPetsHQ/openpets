import React from "react";

import type {
  StudioChallengesSnapshot,
  StudioChallengeSummary,
} from "../../../studio/studio-contract.js";
import { Button } from "../components/ui/Button.js";
import { TileSkeletons } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";
import { IllustratedEmpty, LoadFailed } from "../shell/page-kit.js";
import { challengeWinnerPicture, resolveChallengeArt } from "./challenge-art.js";
import { ChallengePoster } from "./ChallengePoster.js";
import { PetLink, type PetLinkTarget } from "./PetLink.js";
import { formatDay, useMinuteClock } from "./time-left.js";

/**
 * Community -> Challenges: posters for what is live, then what is next, then
 * the Hall of Fame. Big art and color belong to running challenges; winners
 * share one compact timeline, so the two never compete.
 */
export function FeedChallengesTab({
  snapshot,
  loading,
  error,
  onRetry,
  onOpenChallenge,
  onEnterChallenge,
  onOpenCreator,
  onOpenPet,
}: {
  readonly snapshot: StudioChallengesSnapshot | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly onRetry: () => void;
  readonly onOpenChallenge: (slug: string) => void;
  readonly onEnterChallenge: (challenge: StudioChallengeSummary) => void;
  readonly onOpenCreator: (username: string) => void;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
}) {
  const { t } = useI18n();
  const nowSeconds = useMinuteClock();

  if (loading && !snapshot) {
    return <TileSkeletons count={2} className="cc-posters" label={t("cc.feed.loading")} />;
  }

  if (error && !snapshot) {
    return <LoadFailed message={error} onRetry={onRetry} />;
  }

  const active = snapshot?.active ?? [];
  const waiting = [...(snapshot?.judging ?? []), ...(snapshot?.upcoming ?? [])];
  const past = [...(snapshot?.past ?? [])].sort((a, b) => finishedAt(b) - finishedAt(a));
  const isEmpty = active.length === 0 && waiting.length === 0 && past.length === 0;

  return (
    <div className="cc-challenges-tab">
      {isEmpty && (
        <IllustratedEmpty
          art="empty-challenges"
          title={t("cc.feed.challenges.emptyTitle")}
          body={t("cc.feed.challenges.emptyBody")}
        />
      )}

      {active.length > 0 && (
        <div className="cc-posters">
          {active.map((challenge) => (
            <ChallengePoster
              key={challenge.slug}
              challenge={challenge}
              nowSeconds={nowSeconds}
              onOpen={() => onOpenChallenge(challenge.slug)}
            >
              {challenge.myEntry ? (
                <Button variant="secondary" onClick={() => onOpenChallenge(challenge.slug)}>
                  {t("cc.feed.challenges.viewYourEntry")}
                </Button>
              ) : (
                <Button variant="primary" onClick={() => onEnterChallenge(challenge)}>
                  {t("cc.feed.challenges.enter")}
                </Button>
              )}
            </ChallengePoster>
          ))}
        </div>
      )}

      {waiting.length > 0 && (
        <section className="cc-challenges-lane">
          <h2 className="cc-challenges-lane-title">{t("cc.feed.challenges.upcomingAndJudging")}</h2>
          <div className="cc-next-challenges">
            {waiting.map((challenge) => (
              <NextChallenge
                key={challenge.slug}
                challenge={challenge}
                onOpen={() => onOpenChallenge(challenge.slug)}
              />
            ))}
          </div>
        </section>
      )}

      {past.length > 0 && (
        <section className="cc-challenges-lane">
          <h2 className="cc-challenges-lane-title">{t("cc.feed.challenges.hallOfFame")}</h2>
          <ol className="cc-hall">
            {past.map((challenge) => (
              <HallWinner
                key={challenge.slug}
                challenge={challenge}
                onOpenChallenge={onOpenChallenge}
                onOpenCreator={onOpenCreator}
                onOpenPet={onOpenPet}
              />
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

function NextChallenge({ challenge, onOpen }: {
  readonly challenge: StudioChallengeSummary;
  readonly onOpen: () => void;
}) {
  const { t } = useI18n();
  const art = resolveChallengeArt(challenge);
  return (
    <button type="button" className={`cc-next-challenge ${art.toneClass}`} onClick={onOpen}>
      <span className="cc-next-challenge-art">
        <img src={art.imageUrl} alt="" className={`is-${art.kind}`} />
      </span>
      <span className="cc-next-challenge-copy">
        <strong>{challenge.title}</strong>
        <span>{challenge.tagline || challenge.description}</span>
      </span>
      <span className="cc-next-challenge-status">
        {challenge.status === "judging"
          ? t("cc.feed.challenges.judgingBadge")
          : t("cc.feed.challenges.upcomingBadge")}
      </span>
    </button>
  );
}

/** When the winner was known, or else when entries closed. */
function finishedAt(challenge: StudioChallengeSummary): number {
  return challenge.settledAt ?? challenge.endsAt;
}

/** One step of the timeline: the trophy, who took it home, and what they won it with. */
function HallWinner({ challenge, onOpenChallenge, onOpenCreator, onOpenPet }: {
  readonly challenge: StudioChallengeSummary;
  readonly onOpenChallenge: (slug: string) => void;
  readonly onOpenCreator: (username: string) => void;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
}) {
  const { t, locale } = useI18n();
  const art = resolveChallengeArt(challenge);
  const winnerUser = challenge.winner?.user ?? null;
  const winnerPictureUrl = challengeWinnerPicture(challenge);
  const prizePetId = challenge.photoPrize?.projectId ?? challenge.winner?.pet?.id ?? null;
  const openChallenge = () => onOpenChallenge(challenge.slug);

  return (
    <li className="cc-hall-winner">
      <span className="cc-hall-trophy">
        <img src={art.imageUrl} alt="" className={`is-${art.kind}`} loading="lazy" />
      </span>
      <div className="cc-hall-copy">
        {winnerUser && (
          <button type="button" className="cc-hall-name" onClick={() => onOpenCreator(winnerUser.username)}>
            {winnerUser.name || winnerUser.username}
          </button>
        )}
        <span>
          <button type="button" className="cc-hall-challenge" onClick={openChallenge}>
            {challenge.title}
          </button>
          {" · "}
          {formatDay(finishedAt(challenge), locale)}
        </span>
      </div>
      {prizePetId && (
        <PetLink
          pet={{ source: "community", id: prizePetId }}
          className="cc-hall-pet"
          onOpenPet={onOpenPet}
        >
          {t("cc.feed.challenges.seePet")}
        </PetLink>
      )}
      {winnerPictureUrl && (
        <button type="button" className="cc-hall-picture" aria-label={challenge.title} onClick={openChallenge}>
          <img src={winnerPictureUrl} alt="" loading="lazy" />
        </button>
      )}
    </li>
  );
}
