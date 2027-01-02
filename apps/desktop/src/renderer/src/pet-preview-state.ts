import { defaultOutfitId } from "./pets/wardrobe-state.js";

export interface PetSpriteLayout {
  readonly version: 1 | 2;
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly columns: number;
  readonly rows: number;
  readonly neutralPose?: {
    readonly row: number;
    readonly column: number;
  };
}

function isAllowedHttpImageUrl(url: URL, allowDevLoopback: boolean): boolean {
  if (url.username !== "" || url.password !== "") return false;
  if (url.protocol === "https:") return true;
  return (
    allowDevLoopback
    && url.protocol === "http:"
    && (url.hostname === "127.0.0.1" || url.hostname === "localhost")
  );
}

/**
 * Lightweight scheme check for main-validated Studio media URLs.
 * Origin and `/api/` path validation live in the main process.
 */
export function isSafeStudioMediaUrl(value: string | undefined, allowDevLoopback = false): value is string {
  if (!value) return false;
  try {
    return isAllowedHttpImageUrl(new URL(value), allowDevLoopback);
  } catch {
    return false;
  }
}

/**
 * Lightweight scheme check for main-validated pet artwork URLs.
 * Main process protocol handlers and catalog/Studio parsers own path validation.
 */
export function isSafePetImageUrl(value: string | undefined, allowDevLoopback = false): value is string {
  if (!value) return false;
  if (/^data:image\//i.test(value)) return true;
  try {
    const url = new URL(value);
    if (isAllowedHttpImageUrl(url, allowDevLoopback)) return true;
    return url.protocol === "openpets-codex:" || url.protocol === "openpets-installed:";
  } catch {
    return false;
  }
}

/** A pet that is installed again gets a new address, or its old picture would stay on screen. */
export function installedPetSpritesheetUrl(
  pet: { readonly id: string; readonly changedAt?: number },
  outfitId?: string,
): string {
  const outfitPath = outfitId && outfitId !== defaultOutfitId ? `/${encodeURIComponent(outfitId)}` : "";
  const version = pet.changedAt === undefined ? "" : `?changed=${Math.round(pet.changedAt)}`;
  return `openpets-installed://spritesheet/${encodeURIComponent(pet.id)}${outfitPath}${version}`;
}

interface PetArtwork {
  readonly preview?: string;
  readonly previewClip?: string;
  readonly spritesheet?: string;
}

/**
 * The pictures an installed pet's card shows. They come from the pet on disk,
 * so a card is right at once and never changes picture when the online catalog
 * arrives. A broken pet has none; the catalog may still know what it looked like.
 */
export function installedPetArtwork(
  pet: { readonly id: string; readonly changedAt?: number; readonly outfitId?: string; readonly broken?: boolean },
  catalogArtwork: PetArtwork | undefined,
): PetArtwork {
  if (pet.broken) {
    return { preview: catalogArtwork?.preview, spritesheet: catalogArtwork?.spritesheet };
  }
  const wearsDefaultOutfit = (pet.outfitId ?? defaultOutfitId) === defaultOutfitId;
  return {
    spritesheet: installedPetSpritesheetUrl(pet, pet.outfitId),
    // The catalog's clip only shows the default outfit.
    previewClip: wearsDefaultOutfit ? catalogArtwork?.previewClip : undefined,
  };
}

export interface PetSpritePreviewModel {
  readonly atlasColumns: number;
  readonly atlasRows: number;
  readonly row: number;
  readonly frameColumns: readonly number[];
  readonly animated: boolean;
}

export const defaultPetSpriteLayout: PetSpriteLayout = {
  version: 1,
  frameWidth: 192,
  frameHeight: 208,
  columns: 8,
  rows: 9,
};

export const catalogV2SpriteLayout: PetSpriteLayout = {
  version: 2,
  frameWidth: 192,
  frameHeight: 208,
  columns: 8,
  rows: 11,
  neutralPose: { row: 0, column: 6 },
};

export function getCatalogPetSpriteLayout(spriteVersionNumber: 2 | undefined): PetSpriteLayout | undefined {
  return spriteVersionNumber === 2 ? catalogV2SpriteLayout : undefined;
}

export function buildPetSpritePreviewModel(
  layout: PetSpriteLayout | undefined,
  state: { readonly row: number; readonly frames: number },
  useNeutralPose = false,
): PetSpritePreviewModel {
  const resolvedLayout = layout ?? defaultPetSpriteLayout;
  const neutralPose = useNeutralPose && state.row === resolvedLayout.neutralPose?.row
    ? resolvedLayout.neutralPose
    : undefined;
  const frameColumns = neutralPose
    ? [neutralPose.column]
    : Array.from({ length: state.frames }, (_, index) => index);

  return {
    atlasColumns: resolvedLayout.columns,
    atlasRows: resolvedLayout.rows,
    // A picture with a single row holds one animation, whichever that is.
    row: neutralPose?.row ?? (resolvedLayout.rows === 1 ? 0 : state.row),
    frameColumns,
    animated: !neutralPose && frameColumns.length > 1,
  };
}

/** Resolve Settings' configured reaction artwork without substituting generic card states. */
export function buildReactionPreviewModel<State extends string>(
  settings: {
    readonly previewFormat?: "image" | "atlas";
    readonly previewSpriteUrl: string;
    readonly previewWidth?: number;
    readonly previewHeight?: number;
    readonly sprite: PetSpriteLayout & {
      readonly states: Record<State, { readonly row: number; readonly frames: number; readonly durationMs: number }> & {
        readonly idle: { readonly row: number; readonly frames: number; readonly durationMs: number };
      };
    };
  },
  state: State,
) {
  if (settings.previewFormat === "image") {
    return { format: "image" as const, src: settings.previewSpriteUrl, width: settings.previewWidth, height: settings.previewHeight };
  }
  const frame = { width: settings.sprite.frameWidth, height: settings.sprite.frameHeight };
  const sprite = settings.sprite.states[state] ?? settings.sprite.states.idle;
  const preview = buildPetSpritePreviewModel(settings.sprite, sprite, state === "idle");
  return {
    format: "atlas" as const,
    src: settings.previewSpriteUrl,
    frame,
    x: -(preview.frameColumns[0] ?? 0) * frame.width,
    y: -preview.row * frame.height,
    xValues: preview.frameColumns.map((column) => String(-column * frame.width)).join(";"),
    atlasWidth: frame.width * preview.atlasColumns,
    atlasHeight: frame.height * preview.atlasRows,
    animated: preview.animated,
    durationMs: sprite.durationMs,
  };
}
