import React from "react";
import { IconChevronRight } from "@tabler/icons-react";

import type { StudioChallengeSummary } from "../../../studio/studio-contract.js";
import { useI18n } from "../i18n.js";
import type { ChallengeArt } from "./challenge-art.js";
import { formatTimeLeft, useMinuteClock } from "./time-left.js";
import "./challenge-band.css";

/** How a post belongs to a challenge: it takes part, it won, or it is the pet made from the winning photo. */
export type ChallengeRole = "entry" | "winner" | "prize";

/** What a band shows; whoever renders it supplies the `cc-challenge-band` button or link around it. */
export function ChallengeBandContent({ art, title, detail }: {
  readonly art: ChallengeArt;
  readonly title: string;
  readonly detail: React.ReactNode;
}) {
  return (
    <>
      <span className="cc-challenge-band-art" aria-hidden="true">
        <img src={art.imageUrl} alt="" className={`is-${art.kind}`} draggable={false} />
      </span>
      <span className="cc-challenge-band-copy">
        <strong>{title}</strong>
        <span>{detail}</span>
      </span>
      <IconChevronRight size={18} aria-hidden="true" />
    </>
  );
}

/** Marks a post as part of a challenge with its trophy, in the colour the card carries. */
export function ChallengeBand({ art, title, role, running, onOpen }: {
  readonly art: ChallengeArt;
  readonly title: string;
  readonly role: ChallengeRole;
  /** The challenge while it still takes entries and hearts; null once it is over. */
  readonly running: StudioChallengeSummary | null;
  readonly onOpen: () => void;
}) {
  const { t } = useI18n();
  const nowSeconds = useMinuteClock();

  return (
    <button type="button" className="cc-challenge-band" onClick={onOpen}>
      <ChallengeBandContent art={art} title={title} detail={bandDetail(role, running, nowSeconds, t)} />
    </button>
  );
}

function bandDetail(
  role: ChallengeRole,
  running: StudioChallengeSummary | null,
  nowSeconds: number,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  if (role === "winner") return t("cc.feed.band.winner");
  if (role === "prize") return t("cc.feed.petVote.photoPetTitle");
  if (!running || running.endsAt <= nowSeconds) return t("cc.feed.band.entry");
  const status = running.judgingMode === "hearts" ? t("cc.feed.band.heartsVote") : t("cc.feed.band.entry");
  return `${status} · ${formatTimeLeft(running.endsAt - nowSeconds, t)}`;
}
