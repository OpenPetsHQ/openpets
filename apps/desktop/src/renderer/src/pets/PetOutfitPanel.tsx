import React, { useEffect, useMemo, useState } from "react";
import { IconCalendarEvent, IconCheck, IconLock, IconShirt, IconShoppingBag } from "@tabler/icons-react";

import { PetPreviewCard } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { TileSkeletons } from "../components/ui/Loading.js";
import { installedPetSpritesheetUrl, type PetSpriteLayout } from "../pet-preview-state.js";
import {
  RarityBadge,
  UnlockRequirementCallout,
  type MotionUnlockActionHandlers,
} from "./motion-rarity.js";
import { outfitDisplayName } from "./OutfitSchedule.js";
import type { PetDetailTranslate } from "./pet-detail-types.js";
import type { PetWardrobeState } from "./use-pet-wardrobe.js";
import { defaultOutfitId } from "./wardrobe-state.js";

/** Outfit selector and schedule trigger panel for an installed pet. */
export function OutfitPanel({
  petId,
  petName,
  spriteLayout,
  previewFormat,
  previewWidth,
  previewHeight,
  state,
  claimingTargetKey = null,
  unlockHandlers,
  onOpenSchedule,
  t,
}: {
  readonly petId: string;
  readonly petName: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly previewFormat?: "image" | "atlas";
  readonly previewWidth?: number;
  readonly previewHeight?: number;
  readonly state: PetWardrobeState;
  readonly claimingTargetKey?: string | null;
  readonly unlockHandlers?: MotionUnlockActionHandlers;
  readonly onOpenSchedule: () => void;
  readonly t: PetDetailTranslate;
}) {
  const [inspectedLockedId, setInspectedLockedId] = useState<string | null>(null);
  const wardrobe = state.wardrobe;
  const outfitById = useMemo(
    () => new Map((wardrobe?.outfits ?? []).map((outfit) => [outfit.id, outfit])),
    [wardrobe?.outfits],
  );
  const outfitIds = wardrobe ? [defaultOutfitId, ...wardrobe.outfits.map((outfit) => outfit.id)] : [defaultOutfitId];
  const wearing = wardrobe?.wearing ?? wardrobe?.requested ?? defaultOutfitId;
  const outfitName = (id: string): string => (wardrobe ? outfitDisplayName(wardrobe, id, t) : t("pets.wardrobe.defaultOutfit"));
  const hasFailedWindow = wardrobe?.rendered.some(
    (rendered) => rendered.status === "failed" && rendered.requestedOutfitId === wardrobe.requested,
  ) ?? false;
  const scheduleActive = wardrobe?.choice === "auto";
  const inspectedOutfit = inspectedLockedId ? outfitById.get(inspectedLockedId) : undefined;
  const inspectedUnlockState = inspectedOutfit?.unlockState && !inspectedOutfit.unlockState.unlocked
    ? inspectedOutfit.unlockState
    : null;

  useEffect(() => {
    if (inspectedLockedId && !inspectedUnlockState) {
      setInspectedLockedId(null);
    }
  }, [inspectedLockedId, inspectedUnlockState]);

  let summary = wardrobe === undefined ? "" : t("cc.pet.outfit.single", { name: petName });
  if (wardrobe && wardrobe.outfits.length > 0) {
    summary = scheduleActive
      ? t("cc.pet.outfit.following", { outfit: outfitName(wardrobe.scheduled) })
      : t("cc.pet.outfit.wearing", { outfit: outfitName(wardrobe.choice) });
  }

  return (
    <div className="cc-panel cc-outfit-panel">
      <div className="cc-panel-head">
        <h2>{t("cc.pet.outfit.title")}</h2>
        <span className="cc-spacer" />
        {wardrobe && wardrobe.outfits.length > 0 && (
          <Button
            variant="secondary"
            size="compact"
            icon={<IconCalendarEvent />}
            onClick={onOpenSchedule}
          >
            {t("cc.pet.outfit.schedule")}
            {scheduleActive && <span className="cc-btn-dot" aria-hidden="true" />}
          </Button>
        )}
      </div>

      {wardrobe === undefined ? (
        <TileSkeletons count={2} className="cc-outfit-grid" label={t("cc.schedule.loading")} />
      ) : (
        <div className="cc-outfit-grid" role="radiogroup" aria-label={t("cc.pet.outfit.label", { name: petName })}>
          {outfitIds.map((id) => {
            const active = id === wearing;
            const outfitMeta = outfitById.get(id);
            const locked = Boolean(outfitMeta?.unlockState && !outfitMeta.unlockState.unlocked);
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`cc-outfit ${active ? "active" : ""} ${locked ? "is-locked" : ""}`}
                disabled={!wardrobe || state.saving}
                onClick={() => {
                  if (!wardrobe) return;
                  if (locked) {
                    setInspectedLockedId((current) => (current === id ? null : id));
                    return;
                  }
                  setInspectedLockedId(null);
                  if (active && wardrobe.choice !== "auto") return;
                  void state.apply({ outfit: id });
                }}
              >
                {active && !locked && <span className="cc-pick-check" aria-hidden="true"><IconCheck /></span>}
                {locked && (
                  <span className="cc-outfit-lock-badge" title={t("cc.unlock.locked")} aria-hidden="true">
                    <IconLock size={12} />
                  </span>
                )}
                <span className="cc-outfit-art">
                  <PetPreviewCard
                    src={installedPetSpritesheetUrl(petId, id)}
                    label={outfitName(id)}
                    spriteLayout={spriteLayout}
                    previewFormat={wardrobe?.previewFormat ?? previewFormat}
                    previewWidth={wardrobe?.previewWidth ?? previewWidth}
                    previewHeight={wardrobe?.previewHeight ?? previewHeight}
                    size="mini"
                  />
                </span>
                <span className="cc-outfit-name">{outfitName(id)}</span>
                {outfitMeta && ((outfitMeta.rarity && outfitMeta.rarity !== "common") || outfitMeta.edition) && (
                  <span className="cc-outfit-badges">
                    <RarityBadge rarity={outfitMeta.rarity} edition={outfitMeta.edition} showEdition compact />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {inspectedOutfit && inspectedUnlockState && unlockHandlers && (
        <UnlockRequirementCallout
          state={inspectedUnlockState}
          title={inspectedOutfit.displayName}
          claiming={claimingTargetKey === inspectedUnlockState.targetKey}
          handlers={unlockHandlers}
        />
      )}

      <div className="cc-panel-foot">
        {summary && <span className="cc-foot-note"><IconShirt /><span>{summary}</span></span>}
        <span className="cc-spacer" />
        {hasFailedWindow && (
          <Button variant="secondary" size="compact" disabled={state.saving} onClick={() => void state.retry()}>
            {t("cc.pet.outfit.retry")}
          </Button>
        )}
      </div>
      {state.getCatalogOutfits && (
        <button
          type="button"
          className="cc-soft-btn"
          disabled={state.saving}
          onClick={() => void state.getCatalogOutfits?.()}
        >
          <IconShoppingBag aria-hidden="true" />
          {t("cc.pet.outfit.getNew")}
        </button>
      )}
      {state.error && <p className="cc-error" role="alert">{state.error}</p>}
    </div>
  );
}
