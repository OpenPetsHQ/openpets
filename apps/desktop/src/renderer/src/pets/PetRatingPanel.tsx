import { useEffect, useRef, useState } from "react";
import { IconPawFilled, IconSparkles } from "@tabler/icons-react";

import type { PersistedPetRating } from "../../../pets/pet-rating-contract.js";
import { pawScoreSteps } from "../components/PawScore.js";
import type { PetDetailTranslate } from "./pet-detail-types.js";

/** What one to five paws mean, in order. */
const moodLabelKeys = [
  "cc.pet.rating.mood.1",
  "cc.pet.rating.mood.2",
  "cc.pet.rating.mood.3",
  "cc.pet.rating.mood.4",
  "cc.pet.rating.mood.5",
] as const;

const celebrationMs = 1_500;

/** Saves a rating; null paws removes it. */
export type RatePet = (paws: number | null) => void;

/** The user's own rating: one click on five paws. What everyone gave is one of the numbers in About. */
export function PetRatingPanel({
  petName,
  userRating,
  onRate,
  t,
}: {
  readonly petName: string;
  readonly userRating?: PersistedPetRating | null;
  readonly onRate: RatePet;
  readonly t: PetDetailTranslate;
}) {
  const [hoveredPaws, setHoveredPaws] = useState<number | null>(null);
  const [celebrating, setCelebrating] = useState(false);
  const celebrationTimer = useRef<number | undefined>(undefined);
  const myPaws = userRating?.paws ?? 0;
  const shownPaws = hoveredPaws ?? myPaws;
  const mood = shownPaws > 0 ? t(moodLabelKeys[shownPaws - 1]) : "";

  useEffect(() => () => window.clearTimeout(celebrationTimer.current), []);

  function ratePaws(paws: number): void {
    if (paws === myPaws) return;
    onRate(paws);
    window.clearTimeout(celebrationTimer.current);
    setCelebrating(paws === pawScoreSteps.length);
    if (paws === pawScoreSteps.length) {
      celebrationTimer.current = window.setTimeout(() => setCelebrating(false), celebrationMs);
    }
  }

  return (
    <section className="cc-rating" aria-label={t("cc.pet.rating.sectionLabel", { name: petName })}>
      <div className="cc-rating-head">
        <h2>{myPaws > 0 ? t("cc.pet.rating.yourRating") : t("cc.pet.rating.title", { name: petName })}</h2>
        {myPaws > 0 && (
          <button type="button" className="cc-link-button" onClick={() => onRate(null)}>
            {t("cc.pet.rating.clear")}
          </button>
        )}
      </div>

      <div className="cc-rating-input">
        <div className="cc-rating-paws" onPointerLeave={() => setHoveredPaws(null)}>
          {pawScoreSteps.map((paws) => {
            const label = t("cc.pet.rating.ariaValue", { paws });
            return (
              <button
                key={paws}
                type="button"
                className={paws <= shownPaws ? "is-on" : ""}
                aria-pressed={paws === myPaws}
                aria-label={label}
                title={label}
                onPointerEnter={(event) => {
                  if (event.pointerType !== "touch") setHoveredPaws(paws);
                }}
                onClick={() => ratePaws(paws)}
              >
                <IconPawFilled aria-hidden="true" />
              </button>
            );
          })}
          {celebrating && (
            <span className="cc-paw-burst" aria-hidden="true">
              <IconPawFilled className="cc-paw-burst-p1" />
              <IconSparkles className="cc-paw-burst-p2" />
              <IconPawFilled className="cc-paw-burst-p3" />
            </span>
          )}
        </div>
        <span className="cc-rating-mood" role="status">{mood}</span>
      </div>
    </section>
  );
}
