import { IconChevronRight } from "@tabler/icons-react";

import defaultThumbUrl from "../../../../assets/built-in-pet/thumbnail.webp";
import { PetPreviewCard } from "../components/PetSprite.js";
import { installedPetSpritesheetUrl } from "../pet-preview-state.js";
import { useI18n } from "../i18n.js";
import { IllustratedEmpty } from "../shell/page-kit.js";
import type { TeamPetEntry, TeamPetVisual } from "./teams-types.js";
import { petTone } from "../pets/pet-tone.js";

export type TeamPetsSectionProps = {
  readonly pets: readonly TeamPetEntry[];
  readonly petVisuals: ReadonlyMap<string, TeamPetVisual>;
  readonly onOpenPet?: (petId: string) => void;
};

/** Pets the organization ships to this device. Clicking opens PetDetailPage returning to Teams. */
export function TeamPetsSection({ pets, petVisuals, onOpenPet }: TeamPetsSectionProps) {
  const { t } = useI18n();

  if (pets.length === 0) {
    return (
      <IllustratedEmpty
        art="empty-companions"
        title={t("cc.teams.pets.emptyTitle")}
        body={t("cc.teams.pets.emptyBody")}
      />
    );
  }

  return (
    <section className="cc-group" data-team-pets>
      <p className="cc-muted">{t("cc.teams.pets.description")}</p>
      <div className="cc-team-pet-grid">
        {pets.map((pet) => {
          const visual = petVisuals.get(pet.id);
          const previewSrc = visual?.previewFormat === "image"
            ? visual.preview
            : visual?.spritesheet ?? (visual?.spriteLayout ? installedPetSpritesheetUrl(pet.id) : undefined);

          const cardInner = (
            <>
              <span className="cc-team-pet-art" data-pet-tone={petTone(pet)}>
                {previewSrc ? (
                  <PetPreviewCard
                    src={previewSrc}
                    label={pet.displayName}
                    spriteLayout={visual?.spriteLayout}
                    previewFormat={visual?.previewFormat}
                    previewWidth={visual?.previewWidth}
                    previewHeight={visual?.previewHeight}
                    state="idle"
                    size="mini"
                  />
                ) : (
                  <img src={defaultThumbUrl} alt={pet.displayName} />
                )}
              </span>
              <div className="cc-row-text">
                <strong>{pet.displayName}</strong>
                <small>{t("cc.teams.managed")}</small>
              </div>
              {onOpenPet && <IconChevronRight className="cc-team-pet-chevron" size={16} aria-hidden="true" />}
            </>
          );

          if (onOpenPet) {
            return (
              <button
                key={pet.id}
                type="button"
                className="cc-team-pet is-interactive"
                onClick={() => onOpenPet(pet.id)}
              >
                {cardInner}
              </button>
            );
          }

          return (
            <article key={pet.id} className="cc-team-pet">
              {cardInner}
            </article>
          );
        })}
      </div>
    </section>
  );
}
