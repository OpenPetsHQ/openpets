import React from "react";
import { IconCheck, IconDownload, IconTrophy } from "@tabler/icons-react";

import type { PetChoiceRound, StudioChallengeSummary } from "../../../studio/studio-contract.js";
import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { resolveChallengeArt, type ChallengeArt } from "./challenge-art.js";
import { ChallengeBandContent } from "./ChallengeBand.js";
import { PetLink, type PetLinkTarget } from "./PetLink.js";

/** A win in the feed: the gold band of a winning post, then the pet or photo that won. */
function WinnerPost({ art, title, context, pictureUrl, pet, action, onOpenPet }: {
  readonly art: ChallengeArt;
  readonly title: string;
  readonly context: string;
  readonly pictureUrl: string | undefined;
  readonly pet: PetLinkTarget | null;
  readonly action: React.ReactNode;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
}) {
  return (
    <article className="cc-feed-card is-challenge is-won is-tone-cup">
      <PetLink pet={pet} className="cc-challenge-band" onOpenPet={onOpenPet}>
        <ChallengeBandContent art={art} title={title} detail={context} />
      </PetLink>
      {pictureUrl && (
        <PetLink pet={pet} className="cc-post-stage cc-winner-stage" onOpenPet={onOpenPet}>
          <img src={pictureUrl} alt="" loading="lazy" />
        </PetLink>
      )}
      <footer className="cc-post-actions">
        <div className="cc-post-actions-end">{action}</div>
      </footer>
    </article>
  );
}

/** The latest Pet Vote winner. */
export function PetChoiceWinnerCard({ round, installedPetIds, installingId, onInstallCommunityPet, onOpenPet }: {
  readonly round: PetChoiceRound;
  readonly installedPetIds: ReadonlySet<string>;
  readonly installingId: string | null;
  readonly onInstallCommunityPet: (projectId: string, name: string) => void;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
}) {
  const { t } = useI18n();
  const winner = round.candidates.find((candidate) => candidate.id === round.winner) ?? null;
  const votes = t("cc.feed.ballot.totalVotes", { count: String(round.totalVotes) });

  return (
    <WinnerPost
      art={resolveChallengeArt({ slug: "pet-vote" })}
      title={t("cc.feed.petVote.wonTitle")}
      context={`${round.theme} · ${votes}`}
      pictureUrl={safeStudioMediaUrl(winner?.imageUrl ?? undefined)}
      pet={round.projectId === null ? null : { source: "community", id: round.projectId }}
      onOpenPet={onOpenPet}
      action={(
        <WinnerAction
          projectId={round.projectId}
          installed={round.projectId !== null && installedPetIds.has(round.projectId)}
          busy={installingId !== null}
          onInstall={(projectId) => onInstallCommunityPet(projectId, round.theme)}
        />
      )}
    />
  );
}

/** A pet made from a photo contest winner, now ready for everyone. */
export function PhotoPrizeCard({ challenge, installedPetIds, installingId, onInstallCommunityPet, onOpenPet }: {
  readonly challenge: StudioChallengeSummary;
  readonly installedPetIds: ReadonlySet<string>;
  readonly installingId: string | null;
  readonly onInstallCommunityPet: (projectId: string, name: string) => void;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
}) {
  const { t } = useI18n();
  const projectId = challenge.photoPrize?.projectId ?? null;
  const name = challenge.winner?.user.name || challenge.title;

  return (
    <WinnerPost
      art={resolveChallengeArt(challenge)}
      title={t("cc.feed.petVote.photoPetTitle")}
      context={`${name} · ${challenge.title}`}
      pictureUrl={safeStudioMediaUrl(challenge.winner?.moment?.images[0]?.url)}
      pet={projectId === null ? null : { source: "community", id: projectId }}
      onOpenPet={onOpenPet}
      action={(
        <WinnerAction
          projectId={projectId}
          installed={projectId !== null && installedPetIds.has(projectId)}
          busy={installingId !== null}
          onInstall={(readyProjectId) => onInstallCommunityPet(readyProjectId, challenge.title)}
        />
      )}
    />
  );
}

/** A past Pet Vote winner on the Pet Vote page: a pet to open or take home. */
export function PastVoteWinner({ round, installedPetIds, installingId, onInstallCommunityPet, onOpenPet }: {
  readonly round: PetChoiceRound;
  readonly installedPetIds: ReadonlySet<string>;
  readonly installingId: string | null;
  readonly onInstallCommunityPet: (projectId: string, name: string) => void;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
}) {
  const { t } = useI18n();
  const winner = round.candidates.find((candidate) => candidate.id === round.winner) ?? null;
  const imageUrl = safeStudioMediaUrl(winner?.imageUrl ?? undefined);
  const pet: PetLinkTarget | null = round.projectId === null ? null : { source: "community", id: round.projectId };

  return (
    <article className="cc-vote-winner">
      <PetLink pet={pet} className="cc-vote-winner-art" onOpenPet={onOpenPet}>
        {imageUrl
          ? <img src={imageUrl} alt="" loading="lazy" />
          : <IconTrophy size={32} aria-hidden="true" />}
      </PetLink>
      <div className="cc-vote-winner-copy">
        <strong><PetLink pet={pet} onOpenPet={onOpenPet}>{round.theme}</PetLink></strong>
        <span>{t("cc.feed.ballot.totalVotes", { count: String(round.totalVotes) })}</span>
      </div>
      <WinnerAction
        projectId={round.projectId}
        installed={round.projectId !== null && installedPetIds.has(round.projectId)}
        busy={installingId !== null}
        onInstall={(projectId) => onInstallCommunityPet(projectId, round.theme)}
      />
    </article>
  );
}

function WinnerAction({ projectId, installed, busy, onInstall }: {
  readonly projectId: string | null;
  readonly installed: boolean;
  readonly busy: boolean;
  readonly onInstall: (projectId: string) => void;
}) {
  const { t } = useI18n();
  if (projectId === null) {
    return <span className="cc-feed-pill-subtle">{t("cc.feed.petVote.generating")}</span>;
  }
  if (installed) {
    return (
      <span className="cc-feed-installed-chip">
        <IconCheck size={14} aria-hidden="true" />
        {t("cc.feed.installed")}
      </span>
    );
  }
  return (
    <Button
      variant="primary"
      size="compact"
      icon={<IconDownload size={14} />}
      disabled={busy}
      onClick={() => onInstall(projectId)}
    >
      {t("cc.feed.installPet")}
    </Button>
  );
}
