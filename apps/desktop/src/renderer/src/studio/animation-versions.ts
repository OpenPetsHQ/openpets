import type {
  StudioAnimationTake,
  StudioAnimationWarning,
  StudioFramePicks,
  StudioProjectRow,
} from "../../../studio/studio-billing-contract.js";

/**
 * One version of an animation: a take of its row, or of both rows for looking
 * around, whose directions are drawn together and only fit each other.
 */
export interface AnimationVersion {
  readonly key: string;
  readonly kind: "original" | "redrawn" | "edited";
  readonly note: string;
  readonly strips: readonly VersionStrip[];
}

export interface VersionStrip {
  readonly rowId: string;
  readonly takeId: number;
  readonly frames: number;
  readonly url: string | null;
}

function isSameDrawing(first: StudioAnimationTake, second: StudioAnimationTake): boolean {
  return first.source === second.source && first.note === second.note;
}

/** Newest first. Empty when the rows of one animation have different histories, so no pair is certain. */
export function listAnimationVersions(rows: readonly StudioProjectRow[]): readonly AnimationVersion[] {
  const [lead, ...others] = rows;
  if (!lead) return [];
  const isPaired = others.every((row) => (
    row.takes.length === lead.takes.length
    && row.takes.every((take, index) => isSameDrawing(take, lead.takes[index]!))
  ));
  if (!isPaired) return [];

  const versions = lead.takes.map((take, index): AnimationVersion => {
    const redrawnOrOriginal = index === 0 ? "original" : "redrawn";
    return {
      key: String(take.id),
      kind: take.source === "edited" ? "edited" : redrawnOrOriginal,
      note: take.note,
      strips: rows.map((row) => {
        const rowTake = row.takes[index]!;
        return { rowId: row.id, takeId: rowTake.id, frames: row.frames, url: rowTake.stripUrl };
      }),
    };
  });
  return versions.reverse();
}

/** Whether every frame of the animation comes from this version. */
export function isVersionInUse(version: AnimationVersion, rows: readonly StudioProjectRow[]): boolean {
  return hasPicks(rows, picksForVersion(version));
}

export function picksForVersion(version: AnimationVersion): readonly StudioFramePicks[] {
  return version.strips.map((strip) => ({
    rowId: strip.rowId,
    picks: Array.from({ length: strip.frames }, () => strip.takeId),
  }));
}

export function hasPicks(rows: readonly StudioProjectRow[], wanted: readonly StudioFramePicks[]): boolean {
  return wanted.every(({ rowId, picks }) => {
    const current = rows.find((row) => row.id === rowId)?.picks ?? [];
    return current.length === picks.length && current.every((pick, index) => pick === picks[index]);
  });
}

/** A frame of a row, numbered through the whole animation from 0. */
export interface AnimationFrameRef {
  readonly rowId: string;
  readonly takeId: number;
  /** Its place in the row's strip. */
  readonly column: number;
}

/** The frames an animation shows now, in order. */
export function listFramesInUse(rows: readonly StudioProjectRow[]): readonly AnimationFrameRef[] {
  return rows.flatMap((row) => row.picks.map((takeId, column) => ({ rowId: row.id, takeId, column })));
}

/**
 * What Studio's check found in the frames that are in use. A warning is about
 * the newest drawing, so it no longer counts once its frames were replaced.
 */
export function findAnimationWarning(rows: readonly StudioProjectRow[]): StudioAnimationWarning | null {
  let framesBefore = 0;
  for (const row of rows) {
    const newestDrawing = row.takes.filter((take) => take.source === "drawn").at(-1)?.id;
    // After a failed redo the warnings are about the drawing that was thrown away.
    const warnings = row.error === null ? row.warnings : [];
    const current = warnings.find((warning) => (
      warning.frame === null
        ? row.picks.some((pick) => pick === newestDrawing)
        : row.picks[warning.frame] === newestDrawing
    ));
    if (current) {
      return { ...current, frame: current.frame === null ? null : framesBefore + current.frame };
    }
    framesBefore += row.frames;
  }
  return null;
}
