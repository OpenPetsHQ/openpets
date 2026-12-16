import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import { join } from "node:path";
import { tmpdir } from "node:os";

const userDataPath = mkdtempSync(join(tmpdir(), "openpets-voice-device-state-"));
const globals = globalThis as typeof globalThis & { __voiceDeviceUserData?: string };
globals.__voiceDeviceUserData = userDataPath;

const electronMock = `data:text/javascript,${encodeURIComponent(`
  export const app = { getVersion: () => "4.1.0", getPath: () => globalThis.__voiceDeviceUserData, isReady: () => true };
  export const net = {};
  export const powerMonitor = { on: () => {}, getSystemIdleTime: () => 0 };
  export const screen = { on: () => {}, getAllDisplays: () => [] };
  export const shell = { openPath: async () => "" };
  export default { app, net, powerMonitor, screen, shell };
`)}`;
register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === "electron") return { url: ${JSON.stringify(electronMock)}, shortCircuit: true };
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);

try {
  const { getAppStateSnapshot, getV5DomainRootPath, initializeAppState, releaseStartupInstallLock } = await import("../../src/state/state-store.js");
  const { updatePreferences } = await import("../../src/state/preferences-state.js");
  try {
    initializeAppState();
    assert.equal(getAppStateSnapshot().preferences.showChatButton, false, "fresh state hides the chat button by default");
    assert.equal(getAppStateSnapshot().preferences.showTalkButton, false, "fresh state hides the talk button by default");

    releaseStartupInstallLock();
    const importPath = mkdtempSync(join(tmpdir(), "openpets-voice-device-import-"));
    globals.__voiceDeviceUserData = importPath;
    const sourcePath = join(importPath, "openpets-state.json");
    const invalidSource = JSON.stringify({
      version: 1,
      preferences: { defaultPetId: "builtin", preferredVoiceOutputDeviceId: "\u0001invalid" },
      pets: { installed: [{ id: "builtin", displayName: "Hoodie Cat", builtIn: true, protected: true, installed: true }] },
    });
    const source = JSON.stringify({
      version: 1,
      preferences: {
        defaultPetId: "builtin",
        preferredVoiceInputDeviceId: "  mic-id  ",
      },
      pets: { installed: [{ id: "builtin", displayName: "Hoodie Cat", builtIn: true, protected: true, installed: true }] },
    });
    try {
      // Invalid saved device ID is dropped during import rather than blocking startup.
      writeFileSync(sourcePath, invalidSource, "utf8");
      initializeAppState();
      assert.equal(getAppStateSnapshot().preferences.preferredVoiceOutputDeviceId, null);
      assert.equal(readFileSync(sourcePath, "utf8"), invalidSource);
      releaseStartupInstallLock();
      rmSync(getV5DomainRootPath(), { recursive: true, force: true });

      writeFileSync(sourcePath, source, "utf8");
      initializeAppState();
      assert.equal(getAppStateSnapshot().preferences.showChatButton, false, "absent saved chat preference uses the opt-in default");
      assert.equal(getAppStateSnapshot().preferences.showTalkButton, false, "absent saved talk preference uses the opt-in default");
      assert.equal(getAppStateSnapshot().preferences.preferredVoiceInputDeviceId, "  mic-id  ");
      assert.equal(getAppStateSnapshot().preferences.preferredVoiceOutputDeviceId, null);

      updatePreferences({ preferredVoiceOutputDeviceId: "speaker-id" });
      const persisted = JSON.parse(readFileSync(join(getV5DomainRootPath(), "openpets-state.json"), "utf8")) as { preferences?: Record<string, unknown> };
      assert.equal(persisted.preferences?.preferredVoiceInputDeviceId, "  mic-id  ");
      assert.equal(persisted.preferences?.preferredVoiceOutputDeviceId, "speaker-id");

      updatePreferences({ preferredVoiceInputDeviceId: "default" });
      assert.equal(getAppStateSnapshot().preferences.preferredVoiceInputDeviceId, null);
      assert.equal(readFileSync(sourcePath, "utf8"), source);
    } finally {
      releaseStartupInstallLock();
      rmSync(importPath, { recursive: true, force: true });
    }
  } finally {
    releaseStartupInstallLock();
  }
} finally {
  rmSync(userDataPath, { recursive: true, force: true });
}

console.log("Voice device preference normalization and persistence verified.");
