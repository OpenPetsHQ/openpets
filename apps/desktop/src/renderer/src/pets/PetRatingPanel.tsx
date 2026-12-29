import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  IconChevronDown,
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
import { useAnchoredPopover } from "../hooks/useAnchoredPopover.js";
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
 * because they are saved with the rating. On a page they open in a card above
 * it (`floatingTags`), so rating never moves anything around it.
 */
export function PetRatingPanel({
  petName,
  stats,
  userRating,
  floatingTags = false,
  onRate,
  t,
}: {
  readonly petName: string;
  readonly stats?: CatalogPetInsights | null;
  readonly userRating?: PersistedPetRating | null;
  readonly floatingTags?: boolean;
  readonly onRate: RatePet;
  readonly t: PetDetailTranslate;
}) {
  const [hoveredPaws, setHoveredPaws] = useState<number | null>(null);
  const [celebrating, setCelebrating] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const celebrationTimer = useRef<number | undefined>(undefined);
  const inputRef = useRef<HTMLDivElement | null>(null);
  const tagsButtonRef = useRef<HTMLButtonElement | null>(null);
  const tagsPopoverRef = useRef<HTMLDivElement | null>(null);
  const myPaws = userRating?.paws ?? 0;
  const myTags = userRating?.tags ?? [];
  const shownPaws = hoveredPaws ?? myPaws;
  const mood = shownPaws > 0 ? t(moodLabelKeys[shownPaws - 1]) : "";
  const tagsQuestion = t("cc.pet.rating.vibesLabel", { max: maxPetRatingTags });

  function closeTags(): void {
    if (tagsPopoverRef.current?.contains(document.activeElement)) tagsButtonRef.current?.focus();
    setTagsOpen(false);
  }

  useAnchoredPopover({
    open: floatingTags && tagsOpen && myPaws > 0,
    onClose: closeTags,
    triggerRef: inputRef,
    popoverRef: tagsPopoverRef,
    placement: "bottom-start",
    offset: 6,
    returnFocusOnEscape: false,
  });

  useEffect(() => () => window.clearTimeout(celebrationTimer.current), []);

  function ratePaws(paws: number): void {
    setTagsOpen(true);
    if (paws === myPaws) return;
    onRate(paws, myTags);
    window.clearTimeout(celebrationTimer.current);
    setCelebrating(paws === pawScoreSteps.length);
    if (paws === pawScoreSteps.length) {
      celebrationTimer.current = window.setTimeout(() => setCelebrating(false), celebrationMs);
    }
  }

  function clearRating(): void {
    closeTags();
    onRate(null, []);
  }

  function toggleTag(tag: PetRatingTagId): void {
    const nextTags = myTags.includes(tag)
      ? myTags.filter((candidate) => candidate !== tag)
      : [...myTags, tag];
    if (nextTags.length <= maxPetRatingTags) onRate(myPaws, nextTags);
  }

  const tagPicker = myPaws > 0 && (
    <div className="cc-rating-vibes">
      <div className="cc-rating-vibes-head">
        <span>{tagsQuestion}</span>
        <button type="button" className="cc-link-button" onClick={clearRating}>
          {t("cc.pet.rating.clear")}
        </button>
      </div>
      <VibeTags stats={stats} selected={myTags} onToggle={toggleTag} t={t} />
    </div>
  );

  return (
    <section className="cc-rating" aria-label={t("cc.pet.rating.sectionLabel", { name: petName })}>
      <div className="cc-rating-main">
        <div className="cc-rating-copy">
          <h2>{t("cc.pet.rating.title", { name: petName })}</h2>
          <CommunityScore stats={stats} t={t} />
        </div>

        <div ref={inputRef} className="cc-rating-input">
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
          {floatingTags && myPaws > 0 ? (
            <button
              ref={tagsButtonRef}
              type="button"
              className="cc-rating-mood"
              aria-expanded={tagsOpen}
              title={tagsQuestion}
              onClick={() => setTagsOpen((current) => !current)}
            >
              <span role="status">{mood}</span>
              {myTags.map((tag) => <React.Fragment key={tag}>{vibeTagMeta[tag].icon}</React.Fragment>)}
              <IconChevronDown className="cc-rating-mood-open" aria-hidden="true" />
            </button>
          ) : (
            <span className="cc-rating-mood" role="status">{mood}</span>
          )}
        </div>
      </div>

      {floatingTags
        ? <div ref={tagsPopoverRef} popover="manual" className="cc-popover cc-rate-popover">{tagPicker}</div>
        : tagPicker}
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
            <span className="cc-vibe-label">{t(meta.labelKey)}</span>
            {count > 0 && <span className="cc-vibe-count">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}
