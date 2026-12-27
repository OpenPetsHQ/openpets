import { contextBridge, ipcRenderer } from "electron";

// Keep the routes emitted by this bridge in sync with src/plugins/plugin-sdk-routes.ts.
// The desktop conformance check executes the built preload in a VM and observes
// its IPC transport rather than inspecting source text.

type SdkCallback = (...args: unknown[]) => unknown;

interface OpenPetsSdkError extends Error {
  code?: string;
}

const tokenArg = process.argv.find((arg) => arg.startsWith("--openpets-plugin-token="));
const channel = tokenArg ? `openpets:plugin-sdk:${tokenArg.slice("--openpets-plugin-token=".length)}` : "";
let callbackId = 0;
const callbacks = new Map<string, SdkCallback>();
const assistantCapabilityCallbacks = new Map<string, string>();
const assistantCapabilityOperations = new Map<string, Promise<void>>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function unwrapSdkResult(result: unknown): unknown {
  if (!isRecord(result) || !isRecord(result.__openPetsError)) return result;
  const { message, code } = result.__openPetsError;
  if (typeof message !== "string") return result;
  const error: OpenPetsSdkError = new Error(message);
  if (typeof code === "string") error.code = code;
  throw error;
}

function normalizeForIpc(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (depth > 20) return null;
  if (
    value === null
    || value === undefined
    || typeof value === "string"
    || typeof value === "number"
    || typeof value === "boolean"
  ) {
    return value;
  }
  if (typeof value === "bigint") {
    return Number.isSafeInteger(Number(value)) ? Number(value) : String(value);
  }
  if (typeof value === "function" || typeof value === "symbol") return undefined;
  if (value instanceof Date || Object.prototype.toString.call(value) === "[object Date]") {
    return new Date((value as Date).getTime());
  }
  if (value instanceof Uint8Array || Object.prototype.toString.call(value) === "[object Uint8Array]") {
    return value;
  }
  if (value instanceof Error || Object.prototype.toString.call(value) === "[object Error]") {
    const err = value as Error;
    return { name: err.name, message: err.message };
  }
  if (typeof value === "object") {
    if (seen.has(value)) return null;
    seen.add(value);
    try {
      if (Array.isArray(value)) {
        return value.map((item) => normalizeForIpc(item, depth + 1, seen));
      }
      const output: Record<string, unknown> = {};
      for (const [key, nested] of Object.entries(value)) {
        const normalized = normalizeForIpc(nested, depth + 1, seen);
        if (normalized !== undefined) output[key] = normalized;
      }
      return output;
    } finally {
      seen.delete(value);
    }
  }
  return String(value);
}

async function call(path: string, args: unknown[]): Promise<unknown> {
  if (!channel) throw new Error("OpenPets plugin SDK is unavailable.");
  return unwrapSdkResult(await ipcRenderer.invoke(channel, path, normalizeForIpc(args)));
}

function callSync(path: string, args: unknown[]): unknown {
  if (!channel) throw new Error("OpenPets plugin SDK is unavailable.");
  return unwrapSdkResult(ipcRenderer.sendSync(channel, path, normalizeForIpc(args)));
}

function registerCallback(fn: unknown): string | undefined {
  if (typeof fn !== "function") return undefined;
  const id = `cb-${++callbackId}`;
  callbacks.set(id, fn as SdkCallback);
  return id;
}

function queueAssistantCapabilityOperation(capabilityId: string, operation: () => Promise<void>): Promise<void> {
  const previous = assistantCapabilityOperations.get(capabilityId) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(operation);
  assistantCapabilityOperations.set(capabilityId, current);
  return current.finally(() => {
    if (assistantCapabilityOperations.get(capabilityId) === current) {
      assistantCapabilityOperations.delete(capabilityId);
    }
  });
}

function assistantCapabilityKey(capability: unknown): string {
  return String(isRecord(capability) ? capability.id ?? "" : "");
}

// Subscription helper: fire-and-forget subscribe that resolves to a
// subscription id; returns a disposer that unsubscribes once resolved.
function subscription(onPath: string, offPath: string, args: unknown[], fn: unknown): () => void {
  const id = registerCallback(fn);
  const pending = call(onPath, [...args, id]).catch(() => undefined);
  return () => {
    if (id) callbacks.delete(id);
    void pending.then((result) => {
      const subscriptionId = isRecord(result) ? result.subscriptionId : undefined;
      if (subscriptionId) void call(offPath, [subscriptionId]).catch(() => undefined);
    });
  };
}

function makeBubbleHandle(result: unknown) {
  const bubbleId = isRecord(result) ? result.bubbleId : undefined;
  return {
    id: String(bubbleId),
    update: (patch: unknown) => call("ui.bubbleUpdate", [bubbleId, patch]),
    dismiss: () => call("ui.bubbleDismiss", [bubbleId]),
    pin: () => call("ui.bubblePin", [bubbleId]),
    unpin: () => call("ui.bubbleUnpin", [bubbleId]),
    onAction: (fn: unknown) => {
      void call("ui.bubbleSubscribe", [bubbleId, "action", registerCallback(fn)]).catch(() => undefined);
    },
    onSubmit: (fn: unknown) => {
      void call("ui.bubbleSubscribe", [bubbleId, "submit", registerCallback(fn)]).catch(() => undefined);
    },
    onDismiss: (fn: unknown) => {
      void call("ui.bubbleSubscribe", [bubbleId, "dismiss", registerCallback(fn)]).catch(() => undefined);
    },
  };
}

function makePanelHandle(result: unknown) {
  const panelId = isRecord(result) ? result.panelId : undefined;
  return {
    id: String(panelId),
    show: () => call("ui.panelShow", [panelId]),
    hide: () => call("ui.panelHide", [panelId]),
    postMessage: (msg: unknown) => call("ui.panelPost", [panelId, msg]),
    onMessage: (fn: unknown) => {
      void call("ui.panelOnMessage", [panelId, registerCallback(fn)]).catch(() => undefined);
    },
    close: () => call("ui.panelClose", [panelId]),
  };
}

function makeDeliveryHandle(result: unknown) {
  const deliveryId = isRecord(result) ? result.deliveryId : undefined;
  return {
    dismiss: () => call("ui.deliveryDismiss", [deliveryId]),
    onDismiss: (fn: unknown) => {
      void call("ui.deliverySubscribe", [deliveryId, registerCallback(fn)]).catch(() => undefined);
    },
  };
}

function makeSessionHandle(result: unknown) {
  const sessionId = isRecord(result) ? result.sessionId : undefined;
  return {
    id: String(sessionId),
    update: (patch: unknown) => call("ui.sessionUpdate", [sessionId, patch]),
    pause: () => call("ui.sessionPause", [sessionId]),
    resume: () => call("ui.sessionResume", [sessionId]),
    stop: () => call("ui.sessionStop", [sessionId]),
    close: () => call("ui.sessionClose", [sessionId]),
    onEvent: (fn: unknown) => {
      void call("ui.sessionSubscribe", [sessionId, registerCallback(fn)]).catch(() => undefined);
    },
  };
}

function wrapPickedFile(file: unknown) {
  const record = isRecord(file) ? file : {};
  // fileId is an opaque host handle, not a filesystem path. Keep it on the
  // value so APIs can pass the handle back without relying on object identity.
  return {
    fileId: String(record.fileId),
    name: String(record.name),
    sizeBytes: Number(record.sizeBytes),
    readText: () => call("files.read", [record.fileId, "text"]),
    readBytes: () => call("files.read", [record.fileId, "bytes"]),
  };
}

function wrapEventPayload(event: unknown, payload: unknown): unknown {
  if (event !== "pet:drop" || !isRecord(payload) || !Array.isArray(payload.files)) return payload;
  return {
    ...payload,
    files: payload.files.map((file) => {
      const record = isRecord(file) ? file : {};
      return {
        name: String(record.name),
        sizeBytes: Number(record.sizeBytes),
        readText: () => call("files.read", [record.fileId, "text"]),
      };
    }),
  };
}

function makePetMovementHandle(petId: unknown) {
  return {
    id: String(petId),
    cancelMove: () => call("pet.cancelMove", [petId]),
    moveBy: (options: unknown) => call("pet.moveBy", [petId, options]),
    wander: (options: unknown) => call("pet.wander", [petId, options]),
    moveToHome: () => call("pet.moveToHome", [petId]),
    moveTo: (point: unknown, opts: unknown) => call("pet.moveTo", [petId, point, opts]),
    setAutomaticMovement: (enabled: unknown) => call("pet.setAutomaticMovement", [petId, enabled]),
    followCursor: (opts: unknown) => call("pet.followCursor", [petId, opts]),
    physics: (opts: unknown) => call("pet.physics", [petId, opts]),
    onTick: (fn: unknown) => subscription("pet.onTick", "pet.offTick", [petId], fn),
    getState: () => call("pet.getState", [petId]),
  };
}

function makePetHandle(petId: unknown) {
  return {
    ...makePetMovementHandle(petId),
    speak: (spec: unknown) => call("pet.speak", [petId, spec]).then(makeBubbleHandle),
    capabilities: () => call("pet.capabilities", [petId]),
    perform: (action: unknown, options: unknown) => call("pet.perform", [petId, action, options]),
    holdState: (state: unknown) => call("pet.holdState", [petId, state]).then((handle) => {
      const record = isRecord(handle) ? handle : {};
      return {
        companionId: record.companionId,
        token: record.token,
        update: (next: unknown) => call("pet.stateUpdate", [record.token, next]),
        release: () => call("pet.stateRelease", [record.token]),
      };
    }),
    setScale: (scale: unknown) => call("pet.setScale", [petId, scale]),
    show: () => call("pet.show", [petId]),
    hide: () => call("pet.hide", [petId]),
  };
}

const defaultPet = makePetHandle(null);

const sdk: Record<string, unknown> = {
  pet: defaultPet,
  pets: {
    default: defaultPet,
    list: () => call("pets.list", []),
    get: (petId: unknown) => makePetHandle(petId),
    onChange: (fn: unknown) => subscription("pets.onChange", "pets.offChange", [], fn),
  },
  ui: {
    bubble: (spec: unknown) => call("ui.bubble", [spec]).then(makeBubbleHandle),
    alert: (spec: unknown) => call("ui.alert", [spec]).then((handle) => {
      const bubbleId = isRecord(handle) ? handle.bubbleId : undefined;
      return {
        ...makeBubbleHandle(handle),
        acknowledge: () => call("ui.bubbleDismiss", [bubbleId]),
      };
    }),
    toast: (spec: unknown) => call("ui.toast", [spec]),
    panel: (spec: unknown) => call("ui.panel", [spec]).then(makePanelHandle),
    delivery: (spec: unknown) => call("ui.delivery", [spec]).then(makeDeliveryHandle),
    session: (spec: unknown) => call("ui.session", [spec]).then(makeSessionHandle),
    menu: {
      setItems: (items: unknown) => call("ui.menuSetItems", [items]),
      onSelect: (fn: unknown) => subscription("ui.menuOnSelect", "ui.menuOffSelect", [], fn),
    },
    overview: {
      set: (spec: unknown) => call("ui.overviewSet", [spec]),
      clear: () => call("ui.overviewClear", []),
      onAction: (fn: unknown) => subscription("ui.overviewOnAction", "ui.overviewOffAction", [], fn),
    },
  },
  audio: {
    play: (sound: unknown, options: unknown) => call("audio.play", [sound, options]),
    importUserSound: (file: unknown, opts: unknown) =>
      call("audio.importUserSound", [isRecord(file) && file.fileId ? file.fileId : file, opts]),
    forgetUserSound: (ref: unknown) => call("audio.forgetUserSound", [ref]),
    stop: (handle: unknown) => call("audio.stop", [handle]),
  },
  events: {
    on: (event: unknown, fn: unknown) =>
      subscription("events.on", "events.off", [event], (payload: unknown) => {
        if (typeof fn === "function") (fn as SdkCallback)(wrapEventPayload(event, payload));
      }),
  },
  assets: {
    icon: (name: unknown) => ({ kind: "icon", name: String(name) }),
    image: (name: unknown) => ({ kind: "image", name: String(name) }),
    svg: (name: unknown) => ({ kind: "svg", name: String(name) }),
    sprite: (name: unknown) => ({ kind: "sprite", name: String(name) }),
    sound: (name: unknown) => ({ kind: "sound", name: String(name) }),
  },
  bus: {
    publish: (topic: unknown, payload: unknown) => call("bus.publish", [topic, payload]),
    subscribe: (topic: unknown, fn: unknown) => subscription("bus.subscribe", "bus.unsubscribe", [topic], fn),
  },
  schedule: {
    once: (id: unknown, delayMs: unknown, callback: unknown) =>
      call("schedule.once", [id, delayMs, registerCallback(callback)]),
    every: (id: unknown, intervalMs: unknown, callback: unknown) =>
      call("schedule.every", [id, intervalMs, registerCallback(callback)]),
    daily: (id: unknown, spec: unknown, callback: unknown) =>
      call("schedule.daily", [id, spec, registerCallback(callback)]),
    cron: (id: unknown, expr: unknown, callback: unknown) =>
      call("schedule.cron", [id, expr, registerCallback(callback)]),
    at: (id: unknown, isoTimestamp: unknown, callback: unknown) =>
      call("schedule.at", [id, isoTimestamp, registerCallback(callback)]),
    list: () => call("schedule.list", []),
    cancel: (id: unknown) => call("schedule.cancel", [id]),
    cancelAll: () => call("schedule.cancelAll", []),
  },
  storage: {
    get: (key: unknown) => call("storage.get", [key]),
    set: (key: unknown, value: unknown) => call("storage.set", [key, value]),
    delete: (key: unknown) => call("storage.delete", [key]),
    keys: () => call("storage.keys", []),
    subscribe: (key: unknown, fn: unknown) => subscription("storage.subscribe", "storage.unsubscribe", [key], fn),
  },
  config: {
    get: () => call("config.get", []),
    onChange: (listener: unknown) => {
      const id = registerCallback(listener);
      void call("config.onChange", [id]).catch(() => undefined);
      return () => {
        if (id) callbacks.delete(id);
        void call("config.offChange", [id]).catch(() => undefined);
      };
    },
  },
  net: {
    fetch: (url: unknown, options: unknown) => call("net.fetch", [url, options]),
    stream: (url: unknown, options: unknown, onChunk: unknown) =>
      call("net.stream", [url, options, registerCallback(onChunk)]),
  },
  notify: {
    notify: (spec: unknown) => call("notify.notify", [spec]),
  },
  ai: {
    available: () => call("ai.available", []),
    complete: (req: unknown) => call("ai.complete", [req]),
    stream: (req: unknown, onToken: unknown) => call("ai.stream", [req, registerCallback(onToken)]),
  },
  secrets: {
    set: (key: unknown, value: unknown) => call("secrets.set", [key, value]),
    get: (key: unknown) => call("secrets.get", [key]),
    delete: (key: unknown) => call("secrets.delete", [key]),
    has: (key: unknown) => call("secrets.has", [key]),
  },
  voice: {
    speak: (text: unknown, opts: unknown) => call("voice.speak", [text, opts]),
    listen: (opts: unknown) => call("voice.listen", [opts]),
  },
  auth: {
    oauth: (config: unknown) => call("auth.oauth", [config]),
    refresh: (provider: unknown) => call("auth.refresh", [provider]),
    signOut: (provider: unknown) => call("auth.signOut", [provider]),
  },
  files: {
    pick: (opts: unknown) => call("files.pick", [opts]).then((files) => (Array.isArray(files) ? files.map(wrapPickedFile) : [])),
    save: (opts: unknown) => call("files.save", [opts]),
  },
  system: {
    info: () => call("system.info", []),
    metrics: () => call("system.metrics", []),
    openExternal: (url: unknown) => call("system.openExternal", [url]),
    readClipboardText: () => call("system.readClipboardText", []),
    writeClipboardText: (text: unknown) => call("system.writeClipboardText", [text]),
  },
  commands: {
    register: (command: unknown, handler: unknown) => call("commands.register", [command, registerCallback(handler)]),
    unregister: (id: unknown) => call("commands.unregister", [id]),
  },
  status: {
    set: (status: unknown) => call("status.set", [status]),
    clear: () => call("status.clear", []),
  },
  assistant: {
    registerCapability: (capability: unknown, handler: unknown) => {
      const capabilityId = assistantCapabilityKey(capability);
      const callback = registerCallback(handler);
      return queueAssistantCapabilityOperation(capabilityId, async () => {
        try {
          await call("assistant.registerCapability", [capability, callback]);
          const previous = assistantCapabilityCallbacks.get(capabilityId);
          if (callback) assistantCapabilityCallbacks.set(capabilityId, callback);
          if (previous) callbacks.delete(previous);
        } catch (error) {
          if (callback) callbacks.delete(callback);
          throw error;
        }
      });
    },
    unregisterCapability: (id: unknown) => {
      const capabilityId = String(id);
      return queueAssistantCapabilityOperation(capabilityId, async () => {
        await call("assistant.unregisterCapability", [id]);
        const callback = assistantCapabilityCallbacks.get(capabilityId);
        if (callback) callbacks.delete(callback);
        assistantCapabilityCallbacks.delete(capabilityId);
      });
    },
  },
  http: {
    fetch: (url: unknown, options: unknown) => call("http.fetch", [url, options]),
  },
  log: Object.fromEntries(
    ["debug", "info", "warn", "error"].map((level) => [
      level,
      (...args: unknown[]) => call(`log.${level}`, args),
    ]),
  ),
  t: (key: unknown, vars: unknown) => callSync("i18n.t", [key, vars]),
};

Object.defineProperty(sdk, "locale", {
  enumerable: true,
  get: () => callSync("i18n.locale", []),
});

contextBridge.exposeInMainWorld("__openPetsSdk", sdk);
contextBridge.exposeInMainWorld("__openPetsRunCallback", async (id: string, args?: unknown[]) => {
  const callback = callbacks.get(id);
  if (callback) return callback(...(Array.isArray(args) ? args : []));
  return undefined;
});
