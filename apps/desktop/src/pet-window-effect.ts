import { randomUUID } from "node:crypto";
import type { BrowserWindow } from "electron";
import type { OpenPetsPetEffect, OpenPetsPetOverlay, OpenPetsPetTransform } from "@open-pets/plugin-sdk";
import type { PresentationOwnerToken } from "./companion-presentation.js";
import { debug, warn } from "./logger.js";

const transforms = new Set(["hop", "squash", "wiggle", "lean", "dim"]);
const overlayKinds = new Set(["treat", "berry", "gift", "water", "crumbs", "hearts", "sleep", "bandana"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUnitCoordinate(value: unknown): value is number {
  return typeof value === "number" && value >= 0 && value <= 1;
}

export function validatePetEffect(value: unknown): OpenPetsPetEffect {
  if (!isRecord(value) || typeof value.durationMs !== "number" || !Number.isInteger(value.durationMs)
    || value.durationMs < 250 || value.durationMs > 1_800_000) {
    throw new TypeError("Pet effect duration must be between 250 ms and 30 minutes.");
  }
  const effect: OpenPetsPetEffect = { durationMs: value.durationMs };
  if (value.transform !== undefined) {
    if (typeof value.transform !== "string" || !transforms.has(value.transform)) {
      throw new TypeError("Unknown pet transform.");
    }
    effect.transform = value.transform as OpenPetsPetTransform;
  }
  if (value.overlays !== undefined) {
    if (!Array.isArray(value.overlays) || value.overlays.length > 3) {
      throw new TypeError("A pet effect can have at most three overlays.");
    }
    effect.overlays = value.overlays.map((overlay: unknown) => {
      if (!isRecord(overlay) || typeof overlay.kind !== "string" || !overlayKinds.has(overlay.kind)) {
        throw new TypeError("Unknown pet overlay.");
      }
      const item: OpenPetsPetOverlay = { kind: overlay.kind as OpenPetsPetOverlay["kind"] };
      if (overlay.anchor !== undefined) {
        if (!isRecord(overlay.anchor) || !isUnitCoordinate(overlay.anchor.x) || !isUnitCoordinate(overlay.anchor.y)) {
          throw new TypeError("Pet overlay anchors must be in the 0–1 range.");
        }
        item.anchor = { x: overlay.anchor.x, y: overlay.anchor.y };
      }
      return item;
    });
  }
  if (!effect.transform && !effect.overlays?.length) throw new TypeError("Pet effect is empty.");
  return effect;
}

interface ActiveEffect {
  readonly token: string;
  readonly owner: PresentationOwnerToken;
  readonly clear: (notifyRenderer?: boolean) => void;
}

const effects = new Map<BrowserWindow, ActiveEffect>();

function sameOwner(a: PresentationOwnerToken, b: PresentationOwnerToken): boolean {
  return a.pluginId === b.pluginId && a.generation === b.generation;
}

function sendEffect(window: BrowserWindow, effect: OpenPetsPetEffect | null): boolean {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return false;
  try {
    window.webContents.send("openpets:pet-effect", effect);
    return true;
  } catch (error) {
    warn("pet.window", "pet effect delivery failed", {
      windowId: window.id,
      operation: effect ? "show" : "clear",
      error: String(error),
    });
    return false;
  }
}

/** One non-interactive visual slot per window. The renderer owns the artwork. */
export function showPetWindowEffect(
  window: BrowserWindow,
  owner: PresentationOwnerToken,
  effect: OpenPetsPetEffect,
): string | null {
  if (window.isDestroyed() || !window.isVisible()) return null;
  const previous = effects.get(window);
  if (previous && !sameOwner(previous.owner, owner)) return null;
  if (!sendEffect(window, effect)) return null;
  previous?.clear(false);

  const token = randomUUID();
  const clear = (notifyRenderer = true) => {
    if (effects.get(window)?.token !== token) return;
    effects.delete(window);
    clearTimeout(timer);
    window.removeListener("closed", onClosed);
    if (notifyRenderer) sendEffect(window, null);
  };
  const onClosed = () => clear(false);
  const timer = setTimeout(clear, effect.durationMs);
  timer.unref();
  effects.set(window, { token, owner, clear });
  window.once("closed", onClosed);
  debug("pet.window", "pet effect started", {
    windowId: window.id,
    pluginId: owner.pluginId,
    transform: effect.transform,
    overlays: effect.overlays?.map(({ kind }) => kind),
  });
  return token;
}

export function clearPetWindowEffect(window: BrowserWindow): void {
  effects.get(window)?.clear();
}

export function releasePetWindowEffect(owner: PresentationOwnerToken, token: unknown): void {
  for (const effect of effects.values()) {
    if (effect.token === token && sameOwner(effect.owner, owner)) effect.clear();
  }
}

export function clearPetWindowEffectsForOwner(owner: PresentationOwnerToken): void {
  for (const effect of effects.values()) {
    if (sameOwner(effect.owner, owner)) effect.clear();
  }
}
