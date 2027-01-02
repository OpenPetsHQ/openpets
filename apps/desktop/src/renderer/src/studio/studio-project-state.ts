import {
  listOutfitVersions,
  type StudioAnimationWarning,
  type StudioProjectJobStatus,
  type StudioProjectRow,
  type StudioProjectSummary,
} from "../../../studio/studio-billing-contract.js";
import type { StudioClipTake, StudioProjectClip } from "../../../studio/studio-clips-contract.js";
import type { ComposerPetOption } from "../feed/composer-pet-option.js";
import { catalogV2SpriteLayout } from "../pet-preview-state.js";
import { findAnimationWarning } from "./animation-versions.js";

/** Reloading a picture this close to its link expiring is better than showing a broken one. */
const imageLinkMarginMs = 30 * 60 * 1000;

export function isJobRunning(status: StudioProjectJobStatus): boolean {
  return status === "queued" || status === "submitted";
}

/**
 * Whether Studio is still drawing something for this pet. The overall status
 * is not enough: a pet stays "awaiting approval" while extra looks are drawn.
 */
export function isStudioProjectWorking(project: StudioProjectSummary): boolean {
  if (project.status === "generating" || project.status === "finishing" || project.status === "creating") {
    return true;
  }
  if (project.approvedCandidate === null) {
    return project.candidates.some((candidate) => isJobRunning(candidate.status));
  }
  return project.rows.some((row) => isJobRunning(row.status)) || project.clips.some((clip) => isJobRunning(clip.status));
}

/** The outfits of a finished pet are drawn too, without the pet itself being worked on. */
export function hasStudioWork(project: StudioProjectSummary): boolean {
  return isStudioProjectWorking(project) || project.outfits.some((outfit) => (
    outfit.status === "creating" || outfit.status === "generating" || outfit.status === "finishing"
  ));
}

function isLinkStillGood(url: string, nowMs: number): boolean {
  const expiresAtSeconds = Number(new URL(url).searchParams.get("exp"));
  return Number.isFinite(expiresAtSeconds) && expiresAtSeconds * 1000 - nowMs > imageLinkMarginMs;
}

/**
 * Studio signs picture links afresh in every answer, so a pet that did not
 * change would still reload all its pictures on every check. Keep the links
 * already on screen until the picture changes or the link is about to expire.
 */
export function keepLoadedPictures(
  previous: StudioProjectSummary | undefined,
  next: StudioProjectSummary,
  nowMs: number = Date.now(),
): StudioProjectSummary {
  if (!previous) {
    return next;
  }
  return {
    ...next,
    atlasUrl: keepLoadedAtlas(previous, next, nowMs),
    outfits: next.outfits.map((outfit) => {
      const before = previous.outfits.find((item) => item.projectId === outfit.projectId);
      return before ? { ...outfit, atlasUrl: keepLoadedAtlas(before, outfit, nowMs) } : outfit;
    }),
    clips: next.clips.map((clip) => keepLoadedTakes(previous.clips.find((item) => item.id === clip.id), clip, nowMs)),
    rows: next.rows.map((row) => keepLoadedStrips(previous.rows.find((item) => item.id === row.id), row, nowMs)),
    candidates: next.candidates.map((candidate) => {
      const before = previous.candidates.find((item) => item.id === candidate.id);
      const keepsPreview =
        before !== undefined
        && before.previewUrl !== null
        && before.version === candidate.version
        && candidate.previewUrl !== null
        && isLinkStillGood(before.previewUrl, nowMs);
      return keepsPreview ? { ...candidate, previewUrl: before.previewUrl } : candidate;
    }),
  };
}

function keepLoadedAtlas(
  previous: Pick<StudioProjectSummary, "atlasUrl" | "atlasVersion">,
  next: Pick<StudioProjectSummary, "atlasUrl" | "atlasVersion">,
  nowMs: number,
): string | null {
  const isLoaded =
    previous.atlasUrl !== null
    && previous.atlasVersion === next.atlasVersion
    && isLinkStillGood(previous.atlasUrl, nowMs);
  return isLoaded ? previous.atlasUrl : next.atlasUrl;
}

/** The picture of a take never changes, only its link does. */
function keepLoadedStrips(
  previous: StudioProjectRow | undefined,
  next: StudioProjectRow,
  nowMs: number,
): StudioProjectRow {
  const loaded = new Map(previous?.takes.map((take) => [take.id, take.stripUrl]));
  return {
    ...next,
    takes: next.takes.map((take) => {
      const before = loaded.get(take.id);
      return before && isLinkStillGood(before, nowMs) ? { ...take, stripUrl: before } : take;
    }),
  };
}

function keepLoadedTakes(
  previous: StudioProjectClip | undefined,
  next: StudioProjectClip,
  nowMs: number,
): StudioProjectClip {
  const loaded = new Map(previous?.takes.map((take) => [take.id, take]));
  return {
    ...next,
    takes: next.takes.map((take) => {
      const before = loaded.get(take.id);
      return before?.previewUrl && isLinkStillGood(before.previewUrl, nowMs) ? before : take;
    }),
  };
}

/** The version of a clip that is in the pet. */
export function clipInUse(clip: StudioProjectClip): StudioClipTake | null {
  return clip.takes.find((take) => take.id === clip.takeId) ?? null;
}

/** A failed redo leaves a clip as it was, so what counts is whether there is something to show. */
export function clipState(clip: StudioProjectClip): "working" | "done" | "failed" {
  if (isJobRunning(clip.status)) return "working";
  return clip.takeId === null ? "failed" : "done";
}

/** The still and the moving picture that stand for a finished pet made of clips. */
export function studioPetClip(project: StudioProjectSummary): StudioClipTake | null {
  const idle = project.clips.find((clip) => clip.id === "clip-idle");
  return idle ? clipInUse(idle) : null;
}

/** How many of a pet's animations are made, whatever its kind. */
export function studioAnimationProgress(project: StudioProjectSummary): {
  readonly done: number;
  readonly failed: number;
  readonly total: number;
} {
  const states = project.kind === "classic"
    ? listStudioAnimations(project.rows).map((animation) => animation.status)
    : project.clips.map(clipState);
  return {
    done: states.filter((state) => state === "done").length,
    failed: states.filter((state) => state === "failed").length,
    total: states.length,
  };
}

/**
 * After a create request got no answer: the pet it made anyway, if it did.
 * Finding it saves the user from paying for the same looks twice.
 */
export function findCreatedProject(
  projects: readonly StudioProjectSummary[],
  knownIds: ReadonlySet<string>,
  name: string,
): StudioProjectSummary | null {
  return projects.find((project) => !knownIds.has(project.id) && project.name === name) ?? null;
}

/** One animation as the user sees it. Both looking directions are one: Studio redraws them together. */
export interface StudioAnimation {
  /** What a redo asks Studio for. */
  readonly jobId: string;
  readonly status: "working" | "done" | "failed";
  /** The last redo failed and the earlier version was kept. */
  readonly keptEarlier: boolean;
  /** What Studio's own check found odd in the frames in use. */
  readonly warning: StudioAnimationWarning | null;
  /** Redrawn for free together with another animation, so it offers no redo of its own. */
  readonly follows: string | null;
  /** The animation this one is a mirror image of; it changes along with that one. */
  readonly mirrorOf: string | null;
  readonly rows: readonly StudioProjectRow[];
}

export const eyesJobId = "eyes";
const eyesRowIds: ReadonlySet<string> = new Set(["look-row-9", "look-row-10"]);
const mirroredRowId = "running-left";
const mirrorSourceRowId = "running-right";

function combinedStatus(rows: readonly StudioProjectRow[]): StudioAnimation["status"] {
  if (rows.some((row) => isJobRunning(row.status))) {
    return "working";
  }
  return rows.some((row) => row.status === "failed") ? "failed" : "done";
}

export function listStudioAnimations(rows: readonly StudioProjectRow[]): readonly StudioAnimation[] {
  const describe = (jobId: string, group: readonly StudioProjectRow[], follows: string | null): StudioAnimation => {
    const status = combinedStatus(group);
    return {
      jobId,
      status,
      keptEarlier: status === "done" && group.some((row) => row.error !== null),
      warning: status === "done" ? findAnimationWarning(group) : null,
      follows,
      mirrorOf: group.some((row) => row.mirrored) ? mirrorSourceRowId : null,
      rows: group,
    };
  };
  const rightRunFailed = rows.some((row) => row.id === mirrorSourceRowId && row.status === "failed");
  const animations = rows
    .filter((row) => !eyesRowIds.has(row.id))
    .map((row) => {
      const waitsForRight = row.id === mirroredRowId && row.status === "failed" && rightRunFailed;
      return describe(row.id, [row], waitsForRight ? mirrorSourceRowId : null);
    });
  const eyes = rows.filter((row) => eyesRowIds.has(row.id));
  return eyes.length > 0 ? [...animations, describe(eyesJobId, eyes, null)] : animations;
}

/**
 * Whether the pet changed in Studio since it was put on the desktop. Without a
 * known version nothing is claimed: such a pet can still be updated by hand.
 */
export function isDesktopPetOutdated(
  project: StudioProjectSummary,
  installed: InstalledStudioVersion | undefined,
): boolean {
  if (project.status !== "ready" || !installed) return false;
  if (project.atlasVersion > installed.atlasVersion) return true;
  const latest = listOutfitVersions(project);
  return latest.length !== installed.outfitVersions.length
    || latest.some((version) => !installed.outfitVersions.includes(version));
}

/** What of a Studio pet is on this computer. */
export interface InstalledStudioVersion {
  readonly atlasVersion: number;
  /** The outfits that came with it, as `listOutfitVersions` names them. */
  readonly outfitVersions: readonly string[];
}

/**
 * Whether this pet is installed. The user's copy of an official pet shares that
 * pet's id, so for a copy only its own project counts.
 */
export function isOnDesktop(project: StudioProjectSummary, installedPetIds: ReadonlySet<string>): boolean {
  return installedPetIds.has(project.galleryPetId === null ? project.petId : project.id);
}

export type StudioPetVisibility = "private" | "public" | "hidden";

/** Studio only publishes Classic pets so far. */
export function canShareStudioPet(project: StudioProjectSummary): boolean {
  return project.kind === "classic";
}

/** Who can see a finished pet; a shared pet can still be hidden by a moderator. */
export function studioPetVisibility(project: StudioProjectSummary): StudioPetVisibility {
  if (!project.sharing.public) return "private";
  return project.sharing.hidden ? "hidden" : "public";
}

/** The user's shared pet with the most hearts, once one has any. */
export function mostLovedStudioPet(projects: readonly StudioProjectSummary[]): StudioProjectSummary | null {
  const loved = projects.filter((project) => studioPetVisibility(project) === "public" && project.sharing.hearts > 0);
  return loved.reduce<StudioProjectSummary | null>(
    (best, project) => (best === null || project.sharing.hearts > best.sharing.hearts ? project : best),
    null,
  );
}

/** The user's own pets a post can show. Others have to be able to see them, but they need not be on this desktop. */
export function sharedStudioPetOptions(projects: readonly StudioProjectSummary[]): ComposerPetOption[] {
  return projects.flatMap((project) => {
    if (!project.atlasUrl || studioPetVisibility(project) !== "public") return [];
    return [{
      id: project.id,
      displayName: project.name,
      source: "community" as const,
      picture: { src: project.atlasUrl, spriteLayout: catalogV2SpriteLayout, previewFormat: "atlas" as const },
    }];
  });
}
