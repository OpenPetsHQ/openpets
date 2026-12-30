import React from "react";
import { IconBrush, IconPlus } from "@tabler/icons-react";

import { useI18n } from "../i18n.js";
import { studioArtUrl } from "./studio-art.js";

import "./create-pet-card.css";

/** The last card of the user's pets: the way to one more, made from scratch or from a pet they like. */
export function CreatePetCard({ goal, onCreate, onRemix }: {
  /** How far the user is on the way to a round number of pets. */
  readonly goal?: { readonly label: string; readonly value: number; readonly max: number };
  readonly onCreate: () => void;
  readonly onRemix: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="cc-create-pet-card">
      <button type="button" className="cc-create-pet-main" onClick={onCreate}>
        <img src={studioArtUrl("egg-hatching.webp")} alt="" draggable={false} />
        <span className="cc-create-pet-action">
          <IconPlus aria-hidden="true" />
          {t("cc.studio.createCta")}
        </span>
      </button>
      <button type="button" className="cc-link-button" onClick={onRemix}>
        <IconBrush aria-hidden="true" />
        {t("cc.remix.entry.title")}
      </button>
      {goal && (
        <label className="cc-create-pet-goal">
          <span>{goal.label}</span>
          <span>{goal.value}/{goal.max}</span>
          <progress value={goal.value} max={goal.max} />
        </label>
      )}
    </div>
  );
}
