import React from "react";
import { IconPlus } from "@tabler/icons-react";

import type { StudioProjectOutfit, StudioProjectStatus } from "../../../studio/studio-billing-contract.js";
import { SpriteFrame } from "../components/PetSprite.js";
import { useI18n } from "../i18n.js";
import { catalogV2SpriteLayout } from "../pet-preview-state.js";
import { CreditCost } from "./CreditCost.js";
import { listOutfitIdeas, outfitIdeaArtUrl, type OutfitIdeaId } from "./outfit-ideas.js";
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

/** The last tile of a pet's outfits: the way to one more. */
export function NewOutfitTile({ onNew }: { readonly onNew: (idea: OutfitIdeaId | null) => void }) {
  const { t } = useI18n();
  const [idea] = listOutfitIdeas();
  return (
    <button type="button" className="cc-outfit cc-outfit-new" onClick={() => onNew(null)}>
      <span className="cc-outfit-art">
        {idea && <img src={outfitIdeaArtUrl(idea.id)} alt="" draggable={false} />}
      </span>
      <span className="cc-outfit-name">
        <span>
          <IconPlus size={14} aria-hidden="true" />
          {t("cc.outfits.new")}
        </span>
      </span>
    </button>
  );
}

/** For a pet without outfits of its own yet: what it could wear, one click from being drawn. */
export function OutfitIdeas({ petName, lookCost, onNew }: {
  readonly petName: string;
  readonly lookCost: number;
  readonly onNew: (idea: OutfitIdeaId | null) => void;
}) {
  const { t } = useI18n();
  return (
    <section className="cc-group cc-outfit-ideas">
      <div className="cc-group-head">
        <h2 className="cc-group-title">{t("cc.outfits.ideas.title", { name: petName })}</h2>
        <span className="cc-muted cc-group-subtitle cc-outfit-price">
          {t("cc.outfits.ideas.body", { name: petName })}
          <CreditCost amount={lookCost} />
        </span>
      </div>
      <div className="cc-outfit-idea-grid">
        {listOutfitIdeas().map((idea) => (
          <button key={idea.id} type="button" className="cc-outfit cc-outfit-new" onClick={() => onNew(idea.id)}>
            <span className="cc-outfit-art"><img src={outfitIdeaArtUrl(idea.id)} alt="" draggable={false} /></span>
            <span className="cc-outfit-name">{t(idea.nameKey)}</span>
          </button>
        ))}
        <button type="button" className="cc-outfit cc-outfit-new" onClick={() => onNew(null)}>
          <span className="cc-outfit-art"><img src={studioArtUrl("step-describe.webp")} alt="" draggable={false} /></span>
          <span className="cc-outfit-name">{t("cc.outfits.own")}</span>
        </button>
      </div>
    </section>
  );
}
