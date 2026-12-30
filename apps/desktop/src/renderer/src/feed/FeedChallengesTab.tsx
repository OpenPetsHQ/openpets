import React from "react";

import type {
  StudioChallengesSnapshot,
  StudioChallengeSummary,
} from "../../../studio/studio-contract.js";
import { Button } from "../components/ui/Button.js";
import { TileSkeletons } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";
import { IllustratedEmpty, PageNotice } from "../shell/page-kit.js";
import { challengeWinnerPicture, resolveChallengeArt } from "./challenge-art.js";
import { ChallengePoster } from "./ChallengePoster.js";
import { PetLink, type PetLinkTarget } from "./PetLink.js";
import { useMinuteClock } from "./time-left.js";
import { TrophyTile } from "./TrophyTile.js";

/** Community -> Challenges: posters for what is live, then what is next, then past winners. */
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

  const active = snapshot?.active ?? [];
  const waiting = [...(snapshot?.judging ?? []), ...(snapshot?.upcoming ?? [])];
  const past = snapshot?.past ?? [];
  const isEmpty = active.length === 0 && waiting.length === 0 && past.length === 0;

  return (
    <div className="cc-challenges-tab">
      {error && (
        <PageNotice tone="warning">
          <div className="cc-feed-offline-notice">
            <span>{error}</span>
            <Button variant="secondary" size="compact" onClick={onRetry}>
              {t("cc.feed.retry")}
            </Button>
          </div>
        </PageNotice>
      )}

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
          <div className="cc-trophy-tiles">
            {past.map((challenge) => (
              <FinishedChallenge
                key={challenge.slug}
                challenge={challenge}
                onOpenChallenge={onOpenChallenge}
                onOpenCreator={onOpenCreator}
                onOpenPet={onOpenPet}
              />
            ))}
          </div>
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

function FinishedChallenge({ challenge, onOpenChallenge, onOpenCreator, onOpenPet }: {
  readonly challenge: StudioChallengeSummary;
  readonly onOpenChallenge: (slug: string) => void;
  readonly onOpenCreator: (username: string) => void;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
}) {
  const { t } = useI18n();
  const winnerUser = challenge.winner?.user ?? null;
  const prizePetId = challenge.photoPrize?.projectId ?? challenge.winner?.pet?.id ?? null;

  return (
    <TrophyTile
      art={resolveChallengeArt(challenge)}
      title={challenge.title}
      winnerPictureUrl={challengeWinnerPicture(challenge)}
      onOpen={() => onOpenChallenge(challenge.slug)}
    >
      {winnerUser && (
        <span>
          {t("cc.feed.challenges.wonBy")}{" "}
          <button type="button" className="cc-feed-inline-user" onClick={() => onOpenCreator(winnerUser.username)}>
            {winnerUser.name || winnerUser.username}
          </button>
        </span>
      )}
      {prizePetId && (
        <PetLink pet={{ source: "community", id: prizePetId }} onOpenPet={onOpenPet}>
          {t("cc.feed.challenges.seePet")}
        </PetLink>
      )}
    </TrophyTile>
  );
}
