import React, { useMemo } from "react";

import { orderPetChoiceCandidates } from "../../../studio/feed-timeline.js";
import type { PetChoiceRound, StudioChallengeSummary } from "../../../studio/studio-contract.js";
import type { ResolvedAnnouncement } from "../../../updates/announcements-contract.js";
import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { LinkTile } from "../components/ui/LinkTile.js";
import { useI18n } from "../i18n.js";
import { resolveChallengeArt } from "./challenge-art.js";
import { formatTimeLeft, useMinuteClock } from "./time-left.js";

const MAX_CHALLENGES = 3;
const STRIP_PET_COUNT = 3;

/** Everything live in the community, beside the feed: the vote, challenges, and the latest update. */
export function FeedHappeningNow({
  openRound,
  viewerId,
  challenges,
  latestUpdate,
  onOpenPetVote,
  onOpenChallenge,
  onOpenWhatsNew,
  onOpenCreators,
}: {
  readonly openRound: PetChoiceRound | null;
  readonly viewerId: string | null;
  readonly challenges: readonly StudioChallengeSummary[];
  readonly latestUpdate: ResolvedAnnouncement | null;
  readonly onOpenPetVote: () => void;
  readonly onOpenChallenge: (slug: string) => void;
  readonly onOpenWhatsNew: () => void;
  readonly onOpenCreators: () => void;
}) {
  const { t } = useI18n();
  const nowSeconds = useMinuteClock();

  return (
    <aside className="cc-feed-now" aria-label={t("cc.feed.now.label")}>
      {openRound && <VotePanel round={openRound} viewerId={viewerId} nowSeconds={nowSeconds} onOpen={onOpenPetVote} />}

      {challenges.length > 0 && (
        <section className="cc-feed-now-card">
          <h2>{t("cc.feed.tab.challenges")}</h2>
          {challenges.slice(0, MAX_CHALLENGES).map((challenge) => (
            <button
              key={challenge.slug}
              type="button"
              className="cc-feed-now-challenge"
              onClick={() => onOpenChallenge(challenge.slug)}
            >
              <span className={`cc-feed-now-trophy ${resolveChallengeArt(challenge).toneClass}`}>
                <img src={resolveChallengeArt(challenge).imageUrl} alt="" />
              </span>
              <span className="cc-feed-now-copy">
                <strong>{challenge.title}</strong>
                <span>{formatTimeLeft(challenge.endsAt - nowSeconds, t)}</span>
              </span>
            </button>
          ))}
        </section>
      )}

      {latestUpdate && (
        <button type="button" className="cc-feed-now-update" onClick={onOpenWhatsNew}>
          <span>{latestUpdate.title}</span>
          <strong>{t("cc.feed.releaseStrip.readNotes")}</strong>
        </button>
      )}

      <LinkTile
        art="creators/brands.webp"
        tone="peach"
        title={t("cc.creators.entry.title")}
        body={t("cc.creators.entry.body")}
        action={t("cc.creators.entry.action")}
        onClick={onOpenCreators}
      />
    </aside>
  );
}

function VotePanel({ round, viewerId, nowSeconds, onOpen }: {
  readonly round: PetChoiceRound;
  readonly viewerId: string | null;
  readonly nowSeconds: number;
  readonly onOpen: () => void;
}) {
  const { t } = useI18n();
  const candidates = useMemo(
    () => orderPetChoiceCandidates(round.candidates, round.id, viewerId),
    [round.candidates, round.id, viewerId],
  );

  return (
    <section className="cc-vote-panel">
      <h2>{voteTitle(round, t)}</h2>
      <p>{voteSummary(round, nowSeconds, t)}</p>
      <button
        type="button"
        className="cc-vote-panel-pets"
        aria-label={t("cc.feed.tab.petVote")}
        onClick={onOpen}
      >
        {candidates.map((candidate) => (
          <span key={candidate.id} className={candidate.id === round.myVote ? "is-picked" : undefined}>
            <VotePetImage url={candidate.imageUrl} />
          </span>
        ))}
      </button>
      <button type="button" className="cc-vote-button" onClick={onOpen}>
        {round.myVote === null ? t("cc.feed.now.pick") : t("cc.feed.now.seeResults")}
      </button>
    </section>
  );
}

/** One slim row that stands in for the side column when the window is narrow. */
export function FeedVoteStrip({ round, viewerId, onOpen }: {
  readonly round: PetChoiceRound;
  readonly viewerId: string | null;
  readonly onOpen: () => void;
}) {
  const { t } = useI18n();
  const nowSeconds = useMinuteClock();
  const pets = orderPetChoiceCandidates(round.candidates, round.id, viewerId).slice(0, STRIP_PET_COUNT);

  return (
    <button type="button" className="cc-vote-strip" onClick={onOpen}>
      <span className="cc-vote-strip-pets" aria-hidden="true">
        {pets.map((candidate) => <VotePetImage key={candidate.id} url={candidate.imageUrl} />)}
      </span>
      <span className="cc-vote-strip-copy">
        <strong>{voteTitle(round, t)}</strong>
        <span>{voteSummary(round, nowSeconds, t)}</span>
      </span>
      <span className="cc-vote-button">
        {round.myVote === null ? t("cc.feed.ballot.votePill") : t("cc.feed.ballot.votedPill")}
      </span>
    </button>
  );
}

function VotePetImage({ url }: { readonly url: string | null }) {
  const safeUrl = safeStudioMediaUrl(url ?? undefined);
  return safeUrl ? <img src={safeUrl} alt="" loading="lazy" /> : null;
}

function voteTitle(
  round: PetChoiceRound,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  if (round.myVote === null) {
    return t("cc.feed.ballot.titleOpen");
  }
  const picked = round.candidates.find((candidate) => candidate.id === round.myVote);
  const name = picked?.name || t("cc.feed.ballot.candidateName", { number: String(round.myVote) });
  return t("cc.feed.now.votedFor", { name });
}

function voteSummary(
  round: PetChoiceRound,
  nowSeconds: number,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  if (round.closesAt === null) {
    return round.theme;
  }
  return `${round.theme} · ${formatTimeLeft(round.closesAt - nowSeconds, t)}`;
}
