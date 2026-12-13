/** Semantic states have an owned lifetime, independent of available artwork. */
export type CompanionState =
  | "idle"
  | "listening"
  | "processing"
  | "speaking"
  | "resting"
  | "focusing";

/**
 * Shared finite actions any plugin may request. `eat` and `petted` serve care,
 * and `error` expresses a brief setback/failure reaction; a pet that declares
 * them shows its own artwork, otherwise they are unsupported.
 */
export type CompanionCoreActionId = "greet" | "acknowledge" | "celebrate" | "error" | "eat" | "petted";

const coreActionIds: ReadonlySet<string> = new Set<CompanionCoreActionId>(["greet", "acknowledge", "celebrate", "error", "eat", "petted"]);
export type CompanionActionId = CompanionCoreActionId | `pet:${string}:${string}`;

/** Validate a core action or a package-local action identity at an input boundary. */
export function isCompanionActionId(value: unknown): value is CompanionActionId {
  if (typeof value !== "string") return false;
  if (coreActionIds.has(value)) return true;
  return /^pet:[a-z0-9][a-z0-9_-]{0,63}:[a-z0-9][a-z0-9_-]{0,31}$/.test(value);
}

/** Directions in which the current appearance can represent locomotion. */
export interface CompanionMovementCapabilities {
  readonly left: boolean;
  readonly right: boolean;
}

/** A snapshot of the resolved presenter and its committed appearance. */
export type CompanionCapabilities =
  | { readonly available: false }
  | {
    readonly available: true;
    readonly companionId: string;
    readonly appearanceRevision: string;
    readonly states: readonly CompanionState[];
    readonly actions: readonly CompanionActionId[];
    readonly movement: CompanionMovementCapabilities;
  };

export type CompanionActionStatus = "completed" | "cancelled" | "unsupported" | "expired" | "failed";

export interface CompanionActionResult {
  readonly requestId: string;
  readonly companionId: string | null;
  readonly actionId: CompanionActionId;
  readonly status: CompanionActionStatus;
}

export interface CompanionActionOptions {
  /** Absolute Unix epoch milliseconds, covering queueing and execution. */
  readonly expiresAt?: number;
}

/** Pinned to the acquiring companion and operation; invalidated updates reject. */
export interface CompanionStateHandle {
  readonly companionId: string;
  readonly token: string;
  update(state: CompanionState): Promise<void>;
  /** Release is idempotent, including after invalidation. */
  release(): Promise<void>;
}

/** Semantic presentation methods shared by default and explicit companion handles. */
export interface CompanionPresentationApi {
  capabilities(): Promise<CompanionCapabilities>;
  perform(actionId: CompanionActionId, options?: CompanionActionOptions): Promise<CompanionActionResult>;
  holdState(state: CompanionState): Promise<CompanionStateHandle>;
}
