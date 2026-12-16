import { randomUUID } from "node:crypto";
import {
  isCompanionActionId,
  type CompanionActionId,
  type CompanionActionOptions,
  type CompanionActionResult,
  type CompanionActionStatus,
  type CompanionCapabilities,
  type CompanionState,
  type CompanionStateHandle,
} from "@open-pets/plugin-sdk/companion";

export interface PresentationOwnerToken {
  readonly pluginId: string;
  readonly generation: number;
}

export interface PresentationClock {
  now(): number;
  setTimeout(callback: () => void, delay: number): unknown;
  clearTimeout(timer: unknown): void;
}

/** The adapter owns body arbitration and must cancel by request id, including late starts. */
export interface CompanionRenderPort {
  capabilities(): CompanionCapabilities;
  /** Adapter must catch/log delivery errors and invalidate a lost carrier. */
  applyWinningState(state: CompanionState | null): void;
  startFiniteAction(
    requestId: string,
    actionId: CompanionActionId,
    revision: string,
    onTerminal: (status: Extract<CompanionActionStatus, "completed" | "cancelled" | "failed" | "unsupported">) => void,
  ): void | Promise<void>;
  cancelFiniteAction(requestId: string): void;
}

const DEFAULT_LIFETIME = 30_000;
const MAX_LIFETIME = 120_000;
const EXECUTION_WATCHDOG = 20_000;
const MAX_ACTIONS = 64;
const MAX_OWNER_ACTIONS = 8;
const STATES: readonly CompanionState[] = ["idle", "listening", "processing", "speaking", "resting", "focusing"];

interface StateClaim {
  owner: PresentationOwnerToken;
  token: string;
  state: CompanionState;
  host: boolean;
}

export interface HostCompanionActionOptions extends CompanionActionOptions {
  /** Low-priority default response (e.g. click greeting) that yields when a higher-intent action arrives. */
  readonly preemptible?: boolean;
}

interface Action {
  owner: PresentationOwnerToken;
  requestId: string;
  actionId: CompanionActionId;
  revision: string;
  deadline: number;
  preemptible: boolean;
  resolve: (result: CompanionActionResult) => void;
  deadlineTimer: unknown;
  watchdogTimer?: unknown;
  settled: boolean;
  cancelAfterAck?: boolean;
}

function sameOwner(a: PresentationOwnerToken, b: PresentationOwnerToken): boolean {
  return a.pluginId === b.pluginId && a.generation === b.generation;
}

function validState(state: unknown): state is CompanionState {
  return typeof state === "string" && STATES.includes(state as CompanionState);
}

export function createCompanionPresentation(
  companionId: string,
  port: CompanionRenderPort,
  clock: PresentationClock,
) {
  const claims: StateClaim[] = [];
  const queue: Action[] = [];
  // Runtime generations increase monotonically per plugin; retain only its highest stopped generation.
  const invalidatedGenerations = new Map<string, number>();
  let active: Action | null = null;
  let blocked = false;
  let disposed = false;
  let batching = false;

  function ownerInvalidated(owner: PresentationOwnerToken): boolean {
    return owner.generation <= (invalidatedGenerations.get(owner.pluginId) ?? -Infinity);
  }

  function capabilities(): CompanionCapabilities {
    if (disposed) return { available: false };
    const snapshot = port.capabilities();
    if (!snapshot.available || snapshot.companionId !== companionId) return { available: false };
    return snapshot;
  }

  function applyState(): void {
    if (!disposed && !blocked && !active && capabilities().available) {
      const host = [...claims].reverse().find((claim) => claim.host);
      port.applyWinningState((host ?? claims.at(-1))?.state ?? null);
    }
  }

  function cancelRender(action: Action): void {
    try {
      port.cancelFiniteAction(action.requestId);
    } catch {
      // Settlement must not depend on a renderer that may already be gone.
      return;
    }
  }

  function finish(action: Action, status: CompanionActionStatus): void {
    if (action.settled) return;
    action.settled = true;
    clock.clearTimeout(action.deadlineTimer);
    if (action.watchdogTimer !== undefined) clock.clearTimeout(action.watchdogTimer);
    const wasActive = active === action;
    if (wasActive) active = null;
    const index = queue.indexOf(action);
    if (index !== -1) queue.splice(index, 1);
    if (wasActive && status !== "completed") {
      action.cancelAfterAck = true;
      cancelRender(action);
    }
    action.resolve({ requestId: action.requestId, companionId, actionId: action.actionId, status });
    if (!batching) {
      pump();
      if (!active) applyState();
    }
  }

  function pump(): void {
    if (batching || disposed || blocked || active || claims.some((claim) => claim.host)) return;
    while (queue.length > 0 && !active) {
      const action = queue.shift()!;
      if (clock.now() >= action.deadline) {
        finish(action, "expired");
        continue;
      }
      const snapshot = capabilities();
      if (!snapshot.available || snapshot.appearanceRevision !== action.revision) {
        finish(action, "cancelled");
        continue;
      }
      active = action;
      action.watchdogTimer = clock.setTimeout(() => {
        finish(action, clock.now() >= action.deadline ? "expired" : "failed");
      }, EXECUTION_WATCHDOG);
      try {
        const started = port.startFiniteAction(action.requestId, action.actionId, action.revision, (status) => {
          if (clock.now() >= action.deadline) finish(action, "expired");
          else finish(action, status);
        });
        if (started) {
          void started.then(
            () => {
              if (action.cancelAfterAck) cancelRender(action);
            },
            () => finish(action, "failed"),
          );
        }
      } catch {
        finish(action, "failed");
      }
    }
  }

  function perform(owner: PresentationOwnerToken, actionId: CompanionActionId, options: HostCompanionActionOptions = {}): Promise<CompanionActionResult> {
    if (!isCompanionActionId(actionId)) return Promise.reject(new TypeError("Invalid companion action id"));
    if (options.expiresAt !== undefined && !Number.isSafeInteger(options.expiresAt)) {
      return Promise.reject(new TypeError("Invalid action deadline"));
    }
    const requestId = randomUUID();
    const snapshot = capabilities();
    const result = (status: CompanionActionStatus): CompanionActionResult => ({
      requestId, companionId: snapshot.available ? companionId : null, actionId, status,
    });
    if (ownerInvalidated(owner)) return Promise.resolve(result("cancelled"));
    if (!snapshot.available || !snapshot.actions.includes(actionId)) return Promise.resolve(result("unsupported"));
    const now = clock.now();
    const deadline = Math.min(options.expiresAt ?? now + DEFAULT_LIFETIME, now + MAX_LIFETIME);
    if (deadline <= now) return Promise.resolve(result("expired"));
    const actions = active ? [active, ...queue] : queue;
    if (actions.length >= MAX_ACTIONS || actions.filter((item) => sameOwner(item.owner, owner)).length >= MAX_OWNER_ACTIONS) {
      return Promise.resolve(result("failed"));
    }
    const preemptible = Boolean(options.preemptible);
    if (!preemptible) {
      batching = true;
      for (const candidate of [...(active ? [active] : []), ...queue]) {
        if (candidate.preemptible) finish(candidate, "cancelled");
      }
      batching = false;
    }
    return new Promise((resolve) => {
      const action: Action = {
        owner: { ...owner }, requestId, actionId, revision: snapshot.appearanceRevision,
        deadline, preemptible, resolve, deadlineTimer: undefined, settled: false,
      };
      action.deadlineTimer = clock.setTimeout(() => finish(action, "expired"), deadline - now);
      queue.push(action);
      pump();
    });
  }

  async function acquireState(owner: PresentationOwnerToken, state: CompanionState, host: boolean): Promise<CompanionStateHandle> {
    if (!validState(state)) throw new TypeError("Invalid companion state");
    if (ownerInvalidated(owner)) throw new Error("Plugin generation invalidated");
    if (!capabilities().available) throw new Error("Companion unavailable");
    const claim: StateClaim = { owner: { ...owner }, token: randomUUID(), state, host };
    claims.push(claim);
    if (host && active) finish(active, "cancelled");
    applyState();
    return {
      companionId,
      token: claim.token,
      async update(next) {
        if (!validState(next)) throw new TypeError("Invalid companion state");
        if (!claims.includes(claim) || disposed || ownerInvalidated(claim.owner)) throw new Error("State handle invalidated");
        claim.state = next;
        applyState();
      },
      async release() {
        const index = claims.indexOf(claim);
        if (index === -1) return;
        claims.splice(index, 1);
        pump();
        applyState();
      },
    };
  }

  function invalidate(predicate: (owner: PresentationOwnerToken) => boolean): void {
    batching = true;
    for (let i = claims.length - 1; i >= 0; i--) {
      if (predicate(claims[i].owner)) claims.splice(i, 1);
    }
    for (const action of [...(active ? [active] : []), ...queue]) {
      if (predicate(action.owner)) finish(action, "cancelled");
    }
    batching = false;
    pump();
    applyState();
  }

  return {
    capabilities: async () => capabilities(),
    perform,
    holdState: (owner: PresentationOwnerToken, state: CompanionState) => acquireState(owner, state, false),
    holdHostState: (owner: PresentationOwnerToken, state: CompanionState) => acquireState(owner, state, true),
    invalidateOwner(owner: PresentationOwnerToken) {
      invalidatedGenerations.set(
        owner.pluginId,
        Math.max(invalidatedGenerations.get(owner.pluginId) ?? -Infinity, owner.generation),
      );
      invalidate((candidate) => candidate.pluginId === owner.pluginId && ownerInvalidated(candidate));
    },
    invalidateCarrier() {
      invalidate(() => true);
    },
    invalidateRevision() {
      invalidate(() => true);
    },
    setBlocked(next: boolean) {
      if (blocked === next || disposed) return;
      blocked = next;
      if (blocked && active) finish(active, "cancelled");
      if (!blocked) {
        pump();
        if (!active) applyState();
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      invalidate(() => true);
    },
  };
}
