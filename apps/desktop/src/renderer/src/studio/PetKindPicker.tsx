import React from "react";
import { IconCheck } from "@tabler/icons-react";

import { useI18n } from "../i18n.js";
import { studioKindArtUrl, type StudioPetKind } from "./studio-art.js";

const kinds: readonly { readonly id: StudioPetKind; readonly labelKey: string; readonly isReady: boolean }[] = [
  { id: "classic", labelKey: "pets.badge.classic", isReady: true },
  { id: "motion", labelKey: "pets.badge.motion", isReady: false },
  { id: "pixel", labelKey: "pets.badge.pixel", isReady: false },
  { id: "3d", labelKey: "pets.badge.3d", isReady: false },
];

/** The kinds of pets there are. Studio only makes Classic ones so far, so the others show what is still to come. */
export function PetKindPicker({ disabled }: { readonly disabled: boolean }) {
  const { t } = useI18n();
  return (
    <div className="cc-studio-kinds" role="radiogroup" aria-label={t("cc.studio.create.kindLabel")}>
      {kinds.map(({ id, labelKey, isReady }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={isReady}
          className="cc-studio-kind"
          disabled={disabled || !isReady}
        >
          <img src={studioKindArtUrl(id)} alt="" width={54} height={54} draggable={false} />
          <span>
            <strong>{t(labelKey)}</strong>
            <small>{t(isReady ? "cc.studio.create.kindReady" : "cc.studio.create.kindSoon")}</small>
          </span>
          {isReady && (
            <span className="cc-studio-pick-mark" aria-hidden="true">
              <IconCheck size={11} />
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
