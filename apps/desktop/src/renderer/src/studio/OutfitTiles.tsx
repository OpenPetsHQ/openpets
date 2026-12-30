import React from "react";
import { IconPlus } from "@tabler/icons-react";

import type { StudioProjectOutfit, StudioProjectStatus } from "../../../studio/studio-billing-contract.js";
import { SpriteFrame } from "../components/PetSprite.js";
import { useI18n } from "../i18n.js";
import { catalogV2SpriteLayout } from "../pet-preview-state.js";
import { studioArtUrl } from "./studio-art.js";
import { studioStatusLabelKeys } from "./studio-labels.js";

import "./outfits.css";

const workingStatuses: ReadonlySet<StudioProjectStatus> = new Set(["creating", "generating", "finishing"]);

/** An outfit from Studio, finished or still being made. It opens there. */
export function StudioOutfitTile({ outfit, readyNote, onOpen }: {
  readonly outfit: StudioProjectOutfit;
  /** What is left to do with a finished outfit, if anything. */
  readonly readyNote?: string;
  readonly onOpen: () => void;
}) {
  const { t } = useI18n();
  const isWorking = workingStatuses.has(outfit.status);
  const note = outfit.status === "ready" ? readyNote : t(studioStatusLabelKeys[outfit.status]);
  return (
    <button type="button" className="cc-outfit" title={outfit.name} onClick={onOpen}>
      <span className="cc-outfit-art">
        {outfit.atlasUrl ? (
          <SpriteFrame src={outfit.atlasUrl} label={outfit.name} spriteLayout={catalogV2SpriteLayout} size="mini" />
        ) : (
          <img
            className="cc-outfit-egg"
            src={studioArtUrl(isWorking ? "egg-hatching.webp" : "egg-bed.webp")}
            alt=""
            draggable={false}
          />
        )}
      </span>
      <span className="cc-outfit-name">{outfit.name}</span>
      {note && <span className={`cc-outfit-status ${isWorking ? "" : "is-waiting"}`}>{note}</span>}
    </button>
  );
}

/** The last tile of a pet's outfits: an empty place in the pet's own shape, to fill with one more. */
export function AddOutfitTile({ picture, onAdd }: {
  /** The pet as its other tiles show it, in a `cc-outfit-art` box. Only its shape is used. */
  readonly picture: React.ReactNode;
  readonly onAdd: () => void;
}) {
  const { t } = useI18n();
  return (
    <button type="button" className="cc-outfit cc-outfit-add" onClick={onAdd}>
      <span className="cc-outfit-add-shape" aria-hidden="true">{picture}</span>
      <span className="cc-outfit-add-plus" aria-hidden="true"><IconPlus size={18} /></span>
      <span className="cc-outfit-name">{t("cc.outfits.new")}</span>
    </button>
  );
}
