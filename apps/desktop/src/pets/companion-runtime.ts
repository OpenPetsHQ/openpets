import type { CompanionSnapshot } from "../state/companion-state.js";

type RuntimeAdapters = {
  readonly getSnapshot: () => CompanionSnapshot;
  readonly subscribe: (listener: (snapshot: CompanionSnapshot) => void) => () => void;
  readonly sync: (snapshot: CompanionSnapshot, away: boolean) => void;
  readonly dispose: () => void;
  readonly isAway: () => boolean;
};

let activeReconcile: (() => void) | null = null;

/** Reconcile after an IPC mutation as well as through the state subscription. */
export function reconcileCompanionRuntime(): void {
  activeReconcile?.();
}

/** Own the state subscription and lifecycle of identity-keyed companion carriers. */
export function startCompanionRuntime(dependencies: RuntimeAdapters): () => void {
  if (activeReconcile) throw new Error("Companion runtime is already running.");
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
        dependencies.sync(snapshot, dependencies.isAway());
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
    dependencies.dispose();
    throw error;
  }
  return () => {
    if (!running) return;
    running = false;
    if (activeReconcile === reconcile) activeReconcile = null;
    unsubscribe();
    dependencies.dispose();
  };
}
