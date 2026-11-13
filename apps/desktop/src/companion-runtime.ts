import type { CompanionRecord, CompanionSnapshot } from "./companion-state.js";

type RuntimeAdapters = {
  readonly getSnapshot: () => CompanionSnapshot;
  readonly subscribe: (listener: (snapshot: CompanionSnapshot) => void) => () => void;
  readonly syncPrimary: (primary: CompanionRecord, previous: CompanionRecord | null, away: boolean) => void;
  readonly syncSecondary: (phase: "close" | "spawn") => void;
  readonly isAway: () => boolean;
};

let activeReconcile: (() => void) | null = null;

/** A late native-window replacement must not revive a closed or superseded carrier. */
export function adoptCompanionReplacement<T>(
  expected: T | null,
  current: T | undefined,
  replacement: T,
  adopt: (window: T) => void,
  discard: (window: T) => void,
): void {
  if (expected === null || expected !== current) {
    discard(replacement);
    return;
  }
  adopt(replacement);
}

/** Reconcile after an IPC mutation as well as through the state subscription. */
export function reconcileCompanionRuntime(): void {
  activeReconcile?.();
}

/** Own the state subscription and reconcile the existing default and pinned carriers. */
export function startCompanionRuntime(dependencies: RuntimeAdapters): () => void {
  if (activeReconcile) throw new Error("Companion runtime is already running.");
  let previous: CompanionRecord | null = null;
  let running = true;
  let reconciling = false;
  let pending = false;

  const reconcile = (): void => {
    if (!running) return;
    if (reconciling) {
      pending = true;
      return;
    }
    reconciling = true;
    try {
      do {
        pending = false;
        const snapshot = dependencies.getSnapshot();
        const primary = snapshot.companions.find((item) => item.id === snapshot.primaryCompanionId);
        if (!primary) throw new Error("Primary companion is missing.");
        // Close the promoted secondary before assigning its identity to the default carrier.
        dependencies.syncSecondary("close");
        if (pending) continue;
        dependencies.syncPrimary(primary, previous, dependencies.isAway());
        if (pending) continue;
        dependencies.syncSecondary("spawn");
        previous = primary;
      } while (pending && running);
    } finally {
      reconciling = false;
    }
  };

  activeReconcile = reconcile;
  const unsubscribe = dependencies.subscribe(reconcile);
  try {
    reconcile();
  } catch (error) {
    running = false;
    activeReconcile = null;
    unsubscribe();
    throw error;
  }
  return () => {
    if (!running) return;
    running = false;
    if (activeReconcile === reconcile) activeReconcile = null;
    unsubscribe();
  };
}
