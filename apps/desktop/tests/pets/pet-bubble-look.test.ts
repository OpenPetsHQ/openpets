/**
 * Protects which look a speech bubble gets: a pet's own look beats the default
 * from Settings, a plugin's own accent beats both, and a change reaches windows
 * that are already open.
 */
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire, register } from "node:module";
import { join } from "node:path";
import { tmpdir } from "node:os";

const userDataPath = mkdtempSync(join(tmpdir(), "openpets-pet-bubble-look-"));
const electronMock = `data:text/javascript,${encodeURIComponent(`
  export class BrowserWindow {
    webContents = { on: () => {}, off: () => {}, send: () => {}, getURL: () => "data:text/html,mock" };
    isDestroyed() { return false; }
    once() {}
  }
  export const app = {
    getVersion: () => "4.1.0",
    getPath: (name) => name === "userData" ? ${JSON.stringify(userDataPath)} : "",
    getAppPath: () => ${JSON.stringify(userDataPath)},
    commandLine: { getSwitchValue: () => "" },
  };
  export const clipboard = { readText: () => "", writeText: () => {} };
  export const dialog = { showOpenDialog: async () => ({ canceled: true, filePaths: [] }), showMessageBox: async () => ({ response: 0 }) };
  export const globalShortcut = { register: () => true, unregister: () => {}, unregisterAll: () => {} };
  export const ipcMain = { on: () => {}, off: () => {}, removeListener: () => {}, handle: () => {} };
  export const Menu = { buildFromTemplate: () => ({ popup: () => {} }) };
  export const nativeImage = { createEmpty: () => ({ isEmpty: () => true }) };
  export const nativeTheme = { themeSource: "system" };
  export const net = {};
  export const Notification = class { show() {} };
  export const powerMonitor = { on: () => {}, getSystemIdleTime: () => 0 };
  export const protocol = { registerSchemesAsPrivileged: () => {}, handle: () => {} };
  export const safeStorage = { isEncryptionAvailable: () => false };
  export const screen = {
    on: () => {},
    getAllDisplays: () => [],
    getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
    getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
    getDisplayMatching: () => ({ scaleFactor: 1 }),
  };
  export const session = { defaultSession: { webRequest: { onHeadersReceived: () => {} } } };
  export const shell = { openPath: async () => "" };
  export const systemPreferences = { isTrustedAccessibilityClient: () => false };
  export const Tray = class { setToolTip() {} setContextMenu() {} };
  export default { BrowserWindow, app, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, net, Notification, powerMonitor, protocol, safeStorage, screen, session, shell, systemPreferences, Tray };
`)}`;

register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === "electron") return { url: ${JSON.stringify(electronMock)}, shortCircuit: true };
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);

// pet-paths loads electron through CommonJS require, which the ESM loader above
// does not see; seed the CommonJS cache with the same app mock.
const nodeRequire = createRequire(import.meta.url);
nodeRequire.cache[nodeRequire.resolve("electron")] = {
  exports: { app: { getPath: (name: string) => (name === "userData" ? userDataPath : "") } },
} as NodeJS.Module;

const { initializeAppState, releaseStartupInstallLock } = await import("../../src/state/state-store.js");
const { updatePreferences } = await import("../../src/state/preferences-state.js");
const { getCompanionSnapshot, updateCompanion } = await import("../../src/state/companions-state.js");
const { createDefaultPetRender } = await import("../../src/pets/pet-window.js");

function bubbleTag(html: string): string {
  const tag = html.match(/<div class="bubble[^>]*>/)?.[0];
  assert.ok(tag, "a speech bubble is rendered");
  return tag;
}

const speech = { message: "Hello" };
const pluginBubble = (accent?: "red") => ({
  transient: {
    token: "plugin-1",
    pluginId: "test-plugin",
    bubble: { priority: "normal" as const, text: "Stretch", ...(accent ? { accent } : {}) },
  },
  pinned: null,
});

try {
  initializeAppState();
  // The default pet is the installed Motion Hoodie Cat; give the render real files.
  cpSync(new URL("../../../assets/built-in-pet", import.meta.url), join(userDataPath, "pets", "hoodie-cat-motion"), { recursive: true });
  const petId = getCompanionSnapshot().primaryCompanionId;

  const untouched = bubbleTag((await createDefaultPetRender(false, speech, null)).bodyHtml);
  assert.match(untouched, /data-bubble-style="classic"/);
  assert.doesNotMatch(untouched, /accent-|data-bubble-font/);

  updatePreferences({ bubbleStyle: "comic", bubbleAccent: "blue" });
  const fromSettings = await createDefaultPetRender(false, speech, null);
  assert.match(bubbleTag(fromSettings.bodyHtml), /accent-blue.*data-bubble-style="comic"/);

  updateCompanion(petId, { bubbleLook: { style: "paper", accent: "green", font: "plain" } });
  const ownLook = await createDefaultPetRender(false, speech, null);
  assert.match(bubbleTag(ownLook.bodyHtml), /accent-green.*data-bubble-style="paper" data-bubble-font="plain"/);
  assert.notEqual(ownLook.cacheKey, fromSettings.cacheKey, "an open window re-renders after a look change");

  const plainPlugin = bubbleTag((await createDefaultPetRender(false, null, null, undefined, pluginBubble())).bodyHtml);
  assert.match(plainPlugin, /accent-green.*data-bubble-style="paper"/);
  const accentedPlugin = bubbleTag((await createDefaultPetRender(false, null, null, undefined, pluginBubble("red"))).bodyHtml);
  assert.match(accentedPlugin, /accent-red.*data-bubble-style="paper"/);
  assert.doesNotMatch(accentedPlugin, /accent-green/);

  updatePreferences({ bubbleTextScale: 1.3 });
  const largerText = await createDefaultPetRender(false, speech, null);
  assert.notEqual(largerText.cacheKey, ownLook.cacheKey, "an open window re-renders after a text size change");

  updateCompanion(petId, { bubbleLook: null });
  const backToSettings = bubbleTag((await createDefaultPetRender(false, speech, null)).bodyHtml);
  assert.match(backToSettings, /accent-blue.*data-bubble-style="comic"/);

  console.log("pet-bubble-look tests passed.");
} finally {
  releaseStartupInstallLock();
  rmSync(userDataPath, { recursive: true, force: true });
}
