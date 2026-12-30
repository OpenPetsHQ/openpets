import React, { useEffect, useMemo, useState } from "react";
import { IconCalendarEvent, IconCheck, IconLock, IconShoppingBag } from "@tabler/icons-react";

import { Button } from "../components/ui/Button.js";
import { TileSkeletons } from "../components/ui/Loading.js";
import { NewOutfitTile, OutfitIdeas, StudioOutfitTile } from "../studio/OutfitTiles.js";
import { listOutfitsToAdd } from "../studio/pet-makeover.js";
import { RemixNote } from "../studio/RemixNote.js";
import {
  RarityBadge,
  UnlockRequirementCallout,
  type MotionUnlockActionHandlers,
} from "./motion-rarity.js";
import { OutfitPicture } from "./OutfitPicture.js";
import type { PetDetailPet, PetDetailTranslate, PetStudioActions } from "./pet-detail-types.js";
import type { PetWardrobeState } from "./use-pet-wardrobe.js";
import { defaultOutfitId, outfitDisplayName } from "./wardrobe-state.js";

/** Installed pet Outfits tab: what the pet wears, its outfit schedule, and the way to new outfits. */
export function OutfitsTab({
  pet,
  petName,
  state,
  studio,
  claimingTargetKey = null,
  unlockHandlers,
  onOpenSchedule,
  t,
}: {
  readonly pet: PetDetailPet;
  readonly petName: string;
  readonly state: PetWardrobeState;
  readonly studio: PetStudioActions;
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

  const outfitsToAdd = listOutfitsToAdd(studio.makeover.project, new Set(outfitById.keys()));
  const hasOutfits = outfitById.size > 0 || outfitsToAdd.length > 0;
  const showsIdeas = wardrobe !== undefined && !hasOutfits && studio.onNewOutfit !== null;
  const showsRemixNote = !studio.onNewOutfit && !studio.makeover.project && studio.onRemix !== null;
  // Its usual look alone is nothing to choose from; the way to a first outfit takes its place.
  const showsOutfits = hasOutfits || !(showsIdeas || showsRemixNote);

  useEffect(() => {
    if (inspectedLockedId && !inspectedUnlockState) {
      setInspectedLockedId(null);
    }
  }, [inspectedLockedId, inspectedUnlockState]);

  const isOnlyOutfit = wardrobe !== undefined && showsOutfits && outfitsToAdd.length === 0;
  let summary = isOnlyOutfit ? t("cc.pet.outfit.single", { name: petName }) : "";
  if (wardrobe && wardrobe.outfits.length > 0) {
    summary = scheduleActive
      ? t("cc.pet.outfit.following", { outfit: outfitName(wardrobe.scheduled) })
      : t("cc.pet.outfit.wearing", { outfit: outfitName(wardrobe.choice) });
  }

  const hasHead = summary !== "" || hasFailedWindow || state.getCatalogOutfits !== null;

  return (
    <section className="cc-group">
      {hasHead && (
        <div className="cc-outfits-head">
          {summary && <p className="cc-muted">{summary}</p>}
          <span className="cc-spacer" />
          {hasFailedWindow && (
            <Button variant="secondary" size="compact" disabled={state.saving} onClick={() => void state.retry()}>
              {t("cc.pet.outfit.retry")}
            </Button>
          )}
          {state.getCatalogOutfits && (
            <Button
              variant="secondary"
              size="compact"
              icon={<IconShoppingBag />}
              disabled={state.saving}
              onClick={() => void state.getCatalogOutfits?.()}
            >
              {t("cc.pet.outfit.getNew")}
            </Button>
          )}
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
      )}

      {wardrobe === undefined && (
        <TileSkeletons count={3} className="cc-outfit-grid" label={t("cc.schedule.loading")} />
      )}
      {wardrobe !== undefined && showsOutfits && (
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
                title={outfitName(id)}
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
                <OutfitPicture pet={pet} wardrobe={wardrobe} outfitId={id} label={outfitName(id)} />
                <span className="cc-outfit-name">{outfitName(id)}</span>
                {outfitMeta && ((outfitMeta.rarity && outfitMeta.rarity !== "common") || outfitMeta.edition) && (
                  <span className="cc-outfit-badges">
                    <RarityBadge rarity={outfitMeta.rarity} edition={outfitMeta.edition} showEdition compact />
                  </span>
                )}
              </button>
            );
          })}
          {outfitsToAdd.map((outfit) => (
            <StudioOutfitTile
              key={outfit.projectId}
              outfit={outfit}
              readyNote={t("cc.outfits.status.ready")}
              onOpen={() => studio.onOpenOutfit(outfit.projectId)}
            />
          ))}
          {studio.onNewOutfit && hasOutfits && <NewOutfitTile onNew={studio.onNewOutfit} />}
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

      {showsIdeas && studio.onNewOutfit && (
        <OutfitIdeas petName={petName} lookCost={studio.lookCost} onNew={studio.onNewOutfit} />
      )}
      {wardrobe !== undefined && showsRemixNote && studio.onRemix && (
        <RemixNote petName={petName} onRemix={studio.onRemix} />
      )}
    </section>
  );
}
