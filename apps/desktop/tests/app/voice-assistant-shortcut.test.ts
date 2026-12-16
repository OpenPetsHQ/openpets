import assert from "node:assert/strict";

import {
  DEFAULT_VOICE_ASSISTANT_SHORTCUT,
  GlobalShortcutManager,
  configureGlobalShortcut,
  getGlobalShortcutSnapshot,
  initializeGlobalShortcut,
  isCanonicalGlobalShortcut,
  resolveGlobalShortcutPreference,
  shutdownAllGlobalShortcuts,
  shutdownGlobalShortcut,
} from "../../src/app/global-shortcut-service.js";

const registrations: string[] = [];
const unregistrations: string[] = [];
let result: boolean | Error = true;
let unregisterResult: Error | null = null;
let registeredCallback: (() => void) | null = null;
const registry = {
  register(accelerator: string, callback: () => void): boolean {
    registrations.push(accelerator);
    registeredCallback = callback;
    if (result instanceof Error) throw result;
    return result;
  },
  unregister(accelerator: string): void { unregistrations.push(accelerator); if (unregisterResult) throw unregisterResult; },
};

assert.equal(isCanonicalGlobalShortcut(DEFAULT_VOICE_ASSISTANT_SHORTCUT), true);
assert.equal(isCanonicalGlobalShortcut("Ctrl+Shift+Space"), false);
assert.equal(isCanonicalGlobalShortcut("Shift+space"), false);
assert.equal(isCanonicalGlobalShortcut("Space"), false);

const manager = new GlobalShortcutManager(registry, () => {});
assert.equal(manager.configure(DEFAULT_VOICE_ASSISTANT_SHORTCUT).status, "registered");
result = false;
assert.equal(manager.configure("CommandOrControl+Alt+Space").status, "registered");
assert.deepEqual(unregistrations, [], "conflicting replacement keeps the previous accelerator registered");
assert.equal(manager.snapshot().accelerator, DEFAULT_VOICE_ASSISTANT_SHORTCUT);
assert.equal(manager.snapshot().status, "registered");
result = new Error("global shortcut unavailable");
assert.equal(manager.configure("CommandOrControl+Shift+T").status, "registered");
assert.deepEqual(unregistrations, [], "unavailable replacement keeps the previous accelerator registered");
assert.equal(manager.snapshot().accelerator, DEFAULT_VOICE_ASSISTANT_SHORTCUT);
assert.equal(manager.configure("bad shortcut").status, "invalid");
result = true;
manager.configure("CommandOrControl+Shift+T");
assert.deepEqual(unregistrations, [DEFAULT_VOICE_ASSISTANT_SHORTCUT], "successful replacement releases the exact previous accelerator");
manager.shutdown();
assert.deepEqual(unregistrations, [DEFAULT_VOICE_ASSISTANT_SHORTCUT, "CommandOrControl+Shift+T"]);
const shutdownManager = new GlobalShortcutManager(registry, () => {});
shutdownManager.configure("CommandOrControl+Shift+T");
shutdownManager.shutdown();
assert.deepEqual(unregistrations, [DEFAULT_VOICE_ASSISTANT_SHORTCUT, "CommandOrControl+Shift+T", "CommandOrControl+Shift+T"], "shutdown unregisters the exact active accelerator");

assert.equal(resolveGlobalShortcutPreference("CommandOrControl+Shift+T", "CommandOrControl+Alt+Space", {
  accelerator: "CommandOrControl+Shift+T",
  status: "registered",
  reason: "The requested shortcut is already in use; the previous shortcut remains active.",
}), "CommandOrControl+Shift+T", "rejected replacements do not persist the requested shortcut");
assert.equal(resolveGlobalShortcutPreference("CommandOrControl+Shift+T", "CommandOrControl+Alt+Space", {
  accelerator: "CommandOrControl+Alt+Space",
  status: "registered",
}), "CommandOrControl+Alt+Space", "registered replacements persist the accelerator that is active");

const retainedManager = new GlobalShortcutManager(registry, () => {});
assert.equal(retainedManager.configure("CommandOrControl+Shift+R").status, "registered");
unregisterResult = new Error("release failed");
assert.equal(retainedManager.configure("CommandOrControl+Shift+Y").status, "registered");
assert.match(retainedManager.snapshot().reason ?? "", /release failed/);
unregisterResult = null;
assert.equal(retainedManager.shutdown().status, "unavailable");

let toggleCalls = 0;
const toggleManager = new GlobalShortcutManager(registry, () => { toggleCalls += 1; });
toggleManager.configure("CommandOrControl+Shift+K");
registeredCallback!();
assert.equal(toggleCalls, 1, "the registered shortcut callback invokes the authoritative toggle action");
toggleManager.shutdown();

const singletonRegistry = {
  register(accelerator: string, callback: () => void): boolean {
    registrations.push(accelerator);
    registeredCallback = callback;
    return true;
  },
  unregister(accelerator: string): void {
    if (unregisterResult) throw unregisterResult;
  },
};
initializeGlobalShortcut("voiceAssistant", singletonRegistry, () => {}, "CommandOrControl+Shift+L");
unregisterResult = new Error("singleton release failed");
assert.match(shutdownGlobalShortcut("voiceAssistant").reason ?? "", /singleton release failed/);
assert.match(getGlobalShortcutSnapshot("voiceAssistant").reason ?? "", /singleton release failed/);
assert.equal(configureGlobalShortcut("voiceAssistant", "CommandOrControl+Shift+M").status, "unavailable", "failed singleton cleanup remains authoritative");
unregisterResult = null;
assert.equal(shutdownGlobalShortcut("voiceAssistant").reason, "Shortcut registration is stopped.");

// Clearing: an empty accelerator releases the registration and persists as "".
initializeGlobalShortcut("voiceAssistant", singletonRegistry, () => {}, "CommandOrControl+Shift+L");
assert.equal(getGlobalShortcutSnapshot("voiceAssistant").status, "registered");
const clearedSnapshot = configureGlobalShortcut("voiceAssistant", "");
assert.equal(clearedSnapshot.accelerator, "");
assert.equal(clearedSnapshot.status, "unavailable");
assert.equal(getGlobalShortcutSnapshot("voiceAssistant").accelerator, "");
assert.equal(resolveGlobalShortcutPreference("CommandOrControl+Shift+L", "", clearedSnapshot), "");
// Re-arming after a clear registers again.
assert.equal(configureGlobalShortcut("voiceAssistant", "CommandOrControl+Shift+L").status, "registered");

// Multi-slot isolation and shutdownAllGlobalShortcuts():
const releasedOnShutdownAll: string[] = [];
const multiRegistry = {
  register: () => true,
  unregister: (accelerator: string) => { releasedOnShutdownAll.push(accelerator); },
};
initializeGlobalShortcut("voiceAssistant", multiRegistry, () => {}, "CommandOrControl+Shift+L");
initializeGlobalShortcut("chat", multiRegistry, () => {}, "CommandOrControl+Shift+C");
initializeGlobalShortcut("petToggle", multiRegistry, () => {}, "CommandOrControl+Shift+P");
assert.equal(getGlobalShortcutSnapshot("chat").status, "registered");
assert.equal(getGlobalShortcutSnapshot("petToggle").status, "registered");
shutdownAllGlobalShortcuts();
assert.deepEqual(releasedOnShutdownAll, [
  "CommandOrControl+Shift+L",
  "CommandOrControl+Shift+C",
  "CommandOrControl+Shift+P",
]);
assert.equal(getGlobalShortcutSnapshot("voiceAssistant").status, "unavailable");
assert.equal(getGlobalShortcutSnapshot("chat").status, "unavailable");
assert.equal(getGlobalShortcutSnapshot("petToggle").status, "unavailable");

console.log("Voice assistant shortcut lifecycle and persistence verified.");
