import type { OpenPetsAssistantCapability, OpenPetsAssistantCapabilityHandler } from "@open-pets/plugin-sdk";
import { getActiveLocaleLang } from "../i18n/index.js";
import { validateSayMessage } from "../ipc/local-ipc-protocol.js";
import { makePluginT } from "./plugin-i18n.js";
import { resolveDeclaredAssetPath, resolveDeclaredPanelPath } from "./plugin-assets.js";
import type { PluginConfig } from "./plugin-config.js";
import {
  isSupportedOauthProvider,
  type OpenPetsJavascriptPluginManifest,
  type PluginAssetKind,
  type PluginOauthProvider,
  type PluginPermission,
} from "./plugin-manifest.js";
import type { PluginPetApi } from "./plugin-pet-api.js";
import type { PluginRuntimeScheduler } from "./plugin-runtime.js";
import { createPluginAudioApi } from "./plugin-sdk-audio.js";
import { createPluginBusApi, type PluginBusTopicEntry } from "./plugin-sdk-bus.js";
import { createPluginConfigApi } from "./plugin-sdk-config.js";
import { createDefaultPluginHostCapabilities } from "./plugin-sdk-default-capabilities.js";
import { createPluginEventsApi } from "./plugin-sdk-events.js";
import { pluginSdkQuotas } from "./plugin-sdk-quotas.js";
import { nextScheduleDelayMs, parseCronExpression, parseDaily } from "./plugin-sdk-schedule-core.js";
import type { ScheduleSpec, PluginInspectorState, PluginLogEntry } from "./plugin-sdk-state.js";
import { WindowCounter, type PluginRuntimeState } from "./plugin-sdk-state.js";
import { createPluginStorageApi } from "./plugin-sdk-storage.js";
import { createPluginUiApi } from "./plugin-sdk-ui.js";
import { createPluginCompanionApi, type PluginPresentationProvider, type PluginCompanionInfo } from "./plugin-sdk-companion.js";
import { createBubbleSpecValidator } from "./plugin-sdk-bubble-validators-core.js";
import type {
  PluginBubbleDescriptor,
  PluginCommand,
  PluginHostCapabilities,
  PluginLogLevel,
  PluginRuntimeLogger,
  PluginRuntimePublicState,
  PluginStatus,
} from "./plugin-sdk-types.js";
import {
  allowedAuthScopes,
  allowedEventNames,
  allowedNetworkHosts,
  check,
  clampNumber,
  commandIdPattern,
  isRecord,
  normalizeJson,
  scheduleIdPattern,
  validateAiRequest,
  validateCommand,
  validateCommandFormValues,
  validateMenuItems,
  validateMoveBy,
  validateMoveToOptions,
  validateOauthConfig,
  validatePetHandleId,
  validatePoint,
  validateProviderName,
  validateStatus,
  validateStorageKey,
  validateWander,
} from "./plugin-sdk-validators-core.js";
import { JsonPluginStorageStore, MemoryPluginStorageStore, type PluginStorageStore } from "./plugin-storage-store.js";
import { normalizeAssistantResult, PluginAssistantCapabilityError, validateAssistantCapability, validateAssistantInput, type PluginAssistantCapability, type PluginAssistantCapabilityHandle, type PluginAssistantCapabilityRegistration } from "./plugin-sdk-assistant.js";
import { isValidOverviewActionId, type PluginOverview } from "./plugin-sdk-overview.js";
import type { PluginStateRecord, PluginStateStore } from "./plugin-state.js";
import { classifyPluginError, isCompanionPresenterUnavailableError, truncatePluginConsoleMessage } from "./plugin-diagnostics.js";
import { normalizeNetHeaders, safeHttpFetch, safeHttpStream, validateNetOptions } from "./plugin-sdk-network.js";

export type { PluginStorageStore };
export { JsonPluginStorageStore, MemoryPluginStorageStore };
export type {
  PluginAiRequest,
  PluginAiResult,
  PluginBubbleAction,
  PluginBubbleCallbacks,
  PluginBubbleDescriptor,
  PluginBubbleDismissReason,
  PluginBubbleHostHandle,
  PluginBubbleHud,
  PluginBubbleHudItem,
  PluginBubbleIndicator,
  PluginBubbleInput,
  PluginCommand,
  PluginCommandForm,
  PluginCommandFormField,
  PluginCommandIcon,
  PluginDeliveryDescriptor,
  PluginDeliveryDismissReason,
  PluginDeliveryHostHandle,
  PluginHostCapabilities,
  PluginIconAssetRef,
  PluginLogLevel,
  PluginMenuItem,
  PluginOauthTokens,
  PluginPanelHostHandle,
  PluginPetState,
  PluginPickedFileHost,
  PluginRuntimeLogger,
  PluginRuntimePublicState,
  PluginSessionHostHandle,
  PluginStatus,
} from "./plugin-sdk-types.js";

export type PluginSdkApi = Omit<ReturnType<PluginSdkBridge["createApi"]>, "__logger" | "__recordLog">;

// ---------------------------------------------------------------------------
// Quotas
// ---------------------------------------------------------------------------

const quotas = pluginSdkQuotas;

// ---------------------------------------------------------------------------
// Per-plugin runtime state
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// The bridge
// ---------------------------------------------------------------------------

let nextOpaqueId = 0;
function opaqueId(prefix: string): string { return `${prefix}-${++nextOpaqueId}-${Math.random().toString(36).slice(2, 8)}`; }

type PendingNetworkRequest = { readonly controller: AbortController; readonly promise: Promise<unknown> };
const PLUGIN_INACTIVE_ERROR = "Plugin is no longer active.";

const maxPluginLogEntries = 200;
const maxLocalPluginLogChars = 2_000;

export class PluginSdkBridge {
  readonly #stateStore: PluginStateStore;
  readonly #scheduler: PluginRuntimeScheduler;
  readonly #storage: PluginStorageStore;
  readonly #onError: (id: string, reason: string) => void;
  readonly #onOverviewChanged?: (id: string) => void;
  readonly #logger: PluginRuntimeLogger;
  readonly #capabilities: PluginHostCapabilities & { presentations: PluginPresentationProvider };
  readonly #states = new Map<string, PluginRuntimeState>();
  readonly #logs = new Map<string, PluginLogEntry[]>();
  #nextLogSeq = 1;
  readonly #apiGenerations = new Map<string, number>();
  readonly #assistantHandles = new WeakMap<object, { readonly pluginId: string; readonly registration: PluginAssistantCapabilityRegistration; readonly generation: number }>();
  readonly #assistantHandleByRegistration = new WeakMap<object, PluginAssistantCapabilityHandle>();
  readonly #busTopics = new Map<string, Set<PluginBusTopicEntry>>();
  readonly #networkRequests = new Map<string, Map<number, Set<PendingNetworkRequest>>>();

  constructor(options: { stateStore: PluginStateStore; petApi: PluginPetApi; scheduler: PluginRuntimeScheduler; storage?: PluginStorageStore; onError?: (id: string, reason: string) => void; onOverviewChanged?: (id: string) => void; logger?: PluginRuntimeLogger; capabilities?: PluginHostCapabilities }) {
    this.#stateStore = options.stateStore;
    this.#scheduler = options.scheduler;
    this.#storage = options.storage ?? new MemoryPluginStorageStore();
    this.#onError = (id, reason) => { const state = this.#pluginState(id); state.lastError = reason; (options.onError ?? (() => undefined))(id, reason); };
    this.#onOverviewChanged = options.onOverviewChanged;
    this.#logger = options.logger ?? (() => undefined);
    const capabilities = options.capabilities ?? createDefaultPluginHostCapabilities(options.petApi);
    this.#capabilities = {
      ...capabilities,
      presentations: capabilities.presentations ?? { resolve: () => null, resolveIdentity: () => null, list: () => [], onChange: () => () => undefined, invalidateOwner: () => undefined },
    };
  }

  createApi(record: PluginStateRecord, manifest: OpenPetsJavascriptPluginManifest) {
    const declared = new Set<string>(manifest.permissions);
    const approved = new Set(record.approvedPermissions.filter((permission) => declared.has(permission)));
    const state = this.#pluginState(record.id);
    const caps = this.#capabilities;
    const pluginId = record.id;
    const apiGeneration = this.#apiGenerations.get(pluginId) ?? 0;
    const requireActive = () => { if ((this.#apiGenerations.get(pluginId) ?? 0) !== apiGeneration) throw new Error(PLUGIN_INACTIVE_ERROR); };
    const requirePermission = (permission: PluginPermission) => { requireActive(); if (!approved.has(permission)) throw new Error(`Plugin permission is not approved: ${permission}`); };
    const isCurrentGeneration = () => (this.#apiGenerations.get(pluginId) ?? 0) === apiGeneration;
    const trackNetworkRequest = <T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T> => {
      requireActive();
      const controller = new AbortController();
      const operationPromise = Promise.resolve().then(() => operation(controller.signal));
      const cleanupPromise = operationPromise.finally(() => {
        const generations = this.#networkRequests.get(pluginId);
        const requests = generations?.get(apiGeneration);
        requests?.delete(pending);
        if (requests?.size === 0) generations?.delete(apiGeneration);
        if (generations?.size === 0) this.#networkRequests.delete(pluginId);
      });
      const pending: PendingNetworkRequest = {
        controller,
        promise: cleanupPromise,
      };
      let generations = this.#networkRequests.get(pluginId);
      if (!generations) {
        generations = new Map();
        this.#networkRequests.set(pluginId, generations);
      }
      let requests = generations.get(apiGeneration);
      if (!requests) {
        requests = new Set();
        generations.set(apiGeneration, requests);
      }
      requests.add(pending);
      return cleanupPromise.then(
        (value) => {
          if (!isCurrentGeneration()) throw new Error(PLUGIN_INACTIVE_ERROR);
          return value;
        },
        (error: unknown) => { throw error; },
      );
    };
    const handleBackgroundCallbackError = (error: unknown, kind: "schedule" | "callback"): void => {
      if (!isCurrentGeneration()) {
        return;
      }
      if (isCompanionPresenterUnavailableError(error)) {
        const reason = safeError(error);
        this.recordLog(pluginId, "warn", "runtime", `Skipped ${kind}: ${reason}`, record.source === "local");
        this.#logger("debug", "plugin background callback skipped without visible companion presenter", {
          pluginId,
          kind,
          reason,
        });
        return;
      }
      this.#onError(pluginId, safeError(error));
    };
    const runScheduled = async (callback: () => unknown) => {
      try {
        requireActive();
        await callback();
      } catch (error) {
        handleBackgroundCallbackError(error, "schedule");
      }
    };
    const getConfig = () => ({ ...(this.#stateStore.getRecord(pluginId)?.config ?? {}) }) as PluginConfig;
    const guardCallback = <A extends unknown[]>(fn: (...args: A) => unknown): ((...args: A) => void) => (...args) => {
      void Promise.resolve()
        .then(() => {
          requireActive();
          return fn(...args);
        })
        .catch((error: unknown) => {
          handleBackgroundCallbackError(error, "callback");
        });
    };

    const setSchedule = (id: string, spec: ScheduleSpec, callback: () => unknown) => {
      requirePermission("schedule");
      const scheduleId = String(id);
      if (!scheduleIdPattern.test(scheduleId)) throw new Error("Invalid plugin schedule id.");
      check(state.schedules.size < quotas.schedules || state.schedules.has(scheduleId), "Plugin schedule quota exceeded.");
      state.schedules.get(scheduleId)?.handle.cancel();
      const arm = () => {
        const delay = nextScheduleDelayMs(spec);
        if (delay === null) { state.schedules.delete(scheduleId); return; }
        const handle = this.#scheduler.setTimeout(() => {
          const current = state.schedules.get(scheduleId);
          if (!current || current.handle !== handle) return;
          void runScheduled(callback).finally(() => {
            const live = state.schedules.get(scheduleId);
            if (!live || live.handle !== handle) return;
            if (spec.type === "once" || spec.type === "at") state.schedules.delete(scheduleId);
            else arm();
          });
        }, delay);
        state.schedules.set(scheduleId, { spec, callback, handle, nextRunMs: Date.now() + delay });
      };
      arm();
    };

    const resolveAssetRef = (ref: unknown, kinds: readonly PluginAssetKind[]): { kind: PluginAssetKind; name: string; path: string } => {
      if (!isRecord(ref) || typeof ref.name !== "string") throw new Error("Invalid plugin asset reference.");
      const kindMap: Record<string, PluginAssetKind> = { icon: "icons", image: "images", svg: "svgs", sprite: "sprites", sound: "sounds" };
      const kind = kindMap[String(ref.kind)];
      if (!kind || !kinds.includes(kind)) throw new Error("Invalid plugin asset reference kind.");
      return { kind, name: ref.name, path: resolveDeclaredAssetPath(manifest, record.installPath, kind, ref.name) };
    };

    const validateBubbleSpec = createBubbleSpecValidator({
      requirePermission,
      dynamicSpeechAllowed: () => caps.settings.dynamicSpeechAllowed(),
      resolveAssetRef,
    });

    const audio = createPluginAudioApi({ pluginId, owner: { pluginId, generation: apiGeneration }, state, capabilities: caps, requirePermission, audioPerMinute: quotas.audioPerMinute, resolveAssetRef });
    const ui = createPluginUiApi({
      pluginId,
      manifest,
      installPath: record.installPath,
      state,
      capabilities: caps,
      audio,
      requireActive,
      requirePermission,
      onOverviewChanged: () => {
        if (isCurrentGeneration()) {
          this.#onOverviewChanged?.(pluginId);
        }
      },
      guardCallback,
      validateBubbleSpec,
      validatePetHandleId,
      resolveAssetRef,
      allowedNetworkHosts: () => allowedNetworkHosts(record, manifest),
      resolvePanelPath: (name) => resolveDeclaredPanelPath(manifest, record.installPath, name),
      normalizeJson,
      validateMenuItems,
      validateSayMessage,
      safeError,
      logger: this.#logger,
      onError: (reason) => this.#onError(pluginId, reason),
      quotas,
    });
    const storage = createPluginStorageApi({ pluginId, state, storage: this.#storage, requireActive, requirePermission, guardCallback, validateStorageKey, onError: (reason) => this.#onError(pluginId, reason), safeError, storageSubscriptionsQuota: quotas.storageSubscriptions });
    const config = createPluginConfigApi({ state, getConfig, requireActive });
    const events = createPluginEventsApi({ state, capabilities: caps, requireActive, requirePermission, guardCallback, allowedEventNames, eventSubscriptionsQuota: quotas.eventSubscriptions });
    const bus = createPluginBusApi({ pluginId, state, topics: this.#busTopics, requireActive, requirePermission, guardCallback, normalizeJson, busPerMinute: quotas.busPerMinute, busPayloadBytes: quotas.busPayloadBytes, busSubscriptionsQuota: quotas.busSubscriptions });
    const guardStreamCallback = (handler: (chunk: string) => unknown) => async (chunk: string): Promise<void> => {
      try {
        requireActive();
        await handler(chunk);
      } catch (error) {
        try {
          if (isCurrentGeneration()) this.#onError(pluginId, safeError(error));
        } finally {
          throw error;
        }
      }
    };

    const owner = { pluginId, generation: apiGeneration };
    const companion = createPluginCompanionApi({ provider: caps.presentations, owner, requireActive, isCurrentGeneration });
    let lastDefaultMotionId: string | null = null;
    const petNamespace = (petHandleId: string) => {
      const explicit = petHandleId === "default" ? null : petHandleId;
      const targetId = () => {
        const target = companion.target(explicit);
        if (!target) throw new Error("No available companion presenter.");
        return target.companionId;
      };
      const identityId = () => {
        const id = caps.presentations.resolveIdentity(pluginId, explicit);
        if (!id) throw new Error("Companion is not available.");
        return id;
      };
      const motionId = () => {
        const id = targetId();
        if (explicit === null) lastDefaultMotionId = id;
        return id;
      };
      const releaseId = () => {
        if (explicit !== null) return identityId();
        if (!lastDefaultMotionId) throw new Error("No admitted companion movement to release.");
        return lastDefaultMotionId;
      };
      return {
        speak: (spec: unknown) => ui.showBubble(petHandleId, spec),
        capabilities: () => companion.capabilities(explicit),
        perform: (action: unknown, options: unknown) => { requirePermission("pet:reaction"); return companion.perform(explicit, action, options); },
        holdState: (value: unknown) => { requirePermission("pet:reaction"); return companion.holdState(explicit, value); },
        setScale: async (scale: unknown) => { requirePermission("pet:animate"); const value = Number(scale); check(Number.isFinite(value) && value >= 0.5 && value <= 2, "Pet scale must be between 0.5 and 2."); await caps.pets.setScale(targetId(), value); },
        cancelMove: async () => { requirePermission("pet:move"); await caps.pets.cancelMove(releaseId(), owner); },
        moveBy: async (options: unknown) => { requirePermission("pet:move"); const id = motionId(); tickPetActionQuota(state, caps, id); await caps.pets.moveBy(id, validateMoveBy(options), owner); },
        wander: async (options: unknown) => { requirePermission("pet:move"); const id = motionId(); tickPetActionQuota(state, caps, id); await caps.pets.wander(id, validateWander(options), owner); },
        moveToHome: async () => { requirePermission("pet:move"); const id = motionId(); tickPetActionQuota(state, caps, id); await caps.pets.moveToHome(id, owner); },
        moveTo: async (point: unknown, opts: unknown) => { requirePermission("pet:move"); const id = motionId(); tickPetActionQuota(state, caps, id); await caps.pets.moveTo(id, validatePoint(point), validateMoveToOptions(opts), owner); },
        setAutomaticMovement: async (enabled: unknown) => { requirePermission("pet:move"); if (typeof enabled !== "boolean") throw new Error("Automatic movement state must be a boolean."); await caps.pets.setAutomaticMovement(enabled ? motionId() : releaseId(), owner, enabled); },
        followCursor: async (opts: unknown) => {
          requirePermission("pet:move");
          const options = isRecord(opts) ? opts : { enabled: true };
          const lag = options.lag === undefined ? undefined : Number(options.lag);
          if (lag !== undefined) {
            check(Number.isFinite(lag) && lag >= 0 && lag <= 1, "followCursor lag must be 0..1.");
          }
          const enabled = options.enabled !== false;
          await caps.pets.followCursor(enabled ? motionId() : releaseId(), { enabled, lag }, owner);
        },
        physics: async (opts: unknown) => {
          requirePermission("pet:move");
          const options = isRecord(opts) ? opts : {};
          const bounce = options.bounce === undefined ? undefined : Number(options.bounce);
          if (bounce !== undefined) {
            check(Number.isFinite(bounce) && bounce >= 0 && bounce <= 1, "physics bounce must be 0..1.");
          }
          const gravity = options.gravity === true;
          const settings = { gravity, bounce, climbEdges: options.climbEdges === true };
          await caps.pets.physics(gravity ? motionId() : releaseId(), settings, owner);
        },
        onTick: (handler: (dtMs: number) => void) => {
          requirePermission("events");
          check(state.tickSubscriptions.size < quotas.eventSubscriptions, "Plugin tick subscription quota exceeded.");
          const subId = opaqueId("tick");
          state.tickSubscriptions.set(subId, caps.pets.onTick(targetId(), guardCallback(handler)));
          return { subscriptionId: subId };
        },
        offTick: (subscriptionId: unknown) => { requireActive(); const dispose = state.tickSubscriptions.get(String(subscriptionId)); dispose?.(); state.tickSubscriptions.delete(String(subscriptionId)); },
        getState: async () => { requirePermission("pets:read"); const { position, bounds, visible, dragging } = await caps.pets.getState(identityId()); return { position, bounds, visible, dragging }; },
        show: async () => { requirePermission("pets:manage"); await caps.pets.show(identityId()); },
        hide: async () => { requirePermission("pets:manage"); await caps.pets.hide(identityId()); },
      };
    };

    return {
      __logger: this.#logger,
      pet: petNamespace("default"),
      pets: {
        list: async () => { requirePermission("pets:read"); return caps.presentations.list(); },
        forPet: (petHandleId: unknown) => {
          if (petHandleId === null) return petNamespace("default");
          const id = validatePetHandleId(petHandleId);
          if (id === "default") throw new Error("An explicit companion identity is required.");
          return petNamespace(id);
        },
        stateUpdate: (token: unknown, value: unknown) => companion.update(token, value),
        stateRelease: (token: unknown) => companion.release(token),
        onChange: (handler: (pets: PluginCompanionInfo[]) => void) => {
          requirePermission("pets:read");
          check(state.eventSubscriptions.size < quotas.eventSubscriptions, "Plugin event subscription quota exceeded.");
          const subId = opaqueId("petschange");
          state.eventSubscriptions.set(subId, caps.presentations.onChange(guardCallback(handler)));
          return { subscriptionId: subId };
        },
        offChange: (subscriptionId: unknown) => { requireActive(); state.eventSubscriptions.get(String(subscriptionId))?.(); state.eventSubscriptions.delete(String(subscriptionId)); },
      },
      ui: ui.api,
      audio,
      events,
      assets: {
        resolve: (kind: unknown, name: unknown) => {
          requireActive();
          const kindMap: Record<string, PluginAssetKind> = { icon: "icons", image: "images", svg: "svgs", sprite: "sprites", sound: "sounds" };
          const mapped = kindMap[String(kind)];
          if (!mapped) throw new Error("Invalid plugin asset kind.");
          resolveDeclaredAssetPath(manifest, record.installPath, mapped, String(name));
          return { kind: String(kind), name: String(name) };
        },
      },
      bus,
      schedule: {
        once: (id: string, delayMs: number, callback: () => unknown) => { const delay = Number(delayMs); check(Number.isFinite(delay) && delay >= 1, "Invalid plugin schedule delay."); setSchedule(id, { type: "once", delayMs: delay }, callback); },
        every: (id: string, intervalMs: number, callback: () => unknown) => { const interval = Number(intervalMs); check(Number.isFinite(interval) && interval >= 10 * 60_000, "Invalid plugin schedule delay."); setSchedule(id, { type: "every", intervalMs: interval }, callback); },
        daily: (id: string, spec: string | { time: string; days?: number[] }, callback: () => unknown) => { setSchedule(id, { type: "daily", daily: parseDaily(spec) }, callback); },
        cron: (id: string, expr: unknown, callback: () => unknown) => { const expression = String(expr); parseCronExpression(expression); setSchedule(id, { type: "cron", expr: expression }, callback); },
        at: (id: string, isoTimestamp: unknown, callback: () => unknown) => { const timestamp = Date.parse(String(isoTimestamp)); check(Number.isFinite(timestamp), "Invalid schedule timestamp."); setSchedule(id, { type: "at", timestamp }, callback); },
        list: () => { requireActive(); return [...state.schedules.entries()].map(([id, slot]) => ({ id, nextRunMs: slot.nextRunMs })); },
        cancel: (id: string) => { requireActive(); state.schedules.get(String(id))?.handle.cancel(); state.schedules.delete(String(id)); },
        cancelAll: () => { requireActive(); for (const slot of state.schedules.values()) slot.handle.cancel(); state.schedules.clear(); },
      },
      storage,
      config,
      net: {
        fetch: async (url: string, options?: unknown) => {
          requirePermission("network");
          state.httpWindow.tick(quotas.httpPerMinute, "HTTP");
          const opts = validateNetOptions(options, { allowWrite: approved.has("network:write"), requestBodyBytes: quotas.httpRequestBodyBytes });
          const allowLocal = approved.has("network:local");
          return trackNetworkRequest((lifecycleSignal) => safeHttpFetch(String(url), opts, allowedNetworkHosts(record, manifest), allowLocal, { logger: this.#logger, pluginId, route: "net.fetch" }, { responseBytes: quotas.httpResponseBytes, streamResponseBytes: quotas.streamResponseBytes }, lifecycleSignal));
        },
        stream: async (url: string, options: unknown, onChunk: (chunk: string) => void) => {
          requirePermission("network");
          state.httpWindow.tick(quotas.httpPerMinute, "HTTP");
          const opts = validateNetOptions(options, { allowWrite: approved.has("network:write"), requestBodyBytes: quotas.httpRequestBodyBytes });
          const allowLocal = approved.has("network:local");
          return trackNetworkRequest((lifecycleSignal) => safeHttpStream(String(url), opts, allowedNetworkHosts(record, manifest), guardStreamCallback(onChunk), allowLocal, { logger: this.#logger, pluginId, route: "net.stream" }, { responseBytes: quotas.httpResponseBytes, streamResponseBytes: quotas.streamResponseBytes }, lifecycleSignal));
        },
      },
      notify: {
        notify: async (spec: unknown) => {
          requirePermission("notify");
          state.notifyWindow.tick(quotas.notifyPerMinute, "notification");
          if (!isRecord(spec)) throw new Error("Invalid notification spec.");
          const title = validateSayMessage(String(spec.title ?? ""));
          const body = spec.body === undefined ? undefined : validateSayMessage(String(spec.body));
          await caps.notify({ title, body, sound: spec.sound === true && caps.settings.audioAllowed() && !caps.settings.inQuietHours() });
        },
      },
      ai: {
        available: async () => { requirePermission("ai"); return caps.ai.available(); },
        complete: async (req: unknown) => { requirePermission("ai"); state.aiWindow.tick(quotas.aiPerMinute, "AI"); return caps.ai.complete(validateAiRequest(req)); },
        stream: async (req: unknown, onToken: (chunk: string) => void) => { requirePermission("ai"); state.aiWindow.tick(quotas.aiPerMinute, "AI"); return caps.ai.stream(validateAiRequest(req), guardCallback(onToken)); },
      },
      secrets: {
        get: async (key: unknown) => { requirePermission("secrets"); return caps.secrets.get(pluginId, validateStorageKey(String(key))); },
        set: async (key: unknown, value: unknown) => {
          requirePermission("secrets");
          const text = String(value);
          check(Buffer.byteLength(text) <= quotas.secretBytes, "Plugin secret is too large.");
          await caps.secrets.set(pluginId, validateStorageKey(String(key)), text);
        },
        delete: async (key: unknown) => { requirePermission("secrets"); await caps.secrets.delete(pluginId, validateStorageKey(String(key))); },
        has: async (key: unknown) => { requirePermission("secrets"); return caps.secrets.has(pluginId, validateStorageKey(String(key))); },
      },
      voice: {
        speak: async (text: unknown, opts?: unknown) => {
          requirePermission("voice:speak");
          state.voiceWindow.tick(quotas.voicePerMinute, "voice");
          check(caps.settings.voiceAllowed(), "Plugin voice is disabled in settings.");
          check(!caps.settings.inQuietHours(), "Quiet hours are active.");
          const speech = String(text).trim();
          check(speech.length >= 1 && speech.length <= 500 && !/[\0-\x08\x0B\x0C\x0E-\x1F]/.test(speech), "Invalid voice text.");
          const options = isRecord(opts) ? opts : {};
          const rate = options.rate === undefined ? undefined : clampNumber(Number(options.rate), 0.5, 2);
          const voice = options.voice === undefined ? undefined : String(options.voice).slice(0, 80);
          await caps.voice.speak(owner, speech, { voice, rate });
        },
        listen: async (opts?: unknown) => {
          requirePermission("voice:listen");
          state.voiceWindow.tick(quotas.voicePerMinute, "voice");
          check(caps.settings.listenAllowed(), "Microphone access for plugins is disabled in settings.");
          const options = isRecord(opts) ? opts : {};
          const timeoutMs = options.timeoutMs === undefined ? 10_000 : clampNumber(Number(options.timeoutMs), 1_000, 30_000);
          return caps.voice.listen({ timeoutMs, pluginId });
        },
      },
      auth: {
        oauth: async (config: unknown) => {
          requirePermission("auth");
          const validated = validateOauthConfig(config, (provider) => allowedAuthScopes(record, manifest, provider));
          return caps.auth.oauth(pluginId, validated);
        },
        refresh: async (provider: unknown) => {
          requirePermission("auth");
          const normalizedProvider = validateProviderName(provider);
          const allowed = isSupportedOauthProvider(normalizedProvider)
            ? allowedAuthScopes(record, manifest, normalizedProvider)
            : new Set<string>();
          return caps.auth.refresh(pluginId, normalizedProvider, allowed);
        },
        signOut: async (provider: unknown) => { requirePermission("auth"); await caps.auth.signOut(pluginId, validateProviderName(provider)); },
      },
      files: {
        pick: async (opts?: unknown) => {
          requirePermission("files");
          const options = isRecord(opts) ? opts : {};
          const accept = options.accept === undefined ? undefined : (Array.isArray(options.accept) ? options.accept.slice(0, 16).map((ext) => String(ext).slice(0, 16)) : undefined);
          const picked = await caps.files.pick({ accept, multiple: options.multiple === true });
          for (const file of picked) state.pickedFiles.add(file.fileId);
          return picked;
        },
        read: async (fileId: unknown, encoding: unknown) => {
          // Picked files need `files`; user-dropped files are readable with `pet:drop` alone.
          if (!approved.has("files") && !approved.has("pet:drop")) throw new Error("Plugin permission is not approved: files");
          check(state.pickedFiles.has(String(fileId)), "Plugin file handle is invalid.");
          check(encoding === "text" || encoding === "bytes", "Invalid file read encoding.");
          return caps.files.read(String(fileId), encoding as "text" | "bytes");
        },
        save: async (opts: unknown) => {
          requirePermission("files");
          if (!isRecord(opts) || typeof opts.suggestedName !== "string") throw new Error("Invalid file save spec.");
          const suggestedName = opts.suggestedName.replace(/[/\\\0]/g, "").slice(0, 120);
          check(suggestedName.length > 0, "Invalid suggested file name.");
          const data = typeof opts.data === "string" ? opts.data : opts.data instanceof Uint8Array ? opts.data : undefined;
          if (data === undefined) throw new Error("File save data must be a string or bytes.");
          check((typeof data === "string" ? Buffer.byteLength(data) : data.byteLength) <= 16 * 1024 * 1024, "File save data is too large.");
          await caps.files.save({ suggestedName, data });
        },
      },
      system: {
        info: async () => caps.system.info(),
        metrics: async () => { requirePermission("system:metrics"); return caps.system.metrics(); },
        openExternal: async (url: unknown) => {
          requirePermission("system:openExternal");
          const parsed = new URL(String(url));
          check(parsed.protocol === "https:", "openExternal requires an HTTPS URL.");
          check(!parsed.username && !parsed.password, "openExternal URLs must not carry credentials.");
          await caps.system.openExternal(parsed.toString());
        },
        readClipboardText: async () => {
          requirePermission("clipboard");
          check(state.userCommandDepth > 0, "Clipboard reads are only allowed inside a user-invoked command.");
          return caps.system.readClipboardText();
        },
        writeClipboardText: async (text: unknown) => { requirePermission("clipboard"); await caps.system.writeClipboardText(String(text).slice(0, 64 * 1024)); },
      },
      commands: {
        register: (command: PluginCommand, handler: (values?: Record<string, unknown>) => unknown) => { requirePermission("commands"); const meta = validateCommand(command, (ref) => resolveAssetRef(ref, ["icons"])); check(state.commands.size < quotas.commands || state.commands.has(meta.id), "Plugin command quota exceeded."); state.commands.set(meta.id, { meta, handler }); },
        unregister: (id: string) => { requirePermission("commands"); state.commands.delete(String(id)); },
      },
      status: { set: (status: PluginStatus | string) => { requirePermission("status"); state.status = validateStatus(status); }, clear: () => { requirePermission("status"); state.status = undefined; } },
      assistant: {
        registerCapability: (capability: OpenPetsAssistantCapability, handler: OpenPetsAssistantCapabilityHandler) => {
          requireActive();
          if (typeof handler !== "function") throw new Error("Invalid assistant capability handler.");
          const validated = validateAssistantCapability(capability);
          const existing = state.assistantCapabilities.get(validated.capability.id);
          check(state.assistantCapabilities.size < quotas.assistantCapabilities || existing !== undefined, "Plugin assistant capability quota exceeded.");
          const registration: PluginAssistantCapabilityRegistration = {
            capability: validated.capability,
            schema: validated.schema,
            handler: handler as PluginAssistantCapabilityRegistration["handler"],
            generation: apiGeneration,
          };
          state.assistantCapabilities.set(validated.capability.id, registration);
          this.#logger("debug", "plugin assistant capability registered", {
            pluginId: manifest.id,
            capabilityId: validated.capability.id,
          });
        },
        unregisterCapability: (id: string) => {
          requireActive();
          const capabilityId = String(id);
          const registration = state.assistantCapabilities.get(capabilityId);
          if (registration?.generation === apiGeneration) {
            state.assistantCapabilities.delete(capabilityId);
          }
        },
      },
      http: { fetch: async (url: string, options?: unknown) => { requirePermission("network"); state.httpWindow.tick(quotas.httpPerMinute, "HTTP"); const opts = isRecord(options) ? options : {}; check(opts.method === undefined || String(opts.method).toUpperCase() === "GET", "Plugin HTTP fetch only supports GET."); return trackNetworkRequest((lifecycleSignal) => safeHttpFetch(String(url), { method: "GET", headers: normalizeNetHeaders(opts.headers), timeoutMs: opts.timeoutMs === undefined ? undefined : Number(opts.timeoutMs) }, allowedNetworkHosts(record, manifest), false, { logger: this.#logger, pluginId, route: "http.fetch" }, { responseBytes: quotas.httpResponseBytes, streamResponseBytes: quotas.streamResponseBytes }, lifecycleSignal)); } },
      log: Object.fromEntries((["debug", "info", "warn", "error"] as PluginLogLevel[]).map((level) => [level, (...args: unknown[]) => {
        requireActive();
        state.logWindow.tick(quotas.logsPerMinute, "log");
        const formatted = formatPluginLogArgs(args, record.source === "local");
        this.recordLog(manifest.id, level, "sdk", formatted, record.source === "local");
        this.#logger(level, "plugin log", { pluginId: manifest.id, reason: formatted });
      }])) as Record<PluginLogLevel, (...args: unknown[]) => void>,
      __recordLog: (level: PluginLogLevel, source: "console" | "runtime", message: string) => {
        this.recordLog(manifest.id, level, source, message, record.source === "local");
      },
      t: makePluginT(manifest.id),
      get locale(): string { return getActiveLocaleLang(); },
    };
  }

  recordLog(id: string, level: PluginLogLevel, source: "sdk" | "console" | "runtime", rawMessage: string, isLocal = false): void {
    const message = isLocal
      ? String(rawMessage ?? "").replace(/[\0-\x08\x0B\x0C\x0E-\x1F]/g, " ").slice(0, maxLocalPluginLogChars)
      : truncatePluginConsoleMessage(rawMessage);
    if (!message) return;
    let bucket = this.#logs.get(id);
    if (!bucket) {
      bucket = [];
      this.#logs.set(id, bucket);
    }
    bucket.push({
      seq: this.#nextLogSeq++,
      timestamp: Date.now(),
      level,
      source,
      message,
    });
    if (bucket.length > maxPluginLogEntries) {
      bucket.splice(0, bucket.length - maxPluginLogEntries);
    }
  }

  getLogs(id: string, options: { readonly sinceSeq?: number; readonly limit?: number } = {}): readonly PluginLogEntry[] {
    const bucket = this.#logs.get(id) ?? [];
    const sinceSeq = typeof options.sinceSeq === "number" && Number.isFinite(options.sinceSeq) ? options.sinceSeq : 0;
    const filtered = sinceSeq > 0 ? bucket.filter((entry) => entry.seq > sinceSeq) : bucket;
    const limit = typeof options.limit === "number" && Number.isFinite(options.limit) && options.limit > 0
      ? Math.min(Math.floor(options.limit), maxPluginLogEntries)
      : maxPluginLogEntries;
    return filtered.slice(-limit);
  }

  clearLogs(id: string): void {
    this.#logs.delete(id);
  }

  getPublicState(id: string): PluginRuntimePublicState {
    const state = this.#pluginState(id);
    return { commands: [...state.commands.values()].map((entry) => entry.meta), status: state.status, menuItems: state.menuItems.length > 0 ? [...state.menuItems] : undefined };
  }

  getOverview(id: string): PluginOverview | null {
    return this.#pluginState(id).overview ?? null;
  }

  getInspectorState(id: string): PluginInspectorState {
    const state = this.#pluginState(id);
    return {
      schedules: [...state.schedules.entries()].map(([scheduleId, slot]) => ({ id: scheduleId, type: slot.spec.type, nextRunMs: slot.nextRunMs })),
      commands: [...state.commands.values()].map((entry) => entry.meta),
      assistantCapabilities: [...state.assistantCapabilities.values()].map((entry) => ({
        id: entry.capability.id,
        ...(entry.capability.label ? { label: entry.capability.label } : {}),
        description: entry.capability.description,
      })),
      menuItems: [...state.menuItems],
      status: state.status,
      activeBubbles: countActiveBubbles(state),
      activePanels: state.panels.size,
      eventSubscriptions: state.eventSubscriptions.size + state.busSubscriptions.size + state.tickSubscriptions.size,
      lastError: state.lastError,
      quotaCounters: { petActions: state.petWindow.count, logs: state.logWindow.count, http: state.httpWindow.count, bus: state.busWindow.count, audio: state.audioWindow.count, notify: state.notifyWindow.count, toast: state.toastWindow.count, ai: state.aiWindow.count, voice: state.voiceWindow.count },
      logs: this.getLogs(id),
    };
  }

  getAssistantCapabilities(id: string, expectedGeneration?: number): readonly PluginAssistantCapability[] {
    const currentGeneration = this.#apiGenerations.get(id) ?? 0;
    if (expectedGeneration !== undefined && currentGeneration !== expectedGeneration) return [];
    const state = this.#pluginState(id);
    return [...state.assistantCapabilities.values()]
      .filter((registration) => registration.generation === currentGeneration)
      .map((registration) => {
        let handle = this.#assistantHandleByRegistration.get(registration);
        if (!handle) {
          handle = Object.freeze({}) as PluginAssistantCapabilityHandle;
          this.#assistantHandleByRegistration.set(registration, handle);
          this.#assistantHandles.set(handle, { pluginId: id, registration, generation: currentGeneration });
        }
        return { pluginId: id, capability: registration.capability, handle };
      });
  }

  async executeAssistantCapability(handle: PluginAssistantCapabilityHandle, input: unknown): Promise<Record<string, unknown>> {
    const info = this.#assistantHandles.get(handle as object);
    if (!info) throw new PluginAssistantCapabilityError("handle", "invalid_handle", "Assistant capability handle is invalid.");

    const { pluginId, registration, generation } = info;
    this.#assertAssistantRegistration(pluginId, registration, generation);

    let normalizedInput: Record<string, unknown>;
    try {
      normalizedInput = validateAssistantInput(registration.schema, input);
    } catch (error) {
      this.#logger("warn", "plugin assistant capability input rejected", {
        pluginId,
        capabilityId: registration.capability.id,
        reason: safeError(error),
      });
      if (error instanceof PluginAssistantCapabilityError) throw error;
      throw new PluginAssistantCapabilityError("input", "invalid_input", error instanceof Error ? error.message : "Assistant capability input is invalid.", { cause: error });
    }

    this.#assertAssistantRegistration(pluginId, registration, generation);
    let result: unknown;
    try {
      result = await withTimeout(
        Promise.resolve().then(() => {
          this.#assertAssistantRegistration(pluginId, registration, generation);
          return registration.handler(normalizedInput);
        }),
        quotas.assistantExecutionTimeoutMs,
        "Plugin assistant capability timed out.",
        () => new AssistantCapabilityTimeoutError("Plugin assistant capability timed out."),
      );
    } catch (error) {
      const code = error instanceof AssistantCapabilityTimeoutError ? "timeout" : "handler_failed";
      this.#logger("warn", "plugin assistant capability failed", {
        pluginId,
        capabilityId: registration.capability.id,
        code,
        reason: safeError(error),
      });
      if (error instanceof PluginAssistantCapabilityError) throw error;
      throw new PluginAssistantCapabilityError("handler", code, error instanceof Error ? error.message : "Assistant capability handler failed.", { cause: error });
    }

    this.#assertAssistantRegistration(pluginId, registration, generation);
    try {
      const normalizedResult = normalizeAssistantResult(result);
      this.#assertAssistantRegistration(pluginId, registration, generation);
      return normalizedResult;
    } catch (error) {
      this.#logger("warn", "plugin assistant capability result rejected", {
        pluginId,
        capabilityId: registration.capability.id,
        reason: safeError(error),
      });
      if (error instanceof PluginAssistantCapabilityError) throw error;
      throw new PluginAssistantCapabilityError("result", "invalid_result", error instanceof Error ? error.message : "Assistant capability result is invalid.", { cause: error });
    }
  }

  #assertAssistantRegistration(id: string, registration: PluginAssistantCapabilityRegistration, expectedGeneration: number): void {
    const currentGeneration = this.#apiGenerations.get(id) ?? 0;
    const record = this.#stateStore.getRecord(id);
    if (!record || !record.enabled || record.catalogDisabled || record.brokenReason) throw new PluginAssistantCapabilityError("lifecycle", "inactive_plugin", "Plugin is no longer active.");
    if (currentGeneration !== expectedGeneration) throw new PluginAssistantCapabilityError("lifecycle", "stale_generation", "Plugin is no longer active.");
    const current = this.#pluginState(id).assistantCapabilities.get(registration.capability.id);
    if (registration.generation !== currentGeneration || current !== registration) throw new PluginAssistantCapabilityError("lifecycle", "stale_generation", "Plugin is no longer active.");
  }

  async executeCommand(id: string, commandId: string, args?: Record<string, unknown>, timeoutMs = 5_000): Promise<void> {
    const state = this.#pluginState(id);
    const command = state.commands.get(commandId);
    if (!command) {
      const registeredCommandIds = [...state.commands.keys()];
      const available = registeredCommandIds.length > 0 ? ` Registered command IDs: ${registeredCommandIds.join(", ")}.` : "";
      throw new Error(`Plugin command "${commandId}" is not registered for plugin "${id}".${available}`);
    }
    const values = command.meta.form ? validateCommandFormValues(command.meta.form, args) : undefined;
    state.userCommandDepth += 1;
    const release = () => { setTimeout(() => { state.userCommandDepth = Math.max(0, state.userCommandDepth - 1); }, 2_000).unref?.(); };
    try { await withTimeout(Promise.resolve().then(() => command.handler(values)), command.meta.timeoutMs ?? timeoutMs); } catch (error) { this.#logger("warn", "plugin callback failed", { pluginId: id, commandId, reason: safeError(error), errorCode: classifyPluginError(error) }); throw error; } finally { release(); }
  }

  async executeMenuSelect(id: string, itemId: string): Promise<void> {
    const state = this.#pluginState(id);
    if (!state.menuItems.some((item) => item.id === itemId)) throw new Error("Plugin menu item is not registered.");
    state.userCommandDepth += 1;
    try { for (const handler of state.menuHandlers) await Promise.resolve(handler(itemId)); } catch (error) { this.#logger("warn", "plugin callback failed", { pluginId: id, menuItemId: itemId, reason: safeError(error), errorCode: classifyPluginError(error) }); throw error; } finally { setTimeout(() => { state.userCommandDepth = Math.max(0, state.userCommandDepth - 1); }, 2_000).unref?.(); }
  }

  async executeOverviewAction(id: string, actionId: string, timeoutMs = quotas.overviewActionTimeoutMs): Promise<void> {
    if (!isValidOverviewActionId(actionId)) {
      throw new Error("Invalid plugin overview action id.");
    }
    const state = this.#pluginState(id);
    const handlers = [...state.overviewActionHandlers.values()];
    if (handlers.length === 0) {
      throw new Error("Plugin overview action handler is not registered.");
    }
    const expectedGeneration = this.#apiGenerations.get(id) ?? 0;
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
            if ((this.#apiGenerations.get(id) ?? 0) !== expectedGeneration) {
              throw new Error(PLUGIN_INACTIVE_ERROR);
            }
            await Promise.resolve(handler(actionId));
          }
        })(),
        timeoutMs,
      );
    } catch (error) {
      this.#logger("warn", "plugin overview action failed", {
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

  notifyConfigChanged(id: string): void {
    const state = this.#pluginState(id);
    const config = { ...(this.#stateStore.getRecord(id)?.config ?? {}) } as PluginConfig;
    for (const listener of state.configListeners) { try { listener(config); } catch (error) { this.#onError(id, safeError(error)); } }
  }

  /** Re-arm wall-clock schedules (daily/cron/at) after sleep/wake or clock changes. */
  resyncSchedules(): void {
    for (const state of this.#states.values()) {
      for (const [scheduleId, slot] of [...state.schedules.entries()]) {
        if (slot.spec.type !== "daily" && slot.spec.type !== "cron" && slot.spec.type !== "at") continue;
        slot.handle.cancel();
        const delay = nextScheduleDelayMs(slot.spec);
        if (delay === null) { state.schedules.delete(scheduleId); continue; }
        const rearm = () => {
          const nextDelay = nextScheduleDelayMs(slot.spec);
          if (nextDelay === null) { state.schedules.delete(scheduleId); return; }
          const handle = this.#scheduler.setTimeout(() => {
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

  clearPlugin(id: string): Promise<void> {
    const currentGeneration = this.#apiGenerations.get(id) ?? 0;
    this.#apiGenerations.set(id, currentGeneration + 1);
    const mediaDrain = this.#capabilities.audio.stopOwner({ pluginId: id, generation: currentGeneration });
    this.#capabilities.pets.clearMovementOwner({ pluginId: id, generation: currentGeneration });
    this.#capabilities.presentations.invalidateOwner({ pluginId: id, generation: currentGeneration });
    const requests = this.#networkRequests.get(id)?.get(currentGeneration);
    this.#networkRequests.get(id)?.delete(currentGeneration);
    const drain = requests
      ? Promise.allSettled([...requests].map((request) => {
        abortControllerBestEffort(request.controller, PLUGIN_INACTIVE_ERROR);
        return request.promise;
      })).then(() => undefined)
      : Promise.resolve();
    const state = this.#pluginState(id);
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
    this.#capabilities.delivery.teardown(id);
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
    state.petWindow.reset(); state.petUiWindow.reset(); state.petFallbackActionWindow.reset(); state.petActionWindows.clear(); state.logWindow.reset(); state.httpWindow.reset(); state.busWindow.reset(); state.audioWindow.reset(); state.notifyWindow.reset(); state.toastWindow.reset(); state.deliveryWindow.reset(); state.overviewWindow.reset(); state.aiWindow.reset(); state.voiceWindow.reset();
    if (hadOverview) {
      this.#onOverviewChanged?.(id);
    }
    return Promise.all([drain, mediaDrain]).then(() => undefined);
  }

  #pluginState(id: string): PluginRuntimeState {
    let state = this.#states.get(id);
    if (!state) {
      state = {
        commands: new Map(), assistantCapabilities: new Map(), menuItems: [], menuHandlers: new Set(), overviewActionHandlers: new Map(), schedules: new Map(), configListeners: new Set(),
        storageSubscriptions: new Map(), busSubscriptions: new Map(), eventSubscriptions: new Map(), tickSubscriptions: new Map(),
        bubbles: new Map(), deliveries: new Map(), panels: new Map(), sessions: new Map(), pickedFiles: new Set(), userCommandDepth: 0,
        petActionWindows: new Map(), petWindow: new WindowCounter(), petUiWindow: new WindowCounter(), petFallbackActionWindow: new WindowCounter(), logWindow: new WindowCounter(), httpWindow: new WindowCounter(), busWindow: new WindowCounter(),
        audioWindow: new WindowCounter(), notifyWindow: new WindowCounter(), toastWindow: new WindowCounter(), deliveryWindow: new WindowCounter(), overviewWindow: new WindowCounter(), aiWindow: new WindowCounter(), voiceWindow: new WindowCounter(),
      };
      this.#states.set(id, state);
    }
    return state;
  }
}

function countActiveBubbles(state: PluginRuntimeState): number { return state.bubbles.size; }

function tickPetActionQuota(state: PluginRuntimeState, capabilities: PluginHostCapabilities & { presentations: PluginPresentationProvider }, petHandleId: string): void {
  const livePetIds = new Set(capabilities.presentations.list().map((pet) => pet.companionId));
  for (const id of state.petActionWindows.keys()) {
    if (!livePetIds.has(id)) state.petActionWindows.delete(id);
  }

  if (!livePetIds.has(petHandleId)) {
    state.petWindow.tick(Number.MAX_SAFE_INTEGER, "pet action");
    state.petFallbackActionWindow.tick(quotas.petActionsPerMinute, "pet action");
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
  counter.tick(quotas.petActionsPerMinute, "pet action");
}

class AssistantCapabilityTimeoutError extends Error {}
function withTimeout<T>(promise: Promise<T>, timeoutMs: number, timeoutMessage = "Plugin command timed out.", timeoutError: () => Error = () => new Error(timeoutMessage)): Promise<T> { return new Promise((resolve, reject) => { const timeout = setTimeout(() => reject(timeoutError()), timeoutMs); promise.then((v) => { clearTimeout(timeout); resolve(v); }, (e) => { clearTimeout(timeout); reject(e); }); }); }
function safeError(error: unknown): string { return error instanceof Error ? error.message : "Plugin SDK callback failed."; }
function formatPluginLogArgs(args: readonly unknown[], isLocal: boolean): string {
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

function abortControllerBestEffort(controller: AbortController, reason: string): void {
  try {
    controller.abort(new Error(reason));
  } catch {
    return;
  }
}
