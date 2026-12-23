import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  IconCode,
  IconCoffee,
  IconMoodSmile,
  IconPawFilled,
  IconShirt,
  IconSparkles,
  IconWand,
  IconX,
} from "@tabler/icons-react";

import type { CatalogPetInsights } from "../../../pets/pet-catalog-insights.js";
import {
  maxPetRatingTags,
  petRatingTagIds,
  type PersistedPetRating,
  type PetRatingTagId,
} from "../../../pets/pet-rating-contract.js";
import type { PetDetailTranslate } from "./pet-detail-types.js";

const pawMoodKeys: Readonly<Record<number, string>> = {
  1: "cc.pet.rating.mood.1",
  2: "cc.pet.rating.mood.2",
  3: "cc.pet.rating.mood.3",
  4: "cc.pet.rating.mood.4",
  5: "cc.pet.rating.mood.5",
};

const vibeTagMeta: Readonly<Record<PetRatingTagId, { readonly labelKey: string; readonly icon: React.ReactNode }>> = {
  smooth_motion: { labelKey: "cc.pet.rating.tag.smooth_motion", icon: <IconSparkles aria-hidden="true" /> },
  cozy_vibe: { labelKey: "cc.pet.rating.tag.cozy_vibe", icon: <IconCoffee aria-hidden="true" /> },
  expressive: { labelKey: "cc.pet.rating.tag.expressive", icon: <IconMoodSmile aria-hidden="true" /> },
  great_outfits: { labelKey: "cc.pet.rating.tag.great_outfits", icon: <IconShirt aria-hidden="true" /> },
  funny_tricks: { labelKey: "cc.pet.rating.tag.funny_tricks", icon: <IconWand aria-hidden="true" /> },
  coding_buddy: { labelKey: "cc.pet.rating.tag.coding_buddy", icon: <IconCode aria-hidden="true" /> },
};

/**
 * Interactive 1-5 paw rating widget + 1-tap vibe tags + community breakdown.
 * Uses native `<meter>` for read-only community scores and `<input type="range">`
 * for accessible keyboard/pointer rating selection with live hover preview.
 */
export function PetRatingPanel({
  petName,
  stats,
  userRating,
  installed,
  variant = "card",
  onRate,
  t,
}: {
  readonly petName: string;
  readonly stats?: CatalogPetInsights | null;
  readonly userRating?: PersistedPetRating | null;
  readonly installed: boolean;
  readonly variant?: "card" | "embedded";
  readonly onRate: (paws: number | null, tags: readonly PetRatingTagId[]) => void;
  readonly t: PetDetailTranslate;
}) {
  const inputId = useId();
  const scoreLabelId = useId();
  const rangeRef = useRef<HTMLInputElement>(null);
  const celebrateTimerRef = useRef<number | null>(null);

  const [hoverPaws, setHoverPaws] = useState<number | null>(null);
  const [draftTags, setDraftTags] = useState<readonly PetRatingTagId[]>([]);
  const [needsPawsHint, setNeedsPawsHint] = useState(false);
  const [celebrating, setCelebrating] = useState(false);

  const currentPaws = userRating?.paws ?? 0;
  const activeTags: readonly PetRatingTagId[] = currentPaws > 0
    ? (userRating?.tags ?? [])
    : draftTags;
  const previewPaws = hoverPaws ?? currentPaws;

  const average = stats?.ratingAverage ?? null;
  const ratingCount = stats?.ratingCount ?? 0;
  const distribution = stats?.ratingDistribution ?? [0, 0, 0, 0, 0];
  const tagCounts = useMemo(() => {
    const map = new Map<PetRatingTagId, number>();
    for (const item of stats?.topTags ?? []) {
      map.set(item.id, item.count);
    }
    return map;
  }, [stats?.topTags]);

  useEffect(() => {
    if (currentPaws > 0) {
      setDraftTags([]);
      setNeedsPawsHint(false);
    }
  }, [currentPaws]);

  useEffect(() => {
    return () => {
      if (celebrateTimerRef.current !== null) {
        window.clearTimeout(celebrateTimerRef.current);
      }
    };
  }, []);

  function triggerCelebration(): void {
    setCelebrating(false);
    if (celebrateTimerRef.current !== null) {
      window.clearTimeout(celebrateTimerRef.current);
    }
    window.requestAnimationFrame(() => {
      setCelebrating(true);
      celebrateTimerRef.current = window.setTimeout(() => {
        setCelebrating(false);
        celebrateTimerRef.current = null;
      }, 1_500);
    });
  }

  function clearPointerPreview(): void {
    setHoverPaws(null);
    rangeRef.current?.style.removeProperty("--pointer-x");
  }

  function handlePointerMove(event: React.PointerEvent<HTMLInputElement>): void {
    if (event.pointerType === "touch") return;
    const node = event.currentTarget;
    const rect = node.getBoundingClientRect();
    if (rect.width <= 0) return;
    const isRtl = window.getComputedStyle(node).direction === "rtl";
    const offsetX = isRtl ? rect.right - event.clientX : event.clientX - rect.left;
    const normalized = Math.min(1, Math.max(0, offsetX / rect.width));
    node.style.setProperty("--pointer-x", String(normalized));
    // Track width covers values 0..5 across 6 equal step slots; map pointer to 0..5.
    const raw = -0.5 + normalized * 6;
    const snapped = Math.min(5, Math.max(0, Math.round(raw)));
    setHoverPaws(snapped > 0 ? snapped : null);
  }

  function handleRangeChange(event: React.ChangeEvent<HTMLInputElement>): void {
    const nextValue = Number(event.currentTarget.value);
    clearPointerPreview();
    if (!Number.isInteger(nextValue) || nextValue <= 0) {
      onRate(null, []);
      return;
    }
    const clamped = Math.min(5, Math.max(1, nextValue));
    const tagsToSubmit = currentPaws > 0 ? (userRating?.tags ?? []) : draftTags;
    onRate(clamped, tagsToSubmit);
    if (clamped === 5 && currentPaws !== 5) {
      triggerCelebration();
    }
  }

  function handleToggleTag(tagId: PetRatingTagId): void {
    const hasTag = activeTags.includes(tagId);
    let nextTags: readonly PetRatingTagId[];
    if (hasTag) {
      nextTags = activeTags.filter((candidate) => candidate !== tagId);
    } else {
      if (activeTags.length >= maxPetRatingTags) {
        return;
      }
      nextTags = [...activeTags, tagId];
    }

    if (currentPaws > 0) {
      onRate(currentPaws, nextTags);
    } else {
      setDraftTags(nextTags);
      setNeedsPawsHint(nextTags.length > 0);
      rangeRef.current?.focus();
    }
  }

  const moodText = previewPaws > 0
    ? t(pawMoodKeys[previewPaws] ?? "cc.pet.rating.mood.5")
    : (installed
      ? t("cc.pet.rating.promptInstalled", { name: petName })
      : t("cc.pet.rating.promptBrowse"));

  const valueText = currentPaws > 0
    ? t("cc.pet.rating.ariaValue", { paws: currentPaws })
    : t("cc.pet.rating.ariaUnrated");

  const meterValueText = average !== null && ratingCount > 0
    ? t("cc.pet.rating.meterValue", { average: average.toFixed(1) })
    : t("cc.pet.rating.noRatings");

  const maxBucketCount = Math.max(1, ...distribution);
  const showBreakdown = ratingCount >= 2;
  const rangeStyle = {
    "--min": 0,
    "--max": 5,
    "--step": 1,
    "--control-value": currentPaws,
  } as React.CSSProperties;
  const meterStyle = {
    "--max": 5,
    "--control-value": average ?? 0,
  } as React.CSSProperties;

  return (
    <section
      className={`cc-rating-panel ${variant === "embedded" ? "is-embedded" : "cc-panel"} ${celebrating ? "is-celebrating" : ""}`}
      aria-label={t("cc.pet.rating.sectionLabel", { name: petName })}
    >
      <div className="cc-rating-top">
        <div className="cc-rating-summary">
          {average !== null && ratingCount > 0 ? (
            <>
              <div className="cc-rating-score-row">
                <span className="cc-rating-big-score" id={scoreLabelId}>
                  {average.toFixed(1)}
                </span>
                <div className="cc-rating-meter-col">
                  <meter
                    className="cc-paw-meter"
                    min={0}
                    max={5}
                    value={average}
                    style={meterStyle}
                    aria-labelledby={scoreLabelId}
                    aria-valuetext={meterValueText}
                  >
                    {meterValueText}
                  </meter>
                  <span className="cc-rating-count">
                    {t(
                      ratingCount === 1 ? "cc.pet.rating.countOne" : "cc.pet.rating.countMany",
                      { count: ratingCount.toLocaleString() },
                    )}
                  </span>
                </div>
              </div>
              {showBreakdown && variant === "card" && (
                <div className="cc-rating-bars" aria-hidden="true">
                  {[5, 4, 3, 2, 1].map((paws) => {
                    const count = distribution[paws - 1] ?? 0;
                    const widthPct = Math.round((count / maxBucketCount) * 100);
                    return (
                      <div key={paws} className="cc-rating-bar-row">
                        <span className="cc-rating-bar-label">{paws}</span>
                        <span className="cc-rating-bar-track">
                          <span className="cc-rating-bar-fill" style={{ width: `${widthPct}%` }} />
                        </span>
                        <span className="cc-rating-bar-count">{count}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <div className="cc-rating-empty-score">
              <span className="cc-rating-empty-icon" aria-hidden="true">
                <IconPawFilled />
              </span>
              <div>
                <strong className="cc-rating-empty-title">{t("cc.pet.rating.firstTitle")}</strong>
                <span className="cc-rating-count">{t("cc.pet.rating.firstHint")}</span>
              </div>
            </div>
          )}
        </div>

        <div className="cc-rating-picker">
          <div className="cc-rating-picker-head">
            <label htmlFor={inputId} className="cc-rating-picker-label">
              {currentPaws > 0
                ? t("cc.pet.rating.yourRating")
                : t("cc.pet.rating.rateLabel")}
            </label>
            {currentPaws > 0 && (
              <button
                type="button"
                className="cc-rating-clear-btn"
                onClick={() => onRate(null, [])}
              >
                <IconX aria-hidden="true" />
                {t("cc.pet.rating.clear")}
              </button>
            )}
          </div>

          <div className="cc-paw-control-row">
            <input
              ref={rangeRef}
              id={inputId}
              type="range"
              className="cc-paw-range"
              min={0}
              max={5}
              step={1}
              value={currentPaws}
              style={rangeStyle}
              aria-valuetext={valueText}
              onChange={handleRangeChange}
              onPointerMove={handlePointerMove}
              onPointerLeave={clearPointerPreview}
              onPointerCancel={clearPointerPreview}
              onBlur={clearPointerPreview}
            />
            <output
              htmlFor={inputId}
              aria-hidden="true"
              className={`cc-paw-mood ${previewPaws === 5 ? "is-max" : ""}`}
            >
              {moodText}
            </output>
            {celebrating && (
              <span className="cc-paw-burst" aria-hidden="true">
                <IconPawFilled className="cc-paw-burst-p1" />
                <IconSparkles className="cc-paw-burst-p2" />
                <IconPawFilled className="cc-paw-burst-p3" />
              </span>
            )}
          </div>

          <p className="cc-rating-status" role="status" aria-live="polite">
            {celebrating
              ? t("cc.pet.rating.celebrateFive", { name: petName })
              : needsPawsHint
                ? t("cc.pet.rating.pickPawsHint")
                : (currentPaws > 0
                  ? t("cc.pet.rating.savedHint", { max: maxPetRatingTags })
                  : null)}
          </p>
        </div>
      </div>

      <div className="cc-vibe-section">
        <span className="cc-vibe-label">
          {t("cc.pet.rating.vibesLabel", { count: activeTags.length, max: maxPetRatingTags })}
        </span>
        <div className="cc-vibe-row">
          {petRatingTagIds.map((tagId) => {
            const meta = vibeTagMeta[tagId];
            const selected = activeTags.includes(tagId);
            const atLimit = !selected && activeTags.length >= maxPetRatingTags;
            const communityCount = tagCounts.get(tagId) ?? 0;
            const visibleCount = communityCount > 0 ? communityCount : (selected ? 1 : 0);
            return (
              <button
                key={tagId}
                type="button"
                className={`cc-vibe-chip ${selected ? "is-selected" : ""} ${atLimit ? "is-capped" : ""}`}
                aria-pressed={selected}
                aria-disabled={atLimit || undefined}
                onClick={() => handleToggleTag(tagId)}
              >
                {meta.icon}
                <span>{t(meta.labelKey)}</span>
                {visibleCount > 0 && (
                  <span className="cc-vibe-count">{visibleCount}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
