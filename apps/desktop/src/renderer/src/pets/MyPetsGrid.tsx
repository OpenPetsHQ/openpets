import React from "react";
import type { CompanionRecord } from "../../../companion-state.js";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import { Button } from "../components/ui/Button";
import { StatusPill } from "../components/ui/StatusPill";
import { PetPreviewCard } from "../components/PetSprite";
import { useI18n } from "../i18n";

/** One installed pet and its companion identity, as shown on the My pets tab. */
export type MyPet = {
  readonly id: string;
  readonly artworkName: string;
  readonly preview?: string;
  readonly spritesheet?: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly format?: "classic" | "motion";
  readonly previewFormat?: "image" | "atlas";
  readonly previewWidth?: number;
  readonly previewHeight?: number;
  readonly broken?: boolean;
  readonly companion: CompanionRecord | null;
};

type MyPetsGridProps = {
  readonly pets: readonly MyPet[];
  readonly primaryCompanionId: string | null;
  readonly busy: boolean;
  readonly onOpen: (petId: string) => void;
  readonly onToggleVisible: (petId: string) => void;
  readonly onMakePrimary: (petId: string) => void;
  readonly onAddPet: () => void;
};

/**
 * The user's own pets, primary first and Motion pets before Classic ones. Each card is a companion: open it for details, put it
 * on or off the desktop, or make it the primary pet that plugins and chat use.
 */
export function MyPetsGrid({ pets, primaryCompanionId, busy, onOpen, onToggleVisible, onMakePrimary, onAddPet }: MyPetsGridProps) {
  const { t } = useI18n();
  const rank = (pet: MyPet): number => {
    if (pet.companion !== null && pet.companion.id === primaryCompanionId) return 0;
    if (pet.format === "motion") return 1;
    return 2;
  };
  const ordered = [...pets].sort((left, right) => rank(left) - rank(right));

  return (
    <div className="my-pets-grid">
      {ordered.map((pet) => {
        const companion = pet.companion;
        const name = companion?.displayName ?? pet.artworkName;
        const isPrimary = companion !== null && companion.id === primaryCompanionId;
        const usable = companion !== null && !pet.broken;
        return (
          <article key={pet.id} className={`my-pet-card ${isPrimary ? "primary" : ""}`}>
            <button
              type="button"
              className="my-pet-open"
              aria-label={t("pets.mine.openAria", { name })}
              onClick={() => onOpen(pet.id)}
            >
              <span className="my-pet-preview">
                <PetPreviewCard
                  src={pet.spritesheet || pet.preview}
                  label={t("pets.spriteLabel.thumbnail", { name })}
                  spriteLayout={pet.spriteLayout}
                  previewFormat={pet.previewFormat}
                  previewWidth={pet.previewWidth}
                  previewHeight={pet.previewHeight}
                  size="thumb"
                />
              </span>
              <span className="my-pet-name">{name}</span>
              {name !== pet.artworkName && <span className="my-pet-artwork">{pet.artworkName}</span>}
              <span className="my-pet-badges">
                {isPrimary && <StatusPill tone="green">{t("pets.badge.primary")}</StatusPill>}
                {pet.format !== "motion" && <StatusPill tone="slate">{t("pets.badge.classic")}</StatusPill>}
                {pet.broken && <StatusPill tone="red">{t("pets.badge.broken")}</StatusPill>}
              </span>
            </button>
            {usable && (
              <div className="my-pet-footer">
                <label className="my-pet-toggle">
                  <input
                    className="settings-toggle"
                    type="checkbox"
                    checked={companion.visible}
                    disabled={busy}
                    onChange={() => onToggleVisible(pet.id)}
                  />
                  <span>{t("pets.mine.onDesktop")}</span>
                </label>
                {!isPrimary && (
                  <Button variant="secondary" size="compact" disabled={busy} onClick={() => onMakePrimary(pet.id)}>
                    {t("pets.mine.makePrimary")}
                  </Button>
                )}
              </div>
            )}
          </article>
        );
      })}
      <button type="button" className="my-pet-add" onClick={onAddPet}>
        <span className="my-pet-add-plus" aria-hidden="true">+</span>
        <span className="my-pet-name">{t("pets.mine.addTitle")}</span>
        <span className="my-pet-artwork">{t("pets.mine.addBody")}</span>
      </button>
    </div>
  );
}
