import defaultThumbUrl from "../../../../assets/built-in-pet/thumbnail.webp";
import { SpriteFrame, installedPetSpritesheetUrl } from "../components/PetSprite.js";
import { useI18n } from "../i18n.js";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import type { TeamPetEntry } from "./teams-types.js";

export type TeamPetsSectionProps = {
  readonly pets: readonly TeamPetEntry[];
  readonly spriteLayouts: ReadonlyMap<string, PetSpriteLayout>;
};

/** Pets the organization ships to this device. They are managed by the team, not edited here. */
export function TeamPetsSection({ pets, spriteLayouts }: TeamPetsSectionProps) {
  const { t } = useI18n();

  if (pets.length === 0) {
    return (
      <div className="cc-empty">
        <strong>{t("cc.teams.pets.emptyTitle")}</strong>
        <span>{t("cc.teams.pets.emptyBody")}</span>
      </div>
    );
  }

  return (
    <section className="cc-group" data-team-pets>
      <p className="cc-muted">{t("cc.teams.pets.description")}</p>
      <div className="cc-team-pet-grid">
        {pets.map((pet) => (
          <article key={pet.id} className="cc-team-pet">
            <span className="cc-team-pet-art">
              {spriteLayouts.has(pet.id) ? (
                <SpriteFrame
                  src={installedPetSpritesheetUrl(pet.id)}
                  label={pet.displayName}
                  spriteLayout={spriteLayouts.get(pet.id)}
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
          </article>
        ))}
      </div>
    </section>
  );
}
