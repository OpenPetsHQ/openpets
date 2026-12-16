import { classifyPluginError, truncatePluginConsoleMessage } from "./plugin-diagnostics.js";
import type { PluginRuntimeScheduler } from "./plugin-runtime.js";
import {
  normalizeAssistantResult,
  PluginAssistantCapabilityError,
  validateAssistantInput,
  type PluginAssistantCapabilityRegistration,
} from "./plugin-sdk-assistant.js";
import type { PluginPresentationProvider } from "./plugin-sdk-companion.js";
import { isValidOverviewActionId } from "./plugin-sdk-overview.js";
import { pluginSdkQuotas } from "./plugin-sdk-quotas.js";
import { nextScheduleDelayMs } from "./plugin-sdk-schedule-core.js";
import { WindowCounter, type PluginRuntimeState } from "./plugin-sdk-state.js";
import type { PluginHostCapabilities, PluginRuntimeLogger } from "./plugin-sdk-types.js";
import { validateCommandFormValues } from "./plugin-sdk-validators-core.js";
import type { PluginStateStore } from "./plugin-state.js";

export const maxLocalPluginLogChars = 2_000;
export const PLUGIN_INACTIVE_ERROR = "Plugin is no longer active.";

export type PendingNetworkRequest = {
  readonly controller: AbortController;
  readonly promise: Promise<unknown>;
};

export class AssistantCapabilityTimeoutError extends Error {}

export function createEmptyPluginRuntimeState(): PluginRuntimeState {
  return {
    commands: new Map(),
    assistantCapabilities: new Map(),
    menuItems: [],
    menuHandlers: new Set(),
    overviewActionHandlers: new Map(),
    schedules: new Map(),
    configListeners: new Set(),
    storageSubscriptions: new Map(),
    busSubscriptions: new Map(),
    eventSubscriptions: new Map(),
    tickSubscriptions: new Map(),
    bubbles: new Map(),
    deliveries: new Map(),
    panels: new Map(),
    sessions: new Map(),
    pickedFiles: new Set(),
    userCommandDepth: 0,
    petActionWindows: new Map(),
    petWindow: new WindowCounter(),
    petUiWindow: new WindowCounter(),
    petFallbackActionWindow: new WindowCounter(),
    logWindow: new WindowCounter(),
    httpWindow: new WindowCounter(),
    busWindow: new WindowCounter(),
    audioWindow: new WindowCounter(),
    notifyWindow: new WindowCounter(),
    toastWindow: new WindowCounter(),
    deliveryWindow: new WindowCounter(),
    overviewWindow: new WindowCounter(),
    aiWindow: new WindowCounter(),
    voiceWindow: new WindowCounter(),
  };
}

export function resyncPluginSchedules(
  states: Iterable<PluginRuntimeState>,
  scheduler: PluginRuntimeScheduler,
): void {
  for (const state of states) {
    for (const [scheduleId, slot] of [...state.schedules.entries()]) {
      if (slot.spec.type !== "daily" && slot.spec.type !== "cron" && slot.spec.type !== "at") continue;
      slot.handle.cancel();
      const delay = nextScheduleDelayMs(slot.spec);
      if (delay === null) {
        state.schedules.delete(scheduleId);
        continue;
      }
      const rearm = () => {
        const nextDelay = nextScheduleDelayMs(slot.spec);
        if (nextDelay === null) {
          state.schedules.delete(scheduleId);
          return;
        }
        const handle = scheduler.setTimeout(() => {
          const current = state.schedules.get(scheduleId);
          if (!current || current.handle !== handle) return;
          void Promise.resolve().then(() => current.callback()).catch(() => undefined).finally(() => {
            const live = state.schedules.get(scheduleId);
            if (!live || live.handle !== handle) return;
            if (slot.spec.type === "at") state.schedules.delete(scheduleId);
            else rearm();
          });
        }, nextDelay);
        state.schedules.set(scheduleId, { ...slot, handle, nextRunMs: Date.now() + nextDelay });
      };
      rearm();
    }
  }
}

export async function executePluginCommandAction(params: {
  readonly id: string;
  readonly commandId: string;
  readonly args?: Record<string, unknown>;
  readonly timeoutMs?: number;
  readonly state: PluginRuntimeState;
  readonly logger: PluginRuntimeLogger;
}): Promise<void> {
  const { id, commandId, args, timeoutMs = 5_000, state, logger } = params;
  const command = state.commands.get(commandId);
  if (!command) {
    const registeredCommandIds = [...state.commands.keys()];
    const available = registeredCommandIds.length > 0 ? ` Registered command IDs: ${registeredCommandIds.join(", ")}.` : "";
    throw new Error(`Plugin command "${commandId}" is not registered for plugin "${id}".${available}`);
  }
  const values = command.meta.form ? validateCommandFormValues(command.meta.form, args) : undefined;
  state.userCommandDepth += 1;
  const release = () => {
    setTimeout(() => {
      state.userCommandDepth = Math.max(0, state.userCommandDepth - 1);
    }, 2_000).unref?.();
  };
  try {
    await withTimeout(Promise.resolve().then(() => command.handler(values)), command.meta.timeoutMs ?? timeoutMs);
  } catch (error) {
    logger("warn", "plugin callback failed", {
      pluginId: id,
      commandId,
      reason: safeError(error),
      errorCode: classifyPluginError(error),
    });
    throw error;
  } finally {
    release();
  }
}

export async function executePluginMenuSelection(params: {
  readonly id: string;
  readonly itemId: string;
  readonly state: PluginRuntimeState;
  readonly logger: PluginRuntimeLogger;
}): Promise<void> {
  const { id, itemId, state, logger } = params;
  if (!state.menuItems.some((item) => item.id === itemId)) {
    throw new Error("Plugin menu item is not registered.");
  }
  state.userCommandDepth += 1;
  try {
    for (const handler of state.menuHandlers) {
      await Promise.resolve(handler(itemId));
    }
  } catch (error) {
    logger("warn", "plugin callback failed", {
      pluginId: id,
      menuItemId: itemId,
      reason: safeError(error),
      errorCode: classifyPluginError(error),
    });
    throw error;
  } finally {
    setTimeout(() => {
      state.userCommandDepth = Math.max(0, state.userCommandDepth - 1);
    }, 2_000).unref?.();
  }
}

export async function executePluginOverviewActionCallback(params: {
  readonly id: string;
  readonly actionId: string;
  readonly timeoutMs?: number;
  readonly state: PluginRuntimeState;
  readonly apiGenerations: ReadonlyMap<string, number>;
  readonly logger: PluginRuntimeLogger;
}): Promise<void> {
  const { id, actionId, timeoutMs = pluginSdkQuotas.overviewActionTimeoutMs, state, apiGenerations, logger } = params;
  if (!isValidOverviewActionId(actionId)) {
    throw new Error("Invalid plugin overview action id.");
  }
  const handlers = [...state.overviewActionHandlers.values()];
  if (handlers.length === 0) {
    throw new Error("Plugin overview action handler is not registered.");
  }
  const expectedGeneration = apiGenerations.get(id) ?? 0;
  state.userCommandDepth += 1;
  const release = () => {
    setTimeout(() => {
      state.userCommandDepth = Math.max(0, state.userCommandDepth - 1);
    }, 2_000).unref?.();
  };
  try {
    await withTimeout(
      (async () => {
        for (const handler of handlers) {
          if ((apiGenerations.get(id) ?? 0) !== expectedGeneration) {
            throw new Error(PLUGIN_INACTIVE_ERROR);
          }
          await Promise.resolve(handler(actionId));
        }
      })(),
      timeoutMs,
    );
  } catch (error) {
    logger("warn", "plugin overview action failed", {
      pluginId: id,
      actionId,
      reason: safeError(error),
      errorCode: classifyPluginError(error),
    });
    throw error;
  } finally {
    release();
  }
}

export function assertPluginAssistantRegistration(params: {
  readonly id: string;
  readonly registration: PluginAssistantCapabilityRegistration;
  readonly expectedGeneration: number;
  readonly apiGenerations: ReadonlyMap<string, number>;
  readonly stateStore: PluginStateStore;
  readonly runtimeState: PluginRuntimeState;
}): void {
  const { id, registration, expectedGeneration, apiGenerations, stateStore, runtimeState } = params;
  const currentGeneration = apiGenerations.get(id) ?? 0;
  const record = stateStore.getRecord(id);
  if (!record || !record.enabled || record.catalogDisabled || record.brokenReason) {
    throw new PluginAssistantCapabilityError("lifecycle", "inactive_plugin", PLUGIN_INACTIVE_ERROR);
  }
  if (currentGeneration !== expectedGeneration) {
    throw new PluginAssistantCapabilityError("lifecycle", "stale_generation", PLUGIN_INACTIVE_ERROR);
  }
  const current = runtimeState.assistantCapabilities.get(registration.capability.id);
  if (registration.generation !== currentGeneration || current !== registration) {
    throw new PluginAssistantCapabilityError("lifecycle", "stale_generation", PLUGIN_INACTIVE_ERROR);
  }
}

export async function executePluginAssistantCapability(params: {
  readonly info: {
    readonly pluginId: string;
    readonly registration: PluginAssistantCapabilityRegistration;
    readonly generation: number;
  };
  readonly input: unknown;
  readonly apiGenerations: ReadonlyMap<string, number>;
  readonly stateStore: PluginStateStore;
  readonly getRuntimeState: (pluginId: string) => PluginRuntimeState;
  readonly logger: PluginRuntimeLogger;
}): Promise<Record<string, unknown>> {
  const { info, input, apiGenerations, stateStore, getRuntimeState, logger } = params;
  const { pluginId, registration, generation } = info;
  const assertActive = () => assertPluginAssistantRegistration({
    id: pluginId,
    registration,
    expectedGeneration: generation,
    apiGenerations,
    stateStore,
    runtimeState: getRuntimeState(pluginId),
  });
  assertActive();

  let normalizedInput: Record<string, unknown>;
  try {
    normalizedInput = validateAssistantInput(registration.schema, input);
  } catch (error) {
    logger("warn", "plugin assistant capability input rejected", {
      pluginId,
      capabilityId: registration.capability.id,
      reason: safeError(error),
    });
    if (error instanceof PluginAssistantCapabilityError) throw error;
    throw new PluginAssistantCapabilityError(
      "input",
      "invalid_input",
      error instanceof Error ? error.message : "Assistant capability input is invalid.",
      { cause: error },
    );
  }

  assertActive();
  let result: unknown;
  try {
    result = await withTimeout(
      Promise.resolve().then(() => {
        assertActive();
        return registration.handler(normalizedInput);
      }),
      pluginSdkQuotas.assistantExecutionTimeoutMs,
      "Plugin assistant capability timed out.",
      () => new AssistantCapabilityTimeoutError("Plugin assistant capability timed out."),
    );
  } catch (error) {
    const code = error instanceof AssistantCapabilityTimeoutError ? "timeout" : "handler_failed";
    logger("warn", "plugin assistant capability failed", {
      pluginId,
      capabilityId: registration.capability.id,
      code,
      reason: safeError(error),
    });
    if (error instanceof PluginAssistantCapabilityError) throw error;
    throw new PluginAssistantCapabilityError(
      "handler",
      code,
      error instanceof Error ? error.message : "Assistant capability handler failed.",
      { cause: error },
    );
  }

  assertActive();
  try {
    const normalizedResult = normalizeAssistantResult(result);
    assertActive();
    return normalizedResult;
  } catch (error) {
    logger("warn", "plugin assistant capability result rejected", {
      pluginId,
      capabilityId: registration.capability.id,
      reason: safeError(error),
    });
    if (error instanceof PluginAssistantCapabilityError) throw error;
    throw new PluginAssistantCapabilityError(
      "result",
      "invalid_result",
      error instanceof Error ? error.message : "Assistant capability result is invalid.",
      { cause: error },
    );
  }
}

export function clearPluginRuntimeState(params: {
  readonly id: string;
  readonly state: PluginRuntimeState;
  readonly apiGenerations: Map<string, number>;
  readonly capabilities: PluginHostCapabilities & { presentations: PluginPresentationProvider };
  readonly networkRequests: Map<string, Map<number, Set<PendingNetworkRequest>>>;
  readonly onOverviewChanged?: (pluginId: string) => void;
}): Promise<void> {
  const { id, state, apiGenerations, capabilities, networkRequests, onOverviewChanged } = params;
  const currentGeneration = apiGenerations.get(id) ?? 0;
  apiGenerations.set(id, currentGeneration + 1);
  const mediaDrain = capabilities.audio.stopOwner({ pluginId: id, generation: currentGeneration });
  capabilities.pets.clearMovementOwner({ pluginId: id, generation: currentGeneration });
  capabilities.presentations.invalidateOwner({ pluginId: id, generation: currentGeneration });
  const requests = networkRequests.get(id)?.get(currentGeneration);
  networkRequests.get(id)?.delete(currentGeneration);
  const drain = requests
    ? Promise.allSettled([...requests].map((request) => {
      abortControllerBestEffort(request.controller, PLUGIN_INACTIVE_ERROR);
      return request.promise;
    })).then(() => undefined)
    : Promise.resolve();
  for (const slot of state.schedules.values()) slot.handle.cancel();
  state.schedules.clear();
  state.commands.clear();
  state.assistantCapabilities.clear();
  const hadOverview = state.overview !== undefined;
  state.menuItems = [];
  state.menuHandlers.clear();
  state.overview = undefined;
  state.overviewActionHandlers.clear();
  state.status = undefined;
  state.configListeners.clear();
  for (const dispose of state.eventSubscriptions.values()) { try { dispose(); } catch { continue; } }
  state.eventSubscriptions.clear();
  state.busSubscriptions.clear();
  for (const dispose of state.tickSubscriptions.values()) { try { dispose(); } catch { continue; } }
  state.tickSubscriptions.clear();
  state.storageSubscriptions.clear();
  for (const slot of state.bubbles.values()) { void slot.host.dismiss().catch(() => undefined); }
  state.bubbles.clear();
  state.deliveries.clear();
  capabilities.delivery.teardown(id);
  for (const panel of state.panels.values()) {
    panel.messages.closed = true;
    panel.messages.pendingMessages.length = 0;
    void panel.host.close().catch(() => undefined);
  }
  state.panels.clear();
  for (const slot of state.sessions.values()) { void slot.host.close().catch(() => undefined); }
  state.sessions.clear();
  state.pickedFiles.clear();
  state.userCommandDepth = 0;
  state.lastError = undefined;
  state.petWindow.reset();
  state.petUiWindow.reset();
  state.petFallbackActionWindow.reset();
  state.petActionWindows.clear();
  state.logWindow.reset();
  state.httpWindow.reset();
  state.busWindow.reset();
  state.audioWindow.reset();
  state.notifyWindow.reset();
  state.toastWindow.reset();
  state.deliveryWindow.reset();
  state.overviewWindow.reset();
  state.aiWindow.reset();
  state.voiceWindow.reset();
  if (hadOverview) {
    onOverviewChanged?.(id);
  }
  return Promise.all([drain, mediaDrain]).then(() => undefined);
}

export function countActiveBubbles(state: PluginRuntimeState): number {
  return state.bubbles.size;
}

export function tickPetActionQuota(
  state: PluginRuntimeState,
  capabilities: PluginHostCapabilities & { presentations: PluginPresentationProvider },
  petHandleId: string,
): void {
  const livePetIds = new Set(capabilities.presentations.list().map((pet) => pet.companionId));
  for (const id of state.petActionWindows.keys()) {
    if (!livePetIds.has(id)) state.petActionWindows.delete(id);
  }

  if (!livePetIds.has(petHandleId)) {
    state.petWindow.tick(Number.MAX_SAFE_INTEGER, "pet action");
    state.petFallbackActionWindow.tick(pluginSdkQuotas.petActionsPerMinute, "pet action");
    return;
  }

  let counter = state.petActionWindows.get(petHandleId);
  if (!counter) {
    counter = new WindowCounter();
    state.petActionWindows.set(petHandleId, counter);
  }
  state.petWindow.tick(Number.MAX_SAFE_INTEGER, "pet action");
  // Keep the inspector's aggregate count without applying one global cap across
  // independent windows. Each live pet retains the existing 60-actions/minute cap.
  counter.tick(pluginSdkQuotas.petActionsPerMinute, "pet action");
}

export function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage = "Plugin command timed out.",
  timeoutError: () => Error = () => new Error(timeoutMessage),
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(timeoutError()), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timeout);
        resolve(value);
      },
      (error) => {
        clearTimeout(timeout);
        reject(error);
      },
    );
  });
}

export function safeError(error: unknown): string {
  return error instanceof Error ? error.message : "Plugin SDK callback failed.";
}

export function formatPluginLogArgs(args: readonly unknown[], isLocal: boolean): string {
  const parts = args.map((arg) => {
    if (typeof arg === "string") return arg;
    if (arg instanceof Error) return arg.stack || arg.message;
    try {
      const serialized = JSON.stringify(arg);
      return serialized === undefined ? String(arg) : serialized;
    } catch {
      return String(arg);
    }
  });
  const joined = parts.join(" ").replace(/[\0-\x08\x0B\x0C\x0E-\x1F]/g, " ");
  return isLocal ? joined.slice(0, maxLocalPluginLogChars) : truncatePluginConsoleMessage(joined);
}

export function abortControllerBestEffort(controller: AbortController, reason: string): void {
  try {
    controller.abort(new Error(reason));
  } catch {
    return;
  }
}
