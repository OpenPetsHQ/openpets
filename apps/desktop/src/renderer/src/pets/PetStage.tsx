import React from "react";
import { IconChevronLeft, IconChevronRight, IconPlayerPause, IconPlayerPlay } from "@tabler/icons-react";

import { useI18n } from "../i18n.js";

export interface PetStagePlayer {
  readonly paused: boolean;
  /** Null when there is nothing to pause. */
  readonly onToggle: (() => void) | null;
  /** Show the previous (-1) or next (1) animation; null when there is only one. */
  readonly onStep: ((direction: -1 | 1) => void) | null;
}

/** The big picture of a pet's page, with its controls on top. Pet pages and Studio share it. */
export function PetStage({
  heading,
  note,
  isLive = false,
  isMotion = false,
  is3d = false,
  isOwnPet = false,
  sceneUrl = null,
  player,
  topActions,
  bottomActions,
  children,
}: {
  readonly heading: string;
  /** What the shown animation is for, or who the pet is. */
  readonly note?: string;
  /** Marks an animation that is playing right now. */
  readonly isLive?: boolean;
  readonly isMotion?: boolean;
  /** A 3D pet brings its own shadow. */
  readonly is3d?: boolean;
  /** An installed pet's still stands exactly where its animation will. */
  readonly isOwnPet?: boolean;
  readonly sceneUrl?: string | null;
  readonly player?: PetStagePlayer;
  readonly topActions?: React.ReactNode;
  readonly bottomActions?: React.ReactNode;
  readonly children: React.ReactNode;
}) {
  const { t } = useI18n();
  const showsPlayer = Boolean(player && (player.onToggle || player.onStep));

  return (
    <div className="cc-panel cc-preview-panel">
      <div
        className={[
          "cc-stage",
          sceneUrl ? "has-scene" : "cc-pet-backdrop",
          isMotion ? "is-motion" : "is-classic",
          is3d ? "is-3d" : "",
          isOwnPet ? "is-own-pet" : "",
        ].join(" ")}
      >
        {sceneUrl && <img className="cc-stage-scene" src={sceneUrl} alt="" draggable={false} />}
        {children}

        {topActions && (
          <div className="cc-stage-bar is-top">
            <span className="cc-spacer" />
            {topActions}
          </div>
        )}

        <div className="cc-stage-bar is-bottom">
          {player && showsPlayer && (
            <div className="cc-stage-pill cc-stage-player">
              {player.onStep && (
                <PlayerButton label={t("cc.pet.preview.previous")} onClick={() => player.onStep?.(-1)}>
                  <IconChevronLeft />
                </PlayerButton>
              )}
              {player.onToggle && (
                <PlayerButton
                  label={player.paused ? t("pets.anim.trick.play") : t("session.pause")}
                  onClick={player.onToggle}
                >
                  {player.paused ? <IconPlayerPlay /> : <IconPlayerPause />}
                </PlayerButton>
              )}
              {player.onStep && (
                <PlayerButton label={t("cc.pet.preview.next")} onClick={() => player.onStep?.(1)}>
                  <IconChevronRight />
                </PlayerButton>
              )}
            </div>
          )}
          <span className="cc-spacer" />
          {bottomActions}
        </div>
      </div>

      <div className="cc-stage-caption">
        <h2>
          <span>{heading}</span>
          {isLive && <span className="cc-stage-live-dot" aria-hidden="true" />}
        </h2>
        {note && <p title={note}>{note}</p>}
      </div>
    </div>
  );
}

function PlayerButton({ label, onClick, children }: {
  readonly label: string;
  readonly onClick: () => void;
  readonly children: React.ReactNode;
}) {
  return (
    <button type="button" className="cc-stage-player-btn" aria-label={label} title={label} onClick={onClick}>
      {children}
    </button>
  );
}
