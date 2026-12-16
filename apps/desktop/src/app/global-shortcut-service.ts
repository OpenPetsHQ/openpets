export const DEFAULT_VOICE_ASSISTANT_SHORTCUT = "CommandOrControl+Shift+Space";

export type GlobalShortcutId = "voiceAssistant" | "chat" | "petToggle";
export type GlobalShortcutStatus = "registered" | "conflict" | "unavailable" | "invalid";

export type GlobalShortcutSnapshot = {
  readonly accelerator: string;
  readonly status: GlobalShortcutStatus;
  readonly reason?: string;
};

export interface GlobalShortcutRegistry {
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
}

const MODIFIER_ORDER = ["CommandOrControl", "Command", "Control", "Alt", "Option", "Shift", "Super", "Meta"] as const;
const MODIFIERS = new Set<string>(MODIFIER_ORDER);
const SPECIAL_KEYS = new Set([
  "Space", "Tab", "Enter", "Escape", "Backspace", "Delete", "Insert", "Home", "End",
  "PageUp", "PageDown", "Up", "Down", "Left", "Right", "Plus", "Minus", "PrintScreen",
  "Capslock", "Numlock", "Scrolllock", "VolumeUp", "VolumeDown", "VolumeMute",
  "MediaNextTrack", "MediaPreviousTrack", "MediaStop", "MediaPlayPause",
]);
// Keys that may be bound WITHOUT a modifier: they never collide with typing,
// so a bare global binding is safe. Everything printable requires a modifier —
// a bare global "S" would swallow the key in every application system-wide.
const BARE_BINDABLE_KEYS = new Set([
  "PrintScreen", "VolumeUp", "VolumeDown", "VolumeMute",
  "MediaNextTrack", "MediaPreviousTrack", "MediaStop", "MediaPlayPause",
]);

/**
 * Accept the canonical Electron spelling with modifiers in a fixed order.
 * Any key Electron can register is allowed — single printable characters,
 * digits, letters, F1–F24, and named navigation/media keys. Whether the OS
 * actually grants the combination is decided at registration time and
 * surfaced through the snapshot status.
 */
export function isCanonicalGlobalShortcut(value: unknown): value is string {
  if (typeof value !== "string" || value.length < 2 || value.length > 80 || /\s/.test(value)) return false;
  const parts = value.split("+");
  const key = parts.at(-1)!;
  const modifiers = parts.slice(0, -1);
  if (modifiers.some((modifier) => !MODIFIERS.has(modifier))) return false;
  if (new Set(modifiers).size !== modifiers.length) return false;
  if (!isValidAcceleratorKey(key)) return false;
  if (modifiers.length === 0 && !isBareBindableKey(key)) return false;
  return modifiers.every(
    (modifier, index) =>
      index === 0 ||
      MODIFIER_ORDER.indexOf(modifier as typeof MODIFIER_ORDER[number]) >
        MODIFIER_ORDER.indexOf(modifiers[index - 1] as typeof MODIFIER_ORDER[number]),
  );
}

function isBareBindableKey(key: string): boolean {
  return BARE_BINDABLE_KEYS.has(key) || /^F(?:[1-9]|1[0-9]|2[0-4])$/.test(key);
}

export function validateGlobalShortcut(value: unknown, label = "global shortcut"): string {
  if (!isCanonicalGlobalShortcut(value)) {
    throw new Error(`Invalid ${label}.`);
  }
  return value;
}

function isValidAcceleratorKey(value: string): boolean {
  // Any single printable character except "+" (the accelerator separator);
  // lowercase letters are rejected so persisted accelerators stay canonical.
  if (value.length === 1) return value !== "+" && !/[a-z\s]/.test(value);
  return /^F(?:[1-9]|1[0-9]|2[0-4])$/.test(value) || SPECIAL_KEYS.has(value);
}

export class GlobalShortcutManager {
  readonly #registry: GlobalShortcutRegistry;
  readonly #onTriggered: () => void;
  #snapshot: GlobalShortcutSnapshot;
  #registeredAccelerator: string | null = null;

  constructor(registry: GlobalShortcutRegistry, onTriggered: () => void, accelerator = DEFAULT_VOICE_ASSISTANT_SHORTCUT) {
    this.#registry = registry;
    this.#onTriggered = onTriggered;
    this.#snapshot = { accelerator, status: "unavailable", reason: "Shortcut registration has not started." };
  }

  snapshot(): GlobalShortcutSnapshot {
    return this.#snapshot;
  }

  configure(accelerator: string): GlobalShortcutSnapshot {
    if (!isCanonicalGlobalShortcut(accelerator)) {
      this.#snapshot = { accelerator, status: "invalid", reason: "Shortcut must use a canonical Electron accelerator." };
      return this.#snapshot;
    }
    if (this.#registeredAccelerator === accelerator && this.#snapshot.status === "registered") {
      this.#snapshot = { accelerator, status: "registered" };
      return this.#snapshot;
    }
    if (this.#registeredAccelerator && this.#snapshot.status === "unavailable") return this.#snapshot;

    const previousAccelerator = this.#registeredAccelerator;
    try {
      const registered = this.#registry.register(accelerator, this.#onTriggered);
      if (!registered) {
        this.#snapshot = previousAccelerator
          ? { accelerator: previousAccelerator, status: "registered", reason: "The requested shortcut is already in use; the previous shortcut remains active." }
          : { accelerator, status: "conflict", reason: "Another application already owns this shortcut." };
        return this.#snapshot;
      }
    } catch (error) {
      this.#snapshot = previousAccelerator
        ? {
          accelerator: previousAccelerator,
          status: "registered",
          reason: `The requested shortcut could not be registered; the previous shortcut remains active. ${error instanceof Error ? error.message : "The operating system rejected shortcut registration."}`,
        }
        : {
          accelerator,
          status: "unavailable",
          reason: error instanceof Error ? error.message : "The operating system rejected shortcut registration.",
        };
      return this.#snapshot;
    }

    if (previousAccelerator) {
      try {
        this.#registry.unregister(previousAccelerator);
      } catch (error) {
        try {
          this.#registry.unregister(accelerator);
        } catch (rollbackError) {
          this.#registeredAccelerator = accelerator;
          this.#snapshot = {
            accelerator,
            status: "registered",
            reason: `The previous shortcut could not be released and the replacement could not be rolled back. ${rollbackError instanceof Error ? rollbackError.message : "The operating system refused to release the replacement shortcut."}`,
          };
          return this.#snapshot;
        }
        this.#snapshot = {
          accelerator: previousAccelerator,
          status: "registered",
          reason: `The requested shortcut could not replace the previous shortcut. ${error instanceof Error ? error.message : "The operating system refused to release the previous shortcut."}`,
        };
        return this.#snapshot;
      }
    }

    this.#registeredAccelerator = accelerator;
    this.#snapshot = { accelerator, status: "registered" };
    return this.#snapshot;
  }

  shutdown(): GlobalShortcutSnapshot {
    if (!this.#unregisterCurrent()) {
      return this.#snapshot;
    }
    this.#snapshot = { ...this.#snapshot, status: "unavailable", reason: "Shortcut registration is stopped." };
    return this.#snapshot;
  }

  #unregisterCurrent(): boolean {
    const accelerator = this.#registeredAccelerator;
    if (!accelerator) return true;
    try {
      this.#registry.unregister(accelerator);
      this.#registeredAccelerator = null;
      return true;
    } catch (error) {
      this.#snapshot = {
        accelerator,
        status: "unavailable",
        reason: error instanceof Error ? error.message : "The operating system refused to release this shortcut.",
      };
      return false;
    }
  }
}

/** Keep the stored preference at its previous value when replacement registration failed. */
export function resolveGlobalShortcutPreference(
  current: string,
  requested: string,
  snapshot: GlobalShortcutSnapshot,
): string {
  if (requested === "") return "";
  return snapshot.status === "registered" && snapshot.accelerator === requested ? requested : current;
}

type ShortcutSlotConfig = {
  readonly initialSnapshot: GlobalShortcutSnapshot;
  readonly disabledSnapshot: GlobalShortcutSnapshot;
};

type ShortcutSlotState = {
  registry: GlobalShortcutRegistry | null;
  onTriggered: (() => void) | null;
  manager: GlobalShortcutManager | null;
  snapshot: GlobalShortcutSnapshot;
  readonly disabledSnapshot: GlobalShortcutSnapshot;
};

const SHORTCUT_SLOT_CONFIGS: Record<GlobalShortcutId, ShortcutSlotConfig> = {
  voiceAssistant: {
    initialSnapshot: { accelerator: DEFAULT_VOICE_ASSISTANT_SHORTCUT, status: "unavailable", reason: "Shortcut registration is not initialized." },
    disabledSnapshot: { accelerator: "", status: "unavailable", reason: "Talk shortcut is disabled." },
  },
  chat: {
    initialSnapshot: { accelerator: "", status: "unavailable", reason: "Chat shortcut is disabled." },
    disabledSnapshot: { accelerator: "", status: "unavailable", reason: "Chat shortcut is disabled." },
  },
  petToggle: {
    initialSnapshot: { accelerator: "", status: "unavailable", reason: "Pet visibility shortcut is disabled." },
    disabledSnapshot: { accelerator: "", status: "unavailable", reason: "Pet visibility shortcut is disabled." },
  },
};

const ALL_SHORTCUT_IDS: readonly GlobalShortcutId[] = ["voiceAssistant", "chat", "petToggle"];

export class GlobalShortcutService {
  readonly #slots: Record<GlobalShortcutId, ShortcutSlotState>;

  constructor() {
    this.#slots = {
      voiceAssistant: this.#createSlotState("voiceAssistant"),
      chat: this.#createSlotState("chat"),
      petToggle: this.#createSlotState("petToggle"),
    };
  }

  #createSlotState(id: GlobalShortcutId): ShortcutSlotState {
    const config = SHORTCUT_SLOT_CONFIGS[id];
    return {
      registry: null,
      onTriggered: null,
      manager: null,
      snapshot: config.initialSnapshot,
      disabledSnapshot: config.disabledSnapshot,
    };
  }

  initialize(
    id: GlobalShortcutId,
    registry: GlobalShortcutRegistry,
    onTriggered: () => void,
    accelerator: string,
  ): GlobalShortcutSnapshot {
    const slot = this.#slots[id];
    if (slot.manager) {
      const previous = slot.manager.shutdown();
      if (previous.reason !== "Shortcut registration is stopped.") {
        slot.snapshot = previous;
        return previous;
      }
      slot.manager = null;
    }
    slot.registry = registry;
    slot.onTriggered = onTriggered;
    return this.configure(id, accelerator);
  }

  configure(id: GlobalShortcutId, accelerator: string): GlobalShortcutSnapshot {
    const slot = this.#slots[id];
    if (!slot.registry || !slot.onTriggered) {
      slot.snapshot = { accelerator, status: "unavailable", reason: "Shortcut registration is not initialized." };
      return slot.snapshot;
    }
    if (!accelerator) {
      if (slot.manager) {
        const previous = slot.manager.shutdown();
        if (previous.reason !== "Shortcut registration is stopped.") {
          slot.snapshot = previous;
          return previous;
        }
        slot.manager = null;
      }
      slot.snapshot = slot.disabledSnapshot;
      return slot.snapshot;
    }
    if (!slot.manager) {
      slot.manager = new GlobalShortcutManager(slot.registry, slot.onTriggered);
    }
    slot.snapshot = slot.manager.configure(accelerator);
    return slot.snapshot;
  }

  snapshot(id: GlobalShortcutId): GlobalShortcutSnapshot {
    const slot = this.#slots[id];
    return slot.manager?.snapshot() ?? slot.snapshot;
  }

  shutdown(id: GlobalShortcutId): GlobalShortcutSnapshot {
    const slot = this.#slots[id];
    if (!slot.manager) return this.snapshot(id);
    const snapshot = slot.manager.shutdown();
    slot.snapshot = snapshot;
    if (snapshot.reason === "Shortcut registration is stopped.") {
      slot.manager = null;
    }
    return snapshot;
  }

  shutdownAll(): void {
    for (const id of ALL_SHORTCUT_IDS) {
      this.shutdown(id);
    }
  }
}

const sharedGlobalShortcutService = new GlobalShortcutService();

export function initializeGlobalShortcut(
  id: GlobalShortcutId,
  registry: GlobalShortcutRegistry,
  onTriggered: () => void,
  accelerator: string,
): GlobalShortcutSnapshot {
  return sharedGlobalShortcutService.initialize(id, registry, onTriggered, accelerator);
}

export function configureGlobalShortcut(id: GlobalShortcutId, accelerator: string): GlobalShortcutSnapshot {
  return sharedGlobalShortcutService.configure(id, accelerator);
}

export function getGlobalShortcutSnapshot(id: GlobalShortcutId): GlobalShortcutSnapshot {
  return sharedGlobalShortcutService.snapshot(id);
}

export function shutdownGlobalShortcut(id: GlobalShortcutId): GlobalShortcutSnapshot {
  return sharedGlobalShortcutService.shutdown(id);
}

export function shutdownAllGlobalShortcuts(): void {
  sharedGlobalShortcutService.shutdownAll();
}
