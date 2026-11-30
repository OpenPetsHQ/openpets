import { isCompanionActionId } from "./companion.js";
import type {
  CompanionActionResult, CompanionActionStatus,
  CompanionCapabilities, CompanionPresentationApi, CompanionState,
} from "./companion.js";
import type { OpenPetsPermission, OpenPetsPetInfo } from "./index.js";

type AvailableCapabilities = Extract<CompanionCapabilities, { available: true }>;
type TerminalPlaybackStatus = Extract<CompanionActionStatus, "completed" | "cancelled" | "failed">;

export interface MockCompanionControls {
  setTarget(assignment: string | null, primary: string | null): void;
  setCapabilities(capabilities: AvailableCapabilities): void;
  setBlocked(companionId: string, blocked: boolean): void;
  complete(companionId: string, status: TerminalPlaybackStatus): void;
  state(companionId: string): CompanionState;
}

interface Clock {
  now(): number;
  setTimer(dueMs: number, callback: () => void): number;
  clearTimer(id: number): void;
}

interface Pending {
  result: CompanionActionResult;
  deadline: number;
  timer: number;
  watchdog: number | null;
  started: boolean;
  resolve: (result: CompanionActionResult) => void;
}

interface HeldState {
  companionId: string;
  state: CompanionState;
  valid: boolean;
}

/** Deterministic presentation model: playback is completed explicitly by the test. */
export function createCompanionModel(
  clock: Clock,
  pets: () => readonly OpenPetsPetInfo[],
  requirePermission: (permission: OpenPetsPermission) => void,
) {
  let assignment: string | null = null;
  let primary: string | null = pets()[0]?.companionId ?? null;
  let stopped = false;
  let sequence = 0;
  const capabilities = new Map<string, AvailableCapabilities>();
  const held = new Map<string, HeldState>();
  const pending = new Map<string, Pending>();
  const blocked = new Set<string>();

  function usable(id: string | null): id is string {
    return id !== null && pets().some((pet) => pet.companionId === id && pet.visible);
  }
  function resolve(target: string | null): string | null {
    if (target !== null) return usable(target) ? target : null;
    if (usable(assignment)) return assignment;
    return usable(primary) ? primary : null;
  }
  function snapshot(id: string): AvailableCapabilities {
    const value = capabilities.get(id);
    return value
      ? { ...value, states: [...value.states], actions: [...value.actions], movement: { ...value.movement } }
      : { available: true, companionId: id, appearanceRevision: "mock", states: ["idle"], actions: [], movement: { left: false, right: false } };
  }
  function settle(entry: Pending, status: CompanionActionStatus): void {
    if (!pending.delete(entry.result.requestId)) return;
    clock.clearTimer(entry.timer);
    if (entry.watchdog !== null) clock.clearTimer(entry.watchdog);
    entry.resolve({ ...entry.result, status });
    if (entry.result.companionId !== null) startNext(entry.result.companionId);
  }
  function startNext(id: string): void {
    if (stopped || blocked.has(id)) return;
    if ([...pending.values()].some((entry) => entry.result.companionId === id && entry.started)) return;
    const entry = [...pending.values()].find((candidate) => candidate.result.companionId === id);
    if (!entry) return;
    entry.started = true;
    const watchdogAt = clock.now() + 20_000;
    if (watchdogAt < entry.deadline) {
      entry.watchdog = clock.setTimer(watchdogAt, () => settle(entry, "failed"));
    }
  }
  function invalidate(id: string): void {
    for (const entry of held.values()) {
      if (entry.companionId === id) entry.valid = false;
    }
    for (const entry of pending.values()) {
      if (entry.result.companionId === id) settle(entry, "cancelled");
    }
  }
  function state(id: string): CompanionState {
    let result: CompanionState = "idle";
    for (const entry of held.values()) {
      if (entry.valid && entry.companionId === id) result = entry.state;
    }
    return result;
  }
  function presentation(target: string | null): CompanionPresentationApi {
    return {
      async capabilities() {
        requirePermission("pets:read");
        const id = stopped ? null : resolve(target);
        return id === null ? { available: false } : snapshot(id);
      },
      async perform(actionId, options) {
        requirePermission("pet:reaction");
        if (!isCompanionActionId(actionId)) throw new Error("Invalid companion action.");
        if (options?.expiresAt !== undefined && (!Number.isFinite(options.expiresAt) || !Number.isSafeInteger(options.expiresAt))) {
          throw new Error("Invalid action deadline.");
        }
        const id = stopped ? null : resolve(target);
        const result: CompanionActionResult = { requestId: `request-${++sequence}`, companionId: id, actionId, status: "unsupported" };
        const deadline = Math.min(options?.expiresAt ?? clock.now() + 30_000, clock.now() + 120_000);
        if (id === null || !snapshot(id).actions.includes(actionId)) return result;
        if (deadline <= clock.now()) return { ...result, status: "expired" };
        if (pending.size >= 32) return { ...result, status: "failed" };
        return new Promise<CompanionActionResult>((resolveResult) => {
          const entry: Pending = {
            result, deadline, resolve: resolveResult, started: false, watchdog: null,
            timer: clock.setTimer(deadline, () => settle(entry, "expired")),
          };
          pending.set(result.requestId, entry);
          startNext(id);
        });
      },
      async holdState(nextState) {
        requirePermission("pet:reaction");
        if (!["idle", "listening", "processing", "speaking", "resting", "focusing"].includes(nextState)) throw new Error("Invalid companion state.");
        const id = stopped ? null : resolve(target);
        if (id === null) throw new Error("No companion presenter is available.");
        const token = `state-${++sequence}`;
        const entry: HeldState = { companionId: id, state: nextState, valid: true };
        held.set(token, entry);
        return {
          companionId: id,
          token,
          async update(value) {
            if (!entry.valid || stopped || !usable(id)) throw new Error("Companion state handle is invalid.");
            if (!["idle", "listening", "processing", "speaking", "resting", "focusing"].includes(value)) throw new Error("Invalid companion state.");
            entry.state = value;
          },
          async release() {
            entry.valid = false;
            held.delete(token);
          },
        };
      },
    };
  }
  const controls: MockCompanionControls = {
    setTarget(nextAssignment, nextPrimary) { assignment = nextAssignment; primary = nextPrimary; },
    setCapabilities(value) {
      const previous = snapshot(value.companionId);
      if (previous.appearanceRevision !== value.appearanceRevision) invalidate(value.companionId);
      capabilities.set(value.companionId, { ...value, states: [...value.states], actions: [...value.actions], movement: { ...value.movement } });
    },
    setBlocked(id, value) {
      if (value) blocked.add(id);
      else {
        blocked.delete(id);
        startNext(id);
      }
    },
    complete(id, status) {
      if (blocked.has(id)) throw new Error("Companion presentation is blocked.");
      const entry = [...pending.values()].find((candidate) => candidate.result.companionId === id && candidate.started);
      if (!entry) throw new Error("No pending companion action.");
      settle(entry, status);
    },
    state,
  };
  return {
    presentation, resolve, controls,
    reconcile() {
      for (const id of new Set([...held.values()].map((entry) => entry.companionId).concat([...pending.values()].flatMap((entry) => entry.result.companionId ?? [])))) {
        if (!usable(id)) invalidate(id);
      }
    },
    stop() {
      stopped = true;
      for (const entry of held.values()) entry.valid = false;
      held.clear();
      for (const entry of pending.values()) settle(entry, "cancelled");
    },
  };
}
