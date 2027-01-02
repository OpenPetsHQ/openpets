/**
 * The kinds of pets Studio makes, and the clips Motion and Pixel pets are made
 * of: pure types, limits, and boundary parsers. A Classic pet has rows of a
 * spritesheet instead; see `studio-billing-contract.ts`.
 */

export const STUDIO_PET_KINDS = ["classic", "motion", "pixel"] as const;

export type StudioPetKind = (typeof STUDIO_PET_KINDS)[number];

export const STUDIO_CLIP_LIMITS = {
  maxClips: 32,
  maxTakes: 60,
  maxNote: 300,
  maxTricks: 8,
  maxTrickName: 40,
  maxTrickDescription: 300,
} as const;

export type StudioClipStatus = "queued" | "submitted" | "done" | "failed";

/** One version of a clip. Studio keeps every one, and its pictures never change. */
export interface StudioClipTake {
  readonly id: number;
  /** What the user asked to change when it was made. */
  readonly note: string;
  /** The whole clip, playing; null without a signed link. */
  readonly previewUrl: string | null;
  /** One telling still of it. */
  readonly posterUrl: string | null;
}

/** An animation the owner described in their own words. */
export interface StudioClipTrick {
  readonly name: string;
  readonly description: string;
}

/** One animation of a Motion or Pixel pet. */
export interface StudioProjectClip {
  /** What Studio calls it: `clip-walk`, or `clip-trick-…` for the owner's own. */
  readonly id: string;
  readonly label: string;
  readonly trick: StudioClipTrick | null;
  readonly status: StudioClipStatus;
  /** On a clip that has takes, a failed redo: the earlier version was kept. */
  readonly error: string | null;
  /** Studio's own check found something odd in the version made last. */
  readonly isFlagged: boolean;
  /** Oldest first. */
  readonly takes: readonly StudioClipTake[];
  /** The version the pet uses; null while there is none. */
  readonly takeId: number | null;
  /** Added later; what every pet of its kind comes with stays. */
  readonly isRemovable: boolean;
}

/** A ready-made animation the pet does not have yet. */
export interface StudioAddableClip {
  readonly id: string;
  readonly label: string;
}

/** What to add to a pet: a ready-made animation, or one in the owner's words. */
export type StudioNewClip = { readonly clipId: string } | StudioClipTrick;

const clipJobIdPattern = /^clip-[a-z0-9-]{1,58}$/;
const addableClipIdPattern = /^[a-z0-9-]{1,40}$/;
const clipStatuses: ReadonlySet<unknown> = new Set<StudioClipStatus>(["queued", "submitted", "done", "failed"]);
const petKinds: ReadonlySet<unknown> = new Set(STUDIO_PET_KINDS);

export function isStudioPetKind(value: unknown): value is StudioPetKind {
  return petKinds.has(value);
}

export function isStudioClipJobId(value: unknown): value is string {
  return typeof value === "string" && clipJobIdPattern.test(value);
}

export function isStudioAddableClipId(value: unknown): value is string {
  return typeof value === "string" && addableClipIdPattern.test(value);
}

/** Studio from before there were kinds only made Classic pets. */
export function parseStudioPetKind(raw: unknown): StudioPetKind {
  return isStudioPetKind(raw) ? raw : "classic";
}

function records(raw: unknown, maxLength: number): readonly Record<string, unknown>[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, maxLength).filter((item) => item && typeof item === "object" && !Array.isArray(item));
}

function text(raw: unknown, maxLength: number): string {
  return typeof raw === "string" ? raw.trim().slice(0, maxLength) : "";
}

function parseTrick(raw: unknown): StudioClipTrick | null {
  const [trick] = records([raw], 1);
  const name = text(trick?.name, STUDIO_CLIP_LIMITS.maxTrickName);
  return name ? { name, description: text(trick?.description, STUDIO_CLIP_LIMITS.maxTrickDescription) } : null;
}

/** `filesUrl` is where the project's files are served; `assetQuery` signs them and is empty without a signature. */
export function parseStudioClips(raw: unknown, filesUrl: string, assetQuery: string): readonly StudioProjectClip[] {
  return records(raw, STUDIO_CLIP_LIMITS.maxClips).flatMap((item): StudioProjectClip[] => {
    const { id } = item;
    if (!isStudioClipJobId(id)) return [];
    const pictureUrl = (takeId: number, picture: string) => (
      assetQuery ? `${filesUrl}/clips/${id}/${takeId}/${picture}.webp?${assetQuery}` : null
    );
    const takes = records(item.takes, Infinity).slice(-STUDIO_CLIP_LIMITS.maxTakes).flatMap((take): StudioClipTake[] => {
      const takeId = take.id;
      if (typeof takeId !== "number" || !Number.isInteger(takeId) || takeId < 1) return [];
      return [{
        id: takeId,
        note: text(take.note, STUDIO_CLIP_LIMITS.maxNote),
        previewUrl: pictureUrl(takeId, "preview"),
        posterUrl: pictureUrl(takeId, "poster"),
      }];
    });
    return [{
      id,
      label: text(item.label, 80) || id,
      trick: parseTrick(item.trick),
      status: clipStatuses.has(item.status) ? (item.status as StudioClipStatus) : "queued",
      error: text(item.error, 300) || null,
      isFlagged: Array.isArray(item.warnings) && item.warnings.length > 0,
      takes,
      takeId: takes.find((take) => take.id === item.take)?.id ?? null,
      isRemovable: item.removable === true,
    }];
  });
}

export function parseStudioAddableClips(raw: unknown): readonly StudioAddableClip[] {
  return records(raw, STUDIO_CLIP_LIMITS.maxClips).flatMap((item): StudioAddableClip[] => (
    isStudioAddableClipId(item.id) ? [{ id: item.id, label: text(item.label, 80) || item.id }] : []
  ));
}
