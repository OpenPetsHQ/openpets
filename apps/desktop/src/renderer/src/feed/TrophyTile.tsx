import React from "react";

import { type ChallengeArt } from "./challenge-art.js";

/** A challenge someone won, on their profile: its trophy on the challenge's colour. */
export function TrophyTile({ art, title, onOpen, children }: {
  readonly art: ChallengeArt;
  readonly title: string;
  readonly onOpen: () => void;
  /** Lines under the title. */
  readonly children?: React.ReactNode;
}) {
  return (
    <article className={`cc-trophy-tile ${art.toneClass}`}>
      <button type="button" className="cc-trophy-tile-art" aria-label={title} onClick={onOpen}>
        <img src={art.imageUrl} alt="" className={`is-${art.kind}`} loading="lazy" />
      </button>
      <div className="cc-trophy-tile-copy">
        <strong>{title}</strong>
        {children}
      </div>
    </article>
  );
}
