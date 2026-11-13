import { getCompanionSnapshot } from "./app-state.js";
import {
  disposeCompanionCarriers,
  getPrimaryCompanionCarrier,
  reconcileCompanionCarriers,
} from "./companion-carriers.js";
import type { DisplayChangeReason } from "./pet-display-coordinator.js";
import type { Display } from "electron";
import type { OpenPetsReaction } from "./local-ipc-protocol.js";
import type { ManagerCheckInOffer } from "./manager-check-in-service.js";
import type { PetShowMediaOptions } from "./pet-window.js";
import type { PetMoveOptions, PetReactionOptions, PetWanderOptions } from "./companion-carrier.js";

export type { PetMoveOptions, PetWanderOptions, PetReactionOptions } from "./companion-carrier.js";

function requireCarrier() {
  let carrier = getPrimaryCompanionCarrier();
  if (!carrier) {
    reconcileCompanionCarriers(getCompanionSnapshot(), false);
    carrier = getPrimaryCompanionCarrier();
  }
  if (!carrier) throw new Error("Primary companion carrier is unavailable.");
  return carrier;
}

export function getDefaultPetBubbleArbiter() {
  const carrier = getPrimaryCompanionCarrier();
  if (!carrier) throw new Error("Primary companion carrier is unavailable.");
  return carrier.defaultPetBubbleArbiter;
}

export const getDefaultPetPluginBubbles = () => getPrimaryCompanionCarrier()?.getDefaultPetPluginBubbles() ?? null;
export const getDefaultPetLanPosition = () => getPrimaryCompanionCarrier()?.getDefaultPetLanPosition() ?? null;
export const isDefaultPetVisible = () => getPrimaryCompanionCarrier()?.isDefaultPetVisible() ?? false;
export const getDefaultPetPaused = () => getPrimaryCompanionCarrier()?.getDefaultPetPaused() ?? false;
export const getDefaultPetWindowForPlugins = () => getPrimaryCompanionCarrier()?.getDefaultPetWindowForPlugins() ?? null;
export const shouldOpenDefaultPetOnLaunch = () => getPrimaryCompanionCarrier()?.shouldOpenDefaultPetOnLaunch() ?? false;

export const showDefaultPet = () => requireCarrier().showDefaultPet();
export const showDefaultPetForLan = () => requireCarrier().showDefaultPetForLan();
export const hideDefaultPet = () => requireCarrier().hideDefaultPet();
export const hideDefaultPetTemporarily = () => requireCarrier().hideDefaultPetTemporarily();
export const hideDefaultPetForLan = () => requireCarrier().hideDefaultPetForLan();
export const setDefaultPetPaused = (paused: boolean) => requireCarrier().setDefaultPetPaused(paused);
export const refreshDefaultPetContent = () => getPrimaryCompanionCarrier()?.refreshDefaultPetContent();
export const recoverDefaultPetMouseInterop = (reason: string) => getPrimaryCompanionCarrier()?.recoverDefaultPetMouseInterop(reason);
export const applyExternalPetReaction = (reaction: OpenPetsReaction, options?: PetReactionOptions) =>
  requireCarrier().applyExternalPetReaction(reaction, options);
export const applyExternalPetSay = (message: string, reaction?: OpenPetsReaction) =>
  requireCarrier().applyExternalPetSay(message, reaction);
export const presentManagerCheckInOffer = (
  offer: ManagerCheckInOffer,
  onOpenCheckIn: () => void,
  onPresented: () => void,
) =>
  requireCarrier().presentManagerCheckInOffer(offer, onOpenCheckIn, onPresented);
export const openDefaultPetManagerCheckIn = () => requireCarrier().openDefaultPetManagerCheckIn();
export const applyExternalPetShowMedia = (options: PetShowMediaOptions) =>
  requireCarrier().applyExternalPetShowMedia(options);
export const applyExternalPetStatusReaction = (reaction: OpenPetsReaction | null) =>
  requireCarrier().applyExternalPetStatusReaction(reaction);
export const applyExternalPetMoveBy = (options: PetMoveOptions) => requireCarrier().applyExternalPetMoveBy(options);
export const applyExternalPetWander = (options: PetWanderOptions) => requireCarrier().applyExternalPetWander(options);
export const applyExternalPetMoveToHome = () => requireCarrier().applyExternalPetMoveToHome();
export const cancelExternalPetMove = () => getPrimaryCompanionCarrier()?.cancelExternalPetMove();
export const destroyDefaultPet = () => disposeCompanionCarriers();
export const reclampDefaultPetWindow = (reason: DisplayChangeReason, changedDisplay?: Display) =>
  getPrimaryCompanionCarrier()?.reclampDefaultPetWindow(reason, changedDisplay);
export const resetDefaultPetToInitialPosition = () => requireCarrier().resetDefaultPetToInitialPosition();
