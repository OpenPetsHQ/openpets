import React, { useRef } from "react";
import { IconCheck } from "@tabler/icons-react";

import { studioPetPrice, type StudioKindCosts } from "../../../studio/studio-billing-contract.js";
import { STUDIO_PET_KINDS, type StudioPetKind } from "../../../studio/studio-clips-contract.js";
import { useI18n } from "../i18n.js";
import { petFormatLook } from "../pets/PetFormatBadge.js";
import { CreditCost } from "./CreditCost.js";
import { studioKindArtUrl } from "./studio-art.js";
import { studioKindFormats } from "./studio-labels.js";

const aboutKeys: Readonly<Record<StudioPetKind, string>> = {
  classic: "cc.studio.create.about.classic",
  motion: "cc.studio.create.about.motion",
  pixel: "cc.studio.create.about.pixel",
};

const keySteps: Readonly<Record<string, number>> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** The kinds of pets there are, each with what a whole pet costs. A kind Studio does not make yet can only be looked at. */
export function PetKindPicker({ value, costs, disabled, onChange }: {
  readonly value: StudioPetKind;
  readonly costs: StudioKindCosts;
  readonly disabled: boolean;
  readonly onChange: (next: StudioPetKind) => void;
}) {
  const { t } = useI18n();
  const groupRef = useRef<HTMLDivElement>(null);
  const ready = STUDIO_PET_KINDS.filter((kind) => costs[kind]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = keySteps[event.key];
    const next = step === undefined ? undefined : ready[(ready.indexOf(value) + step + ready.length) % ready.length];
    if (!next) return;
    event.preventDefault();
    onChange(next);
    groupRef.current?.querySelector<HTMLButtonElement>(`[data-kind="${next}"]`)?.focus();
  };

  return (
    <div className="cc-studio-kind-field">
      <div
        ref={groupRef}
        className="cc-studio-kinds"
        role="radiogroup"
        aria-label={t("cc.studio.create.kindLabel")}
        onKeyDown={handleKeyDown}
      >
        {STUDIO_PET_KINDS.map((kind) => {
          const cost = costs[kind];
          const selected = kind === value;
          return (
            <button
              key={kind}
              type="button"
              role="radio"
              data-kind={kind}
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              className="cc-studio-kind"
              disabled={disabled || !cost}
              onClick={() => onChange(kind)}
            >
              <img src={studioKindArtUrl(kind)} alt="" width={54} height={54} draggable={false} />
              <span>
                <strong>{t(petFormatLook(studioKindFormats[kind]).labelKey)}</strong>
                <small>
                  {cost ? <CreditCost amount={studioPetPrice(cost)} /> : t("cc.studio.create.kindSoon")}
                </small>
              </span>
              {selected && (
                <span className="cc-studio-pick-mark" aria-hidden="true">
                  <IconCheck size={11} />
                </span>
              )}
            </button>
          );
        })}
        <button type="button" role="radio" aria-checked={false} tabIndex={-1} className="cc-studio-kind" disabled>
          <img src={studioKindArtUrl("3d")} alt="" width={54} height={54} draggable={false} />
          <span>
            <strong>{t("pets.badge.3d")}</strong>
            <small>{t("cc.studio.create.kindSoon")}</small>
          </span>
        </button>
      </div>
      <p className="cc-studio-muted" aria-live="polite">{t(aboutKeys[value])}</p>
    </div>
  );
}
