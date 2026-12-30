import type { BrowserWindow } from "electron";
import { getMotionOutfitBindings } from "@open-pets/pet-format/motion";

import { debug } from "../shared/logger.js";
import { isPetFlippedHorizontally } from "../state/preferences-state.js";
import { getAppStateSnapshot } from "../state/state-store.js";
import type { PetStroll, PetStrollRequest } from "./pet-motion-engine.js";
import { planPetWalk, readPetWalkTiming, type PetWalkPlan } from "./pet-walk.js";
import { getPetFetchBody } from "./pet-window-body-bridge.js";
import { getPetWindowRecord } from "./pet-window-registry.js";

/** Starts the walking animation of a stroll and says when the window may glide along with it. */
export function beginPetStroll(window: BrowserWindow, request: PetStrollRequest): PetStroll {
  const walk = planStroll(window, request);
  const publisher = getPetWindowRecord(window)?.motionPublisher;
  publisher?.beginStroll(request.direction, walk?.passes);
  debug("pet.window", "stroll started", { windowId: window.id, ...request, ...walk });
  return {
    delayMs: walk?.delayMs ?? 0,
    moveMs: walk?.moveMs ?? request.wantedMs,
    end: () => publisher?.endStroll(),
  };
}

/** Classic pets have no turning artwork to wait for, so they get no plan. */
function planStroll(window: BrowserWindow, request: PetStrollRequest): PetWalkPlan | null {
  const appearance = getPetFetchBody(window);
  if (!appearance) return null;
  const { metadata } = appearance.assets;
  const { movement } = getMotionOutfitBindings(metadata, appearance.outfitId);
  const walksLeft = (request.direction === "left") !== isPetFlippedHorizontally(metadata.id);
  const animationId = walksLeft ? movement.left : movement.right;
  const { motionPlaybackSpeed } = getAppStateSnapshot().preferences;
  return planPetWalk(request.wantedMs, readPetWalkTiming(appearance, animationId, motionPlaybackSpeed));
}
