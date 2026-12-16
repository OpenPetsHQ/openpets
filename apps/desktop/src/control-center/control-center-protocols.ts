import { stat } from "node:fs/promises";
import { join } from "node:path";

import { protocol } from "electron";
import { readBoundedRegularFile } from "@open-pets/pet-format/node/files";
import { getCodexPetSpriteLayout, type CodexPetSpriteLayout } from "@open-pets/pet-format/sprite-layout";
import { defaultOutfitId, isSafeOutfitId } from "@open-pets/pet-format/wardrobe";
import { petSpritesheetMimeType, validateSvgSpritesheet } from "install-pet/spritesheet";

import { builtInPet } from "../pets/built-in-pet.js";
import { readCodexPetSpritesheet } from "../pets/codex-pets.js";
import { readInstalledMotionClip, readInstalledPetPackage, readInstalledPetPreview } from "../pets/installed-pet-layout.js";
import { readPetActivityPreview } from "../pets/pet-activities.js";
import { describePetAnimations } from "../pets/pet-animation-catalog.js";
import type { PetAnimationCatalog } from "../pets/pet-animation-catalog-types.js";
import { assertSafePetId, getPetDir } from "../pets/pet-paths.js";
import { getPetWardrobeSnapshot } from "../pets/pet-wardrobe.js";
import { getRenderedOutfits } from "../pets/pet-wardrobe-render-state.js";
import { registerSessionMediaProtocol } from "../pets/session-media-cache.js";
import { registerPluginAssetProtocol } from "../plugins/plugin-asset-protocol.js";
import { getPluginService } from "../plugins/plugin-service.js";
import { debug, warn } from "../shared/logger.js";
import { getAppStateSnapshot } from "../state/state-store.js";

type PetPreviewInfo =
  | { readonly previewFormat: "atlas"; readonly path: string; readonly spriteLayout: CodexPetSpriteLayout; readonly version: string }
  | { readonly previewFormat: "image"; readonly petId: string; readonly source: "personal" | "team"; readonly outfitId: string; readonly outfitSource: "committed" | "requested"; readonly previewWidth: number; readonly previewHeight: number; readonly version: string };

function installedPetSource(petId: string): "personal" | "team" {
  assertSafePetId(petId);
  const pet = getAppStateSnapshot().pets.installed.find((candidate) => candidate.id === petId && !candidate.broken);
  if (!pet) throw new Error("This pet is unavailable.");
  return pet.source?.kind === "team" ? "team" : "personal";
}

export async function getPetAnimations(petId: string, outfitId: string): Promise<PetAnimationCatalog> {
  if (!isSafeOutfitId(outfitId)) throw new Error("Invalid outfit id.");
  const petPackage = await readInstalledPetPackage(petId, installedPetSource(petId));
  const catalog = describePetAnimations(petPackage, outfitId);
  const shown = catalog.entries.filter((entry) => entry.preview).length;
  debug("ui", "pet animations described", { petId, outfitId, format: catalog.format, entries: catalog.entries.length, shown });
  return catalog;
}

export async function getPetAnimationClip(petId: string, clipId: string): Promise<Uint8Array> {
  const clip = await readInstalledMotionClip(petId, installedPetSource(petId), clipId, false);
  debug("ui", "pet animation clip read", { petId, clipId, bytes: clip.bytes.byteLength });
  return clip.bytes;
}

async function getInstalledPetPreviewInfo(petId: string): Promise<PetPreviewInfo> {
  const pet = getAppStateSnapshot().pets.installed.find((candidate) => candidate.id === petId);
  if (!pet) throw new Error(`Pet is not installed: ${petId}`);
  const source = pet.source?.kind === "team" ? "team" : "personal";
  const petPackage = await readInstalledPetPackage(pet.id, source);
  if (petPackage.format === "motion") {
    const manifest = await stat(join(getPetDir(pet.id, source), "pet.json"));
    const rendered = getRenderedOutfits(pet.id).find((entry) => entry.isCompanion);
    const outfitId = rendered?.outfitId ?? (await getPetWardrobeSnapshot(pet.id))?.requested ?? defaultOutfitId;
    return {
      previewFormat: "image",
      petId: pet.id,
      source,
      outfitId,
      outfitSource: rendered?.outfitId ? "committed" : "requested",
      previewWidth: petPackage.metadata.geometry.width,
      previewHeight: petPackage.metadata.geometry.height,
      version: `${pet.id}-${outfitId}-${Math.round(manifest.mtimeMs)}-${manifest.size}`,
    };
  }
  const path = join(getPetDir(pet.id, source), petPackage.metadata.spritesheetPath);
  const spritesheet = await stat(path);
  if (!spritesheet.isFile() || spritesheet.size <= 0 || spritesheet.size > 100 * 1024 * 1024) {
    throw new Error(`Pet spritesheet is unavailable: ${pet.id}`);
  }
  return {
    previewFormat: "atlas",
    path,
    version: `${pet.id}-${Math.round(spritesheet.mtimeMs)}-${spritesheet.size}`,
    spriteLayout: getCodexPetSpriteLayout(petPackage.metadata),
  };
}

/** Preview the primary pet, falling back to the built-in while an installed pet is unavailable. */
async function getDefaultPetPreviewSpriteInfo(): Promise<PetPreviewInfo> {
  const state = getAppStateSnapshot();
  const selected = state.pets.installed.find((pet) => pet.id === state.preferences.defaultPetId && !pet.broken);
  if (!selected || selected.id === builtInPet.id) return getInstalledPetPreviewInfo(builtInPet.id);
  try {
    return await getInstalledPetPreviewInfo(selected.id);
  } catch (error) {
    warn("pet.window", "primary pet preview unavailable, showing the built-in pet", { petId: selected.id, error: error instanceof Error ? error.message : String(error) });
    return getInstalledPetPreviewInfo(builtInPet.id);
  }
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
      if (url.search) return new Response(null, { status: 404 });
      if (url.hostname !== "spritesheet") return new Response(null, { status: 404 });
      // `/{petId}` serves the base atlas; `/{petId}/{outfitId}` one wardrobe outfit.
      const [petId = "", outfitId, ...rest] = url.pathname.replace(/^\//, "").split("/").map((part) => decodeURIComponent(part));
      if (rest.length > 0 || (outfitId !== undefined && !isSafeOutfitId(outfitId))) return new Response(null, { status: 404 });
      assertSafePetId(petId);
      const pet = getAppStateSnapshot().pets.installed.find((candidate) => candidate.id === petId && !candidate.broken);
      if (!pet) return new Response(null, { status: 404 });
      const spritesheet = await readInstalledPetPreview(petId, pet.source?.kind === "team" ? "team" : "personal", outfitId);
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

  protocol.handle("openpets-pet-preview", async (request) => {
    try {
      if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
      const url = new URL(request.url);
      // `/default` follows the user's primary pet.
      if (url.hostname !== "spritesheet" || url.pathname !== "/default" || url.hash) return new Response(null, { status: 404 });
      const version = url.searchParams.get("v");
      if ([...url.searchParams.keys()].some((key) => key !== "v") || (version !== null && !/^[a-z0-9_-]+-\d+-\d+$/.test(version))) return new Response(null, { status: 404 });
      const preview = await getDefaultPetPreviewSpriteInfo();
      let bytes: Buffer;
      let mimeType: string;
      if (preview.previewFormat === "image") {
        ({ bytes, mimeType } = await readInstalledPetPreview(preview.petId, preview.source, preview.outfitId));
      } else {
        bytes = await readBoundedRegularFile(preview.path, 100 * 1024 * 1024, "Pet preview spritesheet");
        mimeType = petSpritesheetMimeType(preview.path);
        if (mimeType === "image/svg+xml") {
          validateSvgSpritesheet(bytes, preview.spriteLayout.frameWidth * preview.spriteLayout.columns, preview.spriteLayout.frameHeight * preview.spriteLayout.rows);
        }
      }
      return new Response(bytes, {
        headers: {
          "Content-Type": mimeType,
          "Cache-Control": "no-store",
        },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}
