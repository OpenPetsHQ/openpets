import type { BrowserWindow } from "electron";
import type { OpenPetsPetAccessory } from "@open-pets/plugin-sdk";
import type { PresentationOwnerToken } from "./companion-presentation.js";
import { warn } from "./logger.js";

type Accessory = { value: OpenPetsPetAccessory; owner: PresentationOwnerToken };
const accessories = new Map<string, Accessory>();
const windows = new Map<string, BrowserWindow>();

function deliver(companionId: string): void {
  const window = windows.get(companionId);
  if (!window || window.isDestroyed() || window.webContents.isDestroyed()) return;
  try {
    window.webContents.send("openpets:pet-accessory", accessories.get(companionId)?.value ?? null);
  } catch (error) {
    warn("pet.window", "accessory delivery failed", { companionId, windowId: window.id, reason: String(error) });
  }
}

/** Bind the identity to its current carrier, including native window replacement and reload. */
export function bindPetWindowAccessory(companionId: string, window: BrowserWindow): void {
  if (windows.get(companionId) === window) return;
  windows.set(companionId, window);
  const contents = window.webContents;
  const deliverIfCurrent = () => {
    if (windows.get(companionId) === window) deliver(companionId);
  };
  contents.on("did-finish-load", deliverIfCurrent);
  window.once("closed", () => {
    contents.removeListener("did-finish-load", deliverIfCurrent);
    if (windows.get(companionId) === window) windows.delete(companionId);
  });
  if (accessories.has(companionId)) deliverIfCurrent();
}

function sameOwner(left: PresentationOwnerToken, right: PresentationOwnerToken): boolean {
  return left.pluginId === right.pluginId && left.generation === right.generation;
}

/** The setting is transient and owned by the active plugin generation. */
export function setCompanionAccessory(companionId: string, owner: PresentationOwnerToken, value: OpenPetsPetAccessory | null): boolean {
  const current = accessories.get(companionId);
  if (current && !sameOwner(current.owner, owner)) return false;
  if (value === null) {
    if (!current) return true;
    accessories.delete(companionId);
  } else {
    if (current?.value === value) return true;
    accessories.set(companionId, { value, owner });
  }
  deliver(companionId);
  return true;
}

export function clearCompanionAccessoriesForOwner(owner: PresentationOwnerToken): void {
  for (const [companionId, accessory] of accessories) {
    if (sameOwner(accessory.owner, owner)) setCompanionAccessory(companionId, owner, null);
  }
}

/** Removed identities no longer own presentation slots. The plugin keeps its saved progress. */
export function forgetCompanionAccessory(companionId: string): void {
  if (accessories.delete(companionId)) deliver(companionId);
}
