import type {
  StudioProjectJobStatus,
  StudioProjectRow,
  StudioProjectSummary,
} from "../../../studio/studio-billing-contract.js";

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
  return project.rows.some((row) => isJobRunning(row.status));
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
  const keepsAtlas =
    previous.atlasUrl !== null
    && previous.atlasVersion === next.atlasVersion
    && isLinkStillGood(previous.atlasUrl, nowMs);
  return {
    ...next,
    atlasUrl: keepsAtlas ? previous.atlasUrl : next.atlasUrl,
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
  readonly flagged: boolean;
  /** Redrawn for free together with another animation, so it offers no redo of its own. */
  readonly follows: string | null;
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
      flagged: status === "done" && group.some((row) => row.flagged),
      follows,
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
