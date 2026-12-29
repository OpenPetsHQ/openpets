import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  IconCode,
  IconCoffee,
  IconMoodSmile,
  IconPawFilled,
  IconShirt,
  IconSparkles,
  IconWand,
} from "@tabler/icons-react";

import type { CatalogPetInsights } from "../../../pets/pet-insights-snapshot.js";
import {
  maxPetRatingTags,
  petRatingTagIds,
  type PersistedPetRating,
  type PetRatingTagId,
} from "../../../pets/pet-rating-contract.js";
import { PawScore, pawScoreSteps } from "../components/PawScore.js";
import type { PetDetailTranslate } from "./pet-detail-types.js";

const vibeTagMeta: Readonly<Record<PetRatingTagId, { readonly labelKey: string; readonly icon: React.ReactNode }>> = {
  smooth_motion: { labelKey: "cc.pet.rating.tag.smooth_motion", icon: <IconSparkles aria-hidden="true" /> },
  cozy_vibe: { labelKey: "cc.pet.rating.tag.cozy_vibe", icon: <IconCoffee aria-hidden="true" /> },
  expressive: { labelKey: "cc.pet.rating.tag.expressive", icon: <IconMoodSmile aria-hidden="true" /> },
  great_outfits: { labelKey: "cc.pet.rating.tag.great_outfits", icon: <IconShirt aria-hidden="true" /> },
  funny_tricks: { labelKey: "cc.pet.rating.tag.funny_tricks", icon: <IconWand aria-hidden="true" /> },
  coding_buddy: { labelKey: "cc.pet.rating.tag.coding_buddy", icon: <IconCode aria-hidden="true" /> },
};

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
export type RatePet = (paws: number | null, tags: readonly PetRatingTagId[]) => void;

/**
 * Rate a pet with one click on five paws. What others gave sits under the
 * title; the "what stands out" tags only appear once the user has rated,
 * because they are saved with the rating.
 */
export function PetRatingPanel({
  petName,
  stats,
  userRating,
  onRate,
  t,
}: {
  readonly petName: string;
  readonly stats?: CatalogPetInsights | null;
  readonly userRating?: PersistedPetRating | null;
  readonly onRate: RatePet;
  readonly t: PetDetailTranslate;
}) {
  const [hoveredPaws, setHoveredPaws] = useState<number | null>(null);
  const [celebrating, setCelebrating] = useState(false);
  const celebrationTimer = useRef<number | undefined>(undefined);
  const myPaws = userRating?.paws ?? 0;
  const myTags = userRating?.tags ?? [];
  const shownPaws = hoveredPaws ?? myPaws;

  useEffect(() => () => window.clearTimeout(celebrationTimer.current), []);

  function ratePaws(paws: number): void {
    if (paws === myPaws) return;
    onRate(paws, myTags);
    window.clearTimeout(celebrationTimer.current);
    setCelebrating(paws === pawScoreSteps.length);
    if (paws === pawScoreSteps.length) {
      celebrationTimer.current = window.setTimeout(() => setCelebrating(false), celebrationMs);
    }
  }

  function toggleTag(tag: PetRatingTagId): void {
    const nextTags = myTags.includes(tag)
      ? myTags.filter((candidate) => candidate !== tag)
      : [...myTags, tag];
    if (nextTags.length <= maxPetRatingTags) onRate(myPaws, nextTags);
  }

  return (
    <section className="cc-rating" aria-label={t("cc.pet.rating.sectionLabel", { name: petName })}>
      <div className="cc-rating-main">
        <div className="cc-rating-copy">
          <h2>{t("cc.pet.rating.title", { name: petName })}</h2>
          <CommunityScore stats={stats} t={t} />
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
          <span className="cc-rating-mood" role="status">
            {shownPaws > 0 ? t(moodLabelKeys[shownPaws - 1]) : ""}
          </span>
        </div>
      </div>

      {myPaws > 0 && (
        <div className="cc-rating-vibes">
          <div className="cc-rating-vibes-head">
            <span>{t("cc.pet.rating.vibesLabel", { max: maxPetRatingTags })}</span>
            <button type="button" className="cc-link-button" onClick={() => onRate(null, [])}>
              {t("cc.pet.rating.clear")}
            </button>
          </div>
          <VibeTags stats={stats} selected={myTags} onToggle={toggleTag} t={t} />
        </div>
      )}
    </section>
  );
}

function CommunityScore({ stats, t }: {
  readonly stats?: CatalogPetInsights | null;
  readonly t: PetDetailTranslate;
}) {
  const average = stats?.ratingAverage ?? null;
  const count = stats?.ratingCount ?? 0;
  if (average === null || count === 0) {
    return <p className="cc-rating-community">{t("cc.pet.rating.first")}</p>;
  }
  return (
    <p className="cc-rating-community">
      <PawScore value={average} label={t("cc.pet.rating.meterValue", { average: average.toFixed(1) })} />
      <strong>{average.toFixed(1)}</strong>
      <span>
        {t(count === 1 ? "cc.pet.rating.countOne" : "cc.pet.rating.countMany", { count: count.toLocaleString() })}
      </span>
    </p>
  );
}

function VibeTags({ stats, selected, onToggle, t }: {
  readonly stats?: CatalogPetInsights | null;
  readonly selected: readonly PetRatingTagId[];
  readonly onToggle: (tag: PetRatingTagId) => void;
  readonly t: PetDetailTranslate;
}) {
  const countByTag = useMemo(
    () => new Map((stats?.topTags ?? []).map((item) => [item.id, item.count])),
    [stats?.topTags],
  );
  const atLimit = selected.length >= maxPetRatingTags;

  return (
    <div className="cc-vibe-row">
      {petRatingTagIds.map((tag) => {
        const meta = vibeTagMeta[tag];
        const active = selected.includes(tag);
        const count = countByTag.get(tag) ?? 0;
        return (
          <button
            key={tag}
            type="button"
            className={`cc-vibe-chip ${active ? "is-selected" : ""}`}
            aria-pressed={active}
            disabled={atLimit && !active}
            onClick={() => onToggle(tag)}
          >
            {meta.icon}
            <span>{t(meta.labelKey)}</span>
            {count > 0 && <span className="cc-vibe-count">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}
