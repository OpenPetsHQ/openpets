/**
 * Unified UpdateCoordinator orchestrating the App, Plugin, and Pet update lanes
 * with single-flight serialization, exponential backoff, periodic scheduling,
 * power-resume catch-up, and throttled UI snapshot broadcasts.
 */

import type { AppUpdateChannel } from "../state/app-state-core.js";
import {
  clearBackoffFailure,
  computeLatestCheckedAt,
  computeNextScheduledDelayMs,
  createInitialUnifiedUpdateSnapshot,
  defaultPeriodicUpdateIntervalMs,
  defaultProgressBroadcastThrottleMs,
  defaultScheduleJitterRatio,
  defaultStartupUpdateDelayMs,
  recordBackoffFailure,
  shouldCheckAfterPowerResume,
  shouldSkipDueToBackoff,
  type AppUpdateCapabilityMode,
  type AppUpdateLaneSnapshot,
  type PersistedUpdateState,
  type PetUpdateLaneSnapshot,
  type PluginUpdateLaneSnapshot,
  type UnifiedUpdateSnapshot,
  type UpdateLane,
} from "./update-coordinator-core.js";
import { UpdateStateStore } from "./update-state-store.js";

export interface UpdatePreferencesView {
  readonly autoUpdateApp: boolean;
  readonly autoUpdatePlugins: boolean;
  readonly autoUpdatePets: boolean;
  readonly appUpdateChannel: AppUpdateChannel;
}

export interface LaneCheckContext {
  readonly manual: boolean;
  readonly preferences: UpdatePreferencesView;
  readonly stateStore: UpdateStateStore;
  readonly now: () => number;
  readonly shouldSkipBackoff: (itemId: string, target: string) => boolean;
  readonly recordFailure: (itemId: string, target: string, error: string) => void;
  readonly clearFailure: (itemId: string) => void;
  readonly publishAppProgress?: (patch: Partial<AppUpdateLaneSnapshot>) => void;
}

export interface UpdateCoordinatorOptions {
  readonly currentAppVersion: string;
  readonly initialAppCapability?: AppUpdateCapabilityMode;
  readonly stateStore: UpdateStateStore;
  readonly getPreferences: () => UpdatePreferencesView;
  readonly runAppCheck?: (context: LaneCheckContext) => Promise<AppUpdateLaneSnapshot>;
  readonly runPluginCheck?: (context: LaneCheckContext) => Promise<PluginUpdateLaneSnapshot>;
  readonly runPetCheck?: (context: LaneCheckContext) => Promise<PetUpdateLaneSnapshot>;
  readonly runPetApply?: (context: LaneCheckContext) => Promise<PetUpdateLaneSnapshot>;
  readonly startupDelayMs?: number;
  readonly periodicIntervalMs?: number;
  readonly jitterRatio?: number;
  readonly progressThrottleMs?: number;
  readonly now?: () => number;
  readonly random?: () => number;
  readonly log?: (level: "debug" | "info" | "warn", message: string, fields?: Record<string, unknown>) => void;
}

export type UpdateSnapshotListener = (snapshot: UnifiedUpdateSnapshot) => void;

export class UpdateCoordinator {
  readonly #stateStore: UpdateStateStore;
  readonly #getPreferences: () => UpdatePreferencesView;
  readonly #runAppCheck?: (context: LaneCheckContext) => Promise<AppUpdateLaneSnapshot>;
  readonly #runPluginCheck?: (context: LaneCheckContext) => Promise<PluginUpdateLaneSnapshot>;
  readonly #runPetCheck?: (context: LaneCheckContext) => Promise<PetUpdateLaneSnapshot>;
  readonly #runPetApply?: (context: LaneCheckContext) => Promise<PetUpdateLaneSnapshot>;
  readonly #startupDelayMs: number;
  readonly #periodicIntervalMs: number;
  readonly #jitterRatio: number;
  readonly #progressThrottleMs: number;
  readonly #now: () => number;
  readonly #random: () => number;
  readonly #log?: (level: "debug" | "info" | "warn", message: string, fields?: Record<string, unknown>) => void;

  #snapshot: UnifiedUpdateSnapshot;
  #started = false;
  #stopped = false;
  #scheduledTimer: NodeJS.Timeout | null = null;
  #throttleTimer: NodeJS.Timeout | null = null;
  #lastBroadcastAt = 0;
  #listeners = new Set<UpdateSnapshotListener>();
  #inFlightByLane: Partial<Record<UpdateLane, Promise<void>>> = {};
  #inFlightAll: Promise<UnifiedUpdateSnapshot> | null = null;
  #petApply: Promise<UnifiedUpdateSnapshot> | null = null;

  constructor(options: UpdateCoordinatorOptions) {
    this.#stateStore = options.stateStore;
    this.#getPreferences = options.getPreferences;
    this.#runAppCheck = options.runAppCheck;
    this.#runPluginCheck = options.runPluginCheck;
    this.#runPetCheck = options.runPetCheck;
    this.#runPetApply = options.runPetApply;
    this.#startupDelayMs = options.startupDelayMs ?? defaultStartupUpdateDelayMs;
    this.#periodicIntervalMs = options.periodicIntervalMs ?? defaultPeriodicUpdateIntervalMs;
    this.#jitterRatio = options.jitterRatio ?? defaultScheduleJitterRatio;
    this.#progressThrottleMs = options.progressThrottleMs ?? defaultProgressBroadcastThrottleMs;
    this.#now = options.now ?? Date.now;
    this.#random = options.random ?? Math.random;
    this.#log = options.log;
    this.#snapshot = createInitialUnifiedUpdateSnapshot(
      options.currentAppVersion,
      options.initialAppCapability ?? "manual-fallback",
    );
  }

  getSnapshot(): UnifiedUpdateSnapshot {
    return structuredClone(this.#snapshot);
  }

  getPersistedState(): PersistedUpdateState {
    return this.#stateStore.read();
  }

  subscribe(listener: UpdateSnapshotListener): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  start(): void {
    if (this.#started || this.#stopped) {
      return;
    }
    this.#started = true;
    this.#log?.("info", "update coordinator started", {
      startupDelayMs: this.#startupDelayMs,
      periodicIntervalMs: this.#periodicIntervalMs,
    });
    this.#scheduleNext(this.#startupDelayMs);
  }

  stop(): void {
    if (this.#stopped) {
      return;
    }
    this.#stopped = true;
    if (this.#scheduledTimer) {
      clearTimeout(this.#scheduledTimer);
      this.#scheduledTimer = null;
    }
    if (this.#throttleTimer) {
      clearTimeout(this.#throttleTimer);
      this.#throttleTimer = null;
    }
    this.#listeners.clear();
    this.#log?.("debug", "update coordinator stopped");
  }

  onPowerResume(): void {
    if (!this.#started || this.#stopped) {
      return;
    }
    const persisted = this.#stateStore.read();
    const lastChecked = persisted.lastCheckedAt
      ? Math.max(
        persisted.lastCheckedAt.app ?? 0,
        persisted.lastCheckedAt.plugins ?? 0,
        persisted.lastCheckedAt.pets ?? 0,
      )
      : undefined;
    const effectiveLast = lastChecked && lastChecked > 0 ? lastChecked : this.#snapshot.checkedAt;
    if (shouldCheckAfterPowerResume(effectiveLast, this.#now(), this.#periodicIntervalMs)) {
      this.#log?.("info", "triggering catch-up update check after power resume");
      void this.checkAll({ manual: false });
    }
  }

  /** Allows lane adapters (e.g., electron-updater) to push live app state/progress into the unified snapshot. */
  updateAppLane(patch: Partial<AppUpdateLaneSnapshot>, options: { readonly throttle?: boolean } = {}): void {
    if (this.#stopped) {
      return;
    }
    const nextApp: AppUpdateLaneSnapshot = {
      ...this.#snapshot.app,
      ...patch,
    };
    this.#setSnapshot({ ...this.#snapshot, app: nextApp }, options.throttle === true);
  }

  replaceAppLane(snapshot: AppUpdateLaneSnapshot, options: { readonly throttle?: boolean } = {}): void {
    if (this.#stopped) {
      return;
    }
    const app = this.#snapshot.app.refreshing ? { ...snapshot, refreshing: true } : snapshot;
    this.#setSnapshot({ ...this.#snapshot, app }, options.throttle === true);
  }

  updatePluginLane(patch: Partial<PluginUpdateLaneSnapshot>): void {
    if (this.#stopped) {
      return;
    }
    const nextPlugins: PluginUpdateLaneSnapshot = {
      ...this.#snapshot.plugins,
      ...patch,
    };
    this.#setSnapshot({ ...this.#snapshot, plugins: nextPlugins }, false);
  }

  recordLaneFailure(lane: UpdateLane, itemId: string, target: string, error: string): void {
    if (this.#stopped) {
      return;
    }
    this.#stateStore.update((current) => ({
      ...current,
      backoff: recordBackoffFailure(current.backoff, lane, itemId, target, error, this.#now()),
    }));
  }

  clearLaneFailure(lane: UpdateLane, itemId: string): void {
    if (this.#stopped) {
      return;
    }
    this.#stateStore.update((current) => ({
      ...current,
      backoff: clearBackoffFailure(current.backoff, lane, itemId),
    }));
  }

  updatePetLane(patch: Partial<PetUpdateLaneSnapshot>): void {
    if (this.#stopped) {
      return;
    }
    const nextPets: PetUpdateLaneSnapshot = {
      ...this.#snapshot.pets,
      ...patch,
    };
    this.#setSnapshot({ ...this.#snapshot, pets: nextPets }, false);
  }

  async checkAll(options: { readonly manual?: boolean } = {}): Promise<UnifiedUpdateSnapshot> {
    if (this.#stopped) {
      return this.getSnapshot();
    }
    if (this.#inFlightAll) {
      return this.#inFlightAll;
    }
    const manual = options.manual === true;
    const run = (async () => {
      this.#log?.("info", "checking for updates across lanes", { manual });
      await Promise.all([
        this.checkLane("app", { manual }),
        this.checkLane("plugins", { manual }),
        this.checkLane("pets", { manual }),
      ]);
      if (this.#started && !this.#stopped) {
        this.#scheduleNext(
          computeNextScheduledDelayMs({
            baseIntervalMs: this.#periodicIntervalMs,
            jitterRatio: this.#jitterRatio,
            random: this.#random,
          }),
        );
      }
      return this.getSnapshot();
    })().finally(() => {
      this.#inFlightAll = null;
    });
    this.#inFlightAll = run;
    return run;
  }

  async checkLane(lane: UpdateLane, options: { readonly manual?: boolean } = {}): Promise<UnifiedUpdateSnapshot> {
    if (this.#stopped) {
      return this.getSnapshot();
    }
    if (lane === "pets" && this.#petApply) {
      return this.#petApply;
    }
    const existing = this.#inFlightByLane[lane];
    if (existing) {
      await existing;
      return this.getSnapshot();
    }
    const runner = this.#getLaneRunner(lane);
    if (!runner) {
      return this.getSnapshot();
    }

    const manual = options.manual === true;
    const task = (async () => {
      this.#markLaneChecking(lane);
      const context = this.#createLaneContext(lane, manual);
      try {
        await runner(context);
        this.#recordLaneChecked(lane, this.#now());
      } catch (error) {
        const message = error instanceof Error ? error.message : "Update check failed.";
        this.#log?.("warn", "update lane failed", { lane, reason: message });
        this.#markLaneError(lane, message, this.#now());
      }
    })().finally(() => {
      delete this.#inFlightByLane[lane];
      this.#refreshCheckingFlag();
    });

    this.#inFlightByLane[lane] = task;
    this.#refreshCheckingFlag();
    await task;
    return this.getSnapshot();
  }

  async applyAvailablePetUpdates(): Promise<UnifiedUpdateSnapshot> {
    const apply = this.#runPetApply;
    if (this.#stopped || !apply) {
      return this.getSnapshot();
    }
    if (!this.#petApply) {
      const currentCheck = this.#inFlightByLane.pets;
      this.#petApply = Promise.resolve(currentCheck).then(async () => {
        if (!this.#stopped) {
          await this.#applyPetUpdates(apply);
        }
        return this.getSnapshot();
      }).finally(() => {
        this.#petApply = null;
      });
    }
    return this.#petApply;
  }

  async #applyPetUpdates(apply: (context: LaneCheckContext) => Promise<PetUpdateLaneSnapshot>): Promise<void> {
    const task = (async () => {
      this.#markLaneChecking("pets");
      const context = this.#createLaneContext("pets", true);
      try {
        const result = await apply(context);
        if (!this.#stopped) {
          this.#setSnapshot({ ...this.#snapshot, pets: result }, false);
        }
        this.#recordLaneChecked("pets", this.#now());
      } catch (error) {
        const message = error instanceof Error ? error.message : "Pet update failed.";
        this.#log?.("warn", "manual pet update failed", { reason: message });
        this.#markLaneError("pets", message, this.#now());
      }
    })().finally(() => {
      delete this.#inFlightByLane.pets;
      this.#refreshCheckingFlag();
    });
    this.#inFlightByLane.pets = task;
    this.#refreshCheckingFlag();
    await task;
  }

  #getLaneRunner(lane: UpdateLane): ((context: LaneCheckContext) => Promise<void>) | null {
    if (lane === "app" && this.#runAppCheck) {
      const fn = this.#runAppCheck;
      return async (context) => {
        const result = await fn(context);
        this.replaceAppLane(result);
      };
    }
    if (lane === "plugins" && this.#runPluginCheck) {
      const fn = this.#runPluginCheck;
      return async (context) => {
        const result = await fn(context);
        if (!this.#stopped) {
          this.#setSnapshot({ ...this.#snapshot, plugins: result }, false);
        }
      };
    }
    if (lane === "pets" && this.#runPetCheck) {
      const fn = this.#runPetCheck;
      return async (context) => {
        const result = await fn(context);
        if (!this.#stopped) {
          this.#setSnapshot({ ...this.#snapshot, pets: result }, false);
        }
      };
    }
    return null;
  }

  #createLaneContext(lane: UpdateLane, manual: boolean): LaneCheckContext {
    return {
      manual,
      preferences: this.#getPreferences(),
      stateStore: this.#stateStore,
      now: this.#now,
      shouldSkipBackoff: (itemId, target) => shouldSkipDueToBackoff(
        this.#stateStore.read().backoff,
        lane,
        itemId,
        target,
        this.#now(),
        manual,
      ),
      recordFailure: (itemId, target, error) => {
        this.#stateStore.update((current) => ({
          ...current,
          backoff: recordBackoffFailure(current.backoff, lane, itemId, target, error, this.#now()),
        }));
      },
      clearFailure: (itemId) => {
        this.#stateStore.update((current) => ({
          ...current,
          backoff: clearBackoffFailure(current.backoff, lane, itemId),
        }));
      },
      ...(lane === "app"
        ? {
            publishAppProgress: (patch: Partial<AppUpdateLaneSnapshot>) => {
              this.updateAppLane(patch, { throttle: true });
            },
          }
        : {}),
    };
  }

  #markLaneChecking(lane: UpdateLane): void {
    if (lane === "app") {
      const current = this.#snapshot.app;
      const state = current.state === "idle" || current.state === "current" || current.state === "error"
        ? "checking"
        : current.state;
      this.#setSnapshot({
        ...this.#snapshot,
        checking: true,
        app: { ...current, state, refreshing: true, error: undefined },
      }, false);
    } else if (lane === "plugins") {
      this.#setSnapshot({
        ...this.#snapshot,
        checking: true,
        plugins: { ...this.#snapshot.plugins, state: "checking", error: undefined },
      }, false);
    } else {
      this.#setSnapshot({
        ...this.#snapshot,
        checking: true,
        pets: { ...this.#snapshot.pets, state: "checking", error: undefined },
      }, false);
    }
  }

  #markLaneError(lane: UpdateLane, error: string, checkedAt: number): void {
    if (this.#stopped) {
      return;
    }
    if (lane === "app") {
      this.#setSnapshot({
        ...this.#snapshot,
        app: { ...this.#snapshot.app, state: "error", checkedAt, error },
      }, false);
    } else if (lane === "plugins") {
      this.#setSnapshot({
        ...this.#snapshot,
        plugins: { ...this.#snapshot.plugins, state: "error", checkedAt, error },
      }, false);
    } else {
      this.#setSnapshot({
        ...this.#snapshot,
        pets: { ...this.#snapshot.pets, state: "error", checkedAt, error },
      }, false);
    }
  }

  #recordLaneChecked(lane: UpdateLane, checkedAt: number): void {
    if (this.#stopped) {
      return;
    }
    this.#stateStore.update((current) => ({
      ...current,
      lastCheckedAt: {
        ...current.lastCheckedAt,
        [lane]: checkedAt,
      },
    }));
  }

  #refreshCheckingFlag(): void {
    if (this.#stopped) {
      return;
    }
    const checking = Object.keys(this.#inFlightByLane).length > 0;
    const appRefreshing = this.#inFlightByLane.app !== undefined;
    if (checking !== this.#snapshot.checking || appRefreshing !== Boolean(this.#snapshot.app.refreshing)) {
      this.#setSnapshot({
        ...this.#snapshot,
        checking,
        app: { ...this.#snapshot.app, refreshing: appRefreshing || undefined },
      }, false);
    }
  }

  #scheduleNext(delayMs: number): void {
    if (this.#stopped) {
      return;
    }
    if (this.#scheduledTimer) {
      clearTimeout(this.#scheduledTimer);
    }
    this.#scheduledTimer = setTimeout(() => {
      this.#scheduledTimer = null;
      if (this.#stopped) {
        return;
      }
      void this.checkAll({ manual: false });
    }, delayMs);
    this.#scheduledTimer.unref?.();
  }

  #setSnapshot(next: UnifiedUpdateSnapshot, throttle: boolean): void {
    const checkedAt = computeLatestCheckedAt(next);
    this.#snapshot = {
      ...next,
      ...(checkedAt === undefined ? {} : { checkedAt }),
    };
    this.#notifyListeners(throttle);
  }

  #notifyListeners(throttle: boolean): void {
    if (this.#listeners.size === 0) {
      return;
    }
    if (!throttle || this.#progressThrottleMs <= 0) {
      if (this.#throttleTimer) {
        clearTimeout(this.#throttleTimer);
        this.#throttleTimer = null;
      }
      this.#flushListeners();
      return;
    }
    const now = this.#now();
    const elapsed = now - this.#lastBroadcastAt;
    if (elapsed >= this.#progressThrottleMs) {
      if (this.#throttleTimer) {
        clearTimeout(this.#throttleTimer);
        this.#throttleTimer = null;
      }
      this.#flushListeners();
      return;
    }
    if (!this.#throttleTimer) {
      this.#throttleTimer = setTimeout(() => {
        this.#throttleTimer = null;
        if (!this.#stopped) {
          this.#flushListeners();
        }
      }, this.#progressThrottleMs - elapsed);
      this.#throttleTimer.unref?.();
    }
  }

  #flushListeners(): void {
    this.#lastBroadcastAt = this.#now();
    const snapshot = this.getSnapshot();
    for (const listener of this.#listeners) {
      try {
        listener(snapshot);
      } catch (error) {
        this.#log?.("warn", "update snapshot listener failed", {
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }
}

let sharedCoordinator: UpdateCoordinator | null = null;

export function initializeUpdateCoordinator(options: UpdateCoordinatorOptions): UpdateCoordinator {
  sharedCoordinator?.stop();
  sharedCoordinator = new UpdateCoordinator(options);
  return sharedCoordinator;
}

export function getUpdateCoordinator(): UpdateCoordinator | null {
  return sharedCoordinator;
}

export function stopUpdateCoordinator(): void {
  sharedCoordinator?.stop();
  sharedCoordinator = null;
}
