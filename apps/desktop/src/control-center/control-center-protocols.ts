import { protocol } from "electron";
import { isSafeOutfitId } from "@open-pets/pet-format/wardrobe";

import { builtInPet } from "../pets/built-in-pet.js";
import { readCodexPetSpritesheet } from "../pets/codex-pets.js";
import { customScenesDirectory, readCustomScene } from "../pets/custom-scenes.js";
import { readInstalledMotionClip, readInstalledPetPackage, readInstalledPetPreview } from "../pets/installed-pet-layout.js";
import { readPetActivityPreview } from "../pets/pet-activities.js";
import { describePetAnimations } from "../pets/pet-animation-catalog.js";
import type { PetAnimationCatalog } from "../pets/pet-animation-catalog-types.js";
import { assertSafePetId } from "../pets/pet-paths.js";
import { registerSessionMediaProtocol } from "../pets/session-media-cache.js";
import { registerPluginAssetProtocol } from "../plugins/plugin-asset-protocol.js";
import { getPluginService } from "../plugins/plugin-service.js";
import { debug } from "../shared/logger.js";
import { getAppStateSnapshot, getV5DomainRootPath } from "../state/state-store.js";

function installedPetSource(petId: string): "personal" | "team" {
  assertSafePetId(petId);
  const pet = getAppStateSnapshot().pets.installed.find((candidate) => candidate.id === petId && !candidate.broken);
  // The built-in pet keeps its files when removed, so Get pets can still show it.
  if (!pet && petId !== builtInPet.id) throw new Error("This pet is unavailable.");
  return pet?.source?.kind === "team" ? "team" : "personal";
}

export async function getPetAnimations(petId: string, outfitId: string): Promise<PetAnimationCatalog> {
  if (!isSafeOutfitId(outfitId)) throw new Error("Invalid outfit id.");
  const petPackage = await readInstalledPetPackage(petId, installedPetSource(petId));
  const catalog = describePetAnimations(petPackage, outfitId);
  const shown = catalog.entries.filter((entry) => entry.preview).length;
  debug("ui", "pet animations described", { petId, outfitId, format: catalog.format, entries: catalog.entries.length, shown });
  return catalog;
}

export function getPetAnimationClip(petId: string, clipId: string): Promise<Uint8Array> {
  return readInstalledMotionClip(petId, installedPetSource(petId), clipId, false).then((clip) => {
    debug("ui", "pet animation clip read", { petId, clipId, bytes: clip.bytes.byteLength });
    return clip.bytes;
  });
}

export function installInternalUiProtocol(): void {
  registerPluginAssetProtocol(protocol, getPluginService);
  registerSessionMediaProtocol(protocol);
  protocol.handle("openpets-codex", async (request) => {
    try {
      if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
      const url = new URL(request.url);
      if (url.hostname !== "spritesheet" || url.search || url.hash) return new Response(null, { status: 404 });
      const petId = decodeURIComponent(url.pathname.replace(/^\//, ""));
      const spritesheet = await readCodexPetSpritesheet(petId);
      return new Response(spritesheet.bytes, {
        headers: {
          "Content-Type": spritesheet.mimeType,
          "Cache-Control": "private, max-age=60",
        },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  });

  protocol.handle("openpets-installed", async (request) => {
    try {
      if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
      const url = new URL(request.url);
      if (url.hash) return new Response(null, { status: 404 });
      if (url.hostname === "activity") {
        const parts = url.pathname.replace(/^\//, "").split("/").map(decodeURIComponent);
        if (parts.length !== 3) return new Response(null, { status: 404 });
        const [petId = "", activityId = "", outfitId = ""] = parts;
        if (!isSafeOutfitId(outfitId)) return new Response(null, { status: 404 });
        const keys = [...url.searchParams.keys()];
        const allowed = ["windowId", "snapshotId", "presentationId"];
        if (keys.some((key) => !allowed.includes(key)) || new Set(keys).size !== keys.length || (keys.length !== 0 && keys.length !== allowed.length)) return new Response(null, { status: 404 });
        let target: { windowId: number; snapshotId: string; presentationId: string } | undefined;
        if (keys.length) {
          const windowId = Number(url.searchParams.get("windowId"));
          const snapshotId = url.searchParams.get("snapshotId");
          const presentationId = url.searchParams.get("presentationId");
          if (!Number.isSafeInteger(windowId) || windowId <= 0 || !snapshotId || !presentationId) return new Response(null, { status: 404 });
          target = { windowId, snapshotId, presentationId };
        }
        const preview = await readPetActivityPreview(petId, activityId, outfitId, target);
        return new Response(preview.bytes, {
          headers: { "Content-Type": preview.mimeType, "Cache-Control": "no-store" },
        });
      }
      if (url.hostname === "clip") {
        const parts = url.pathname.replace(/^\//, "").split("/").map(decodeURIComponent);
        const keys = [...url.searchParams.keys()];
        // Only first-frame posters are served here; animated previews read bytes over IPC.
        const poster = url.searchParams.get("poster") === "1";
        if (parts.length !== 2 || keys.length !== 1 || !poster) return new Response(null, { status: 404 });
        const [petId = "", clipId = ""] = parts;
        const clip = await readInstalledMotionClip(petId, installedPetSource(petId), clipId, true);
        return new Response(clip.bytes, {
          headers: { "Content-Type": clip.mimeType, "Cache-Control": "private, max-age=60" },
        });
      }
      if (url.hostname === "scene" && !url.search) {
        const scene = await readCustomScene(customScenesDirectory(getV5DomainRootPath()), url.pathname.slice(1));
        return new Response(scene, {
          headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=3600" },
        });
      }
      // `changed` only makes the address new after the pet was installed again.
      if (url.hostname !== "spritesheet" || (url.search && !/^\?changed=\d+$/.test(url.search))) return new Response(null, { status: 404 });
      // `/{petId}` serves the base atlas; `/{petId}/{outfitId}` one wardrobe outfit.
      const [petId = "", outfitId, ...rest] = url.pathname.replace(/^\//, "").split("/").map((part) => decodeURIComponent(part));
      if (rest.length > 0 || (outfitId !== undefined && !isSafeOutfitId(outfitId))) return new Response(null, { status: 404 });
      const spritesheet = await readInstalledPetPreview(petId, installedPetSource(petId), outfitId);
      return new Response(spritesheet.bytes, {
        headers: {
          "Content-Type": spritesheet.mimeType,
          "Cache-Control": "private, max-age=60",
        },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}
