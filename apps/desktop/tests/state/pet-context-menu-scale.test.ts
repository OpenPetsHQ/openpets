/**
 * Catches regressions where right-clicking a pet omits the Size submenu,
 * misidentifies the currently checked scale option, or fails to update
 * the global pet and HUD scale preferences when an option is selected.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { register } from "node:module";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { petScaleOptions, type PetScaleValue } from "../../src/state/app-state-core.js";

const userDataPath = mkdtempSync(join(tmpdir(), "openpets-pet-context-menu-scale-"));
const fetchMenuState = { supported: false, active: false, blockedReason: undefined as string | undefined, ended: false };
Object.assign(globalThis, { openPetsFetchMenuTest: fetchMenuState });
const fetchMock = `data:text/javascript,${encodeURIComponent(`
  export function getPetFetchMenuState() { return globalThis.openPetsFetchMenuTest; }
  export function startPetFetch() { return Promise.resolve(); }
  export function endPetFetch() { globalThis.openPetsFetchMenuTest.ended = true; }
`)}`;
const electronMock = `data:text/javascript,${encodeURIComponent(`
  export class BrowserWindow {
    webContents = { on: () => {}, off: () => {}, send: () => {} };
    isDestroyed() { return false; }
    once() {}
  }
  export const app = { getVersion: () => "4.1.0", getPath: (name) => name === "userData" ? ${JSON.stringify(userDataPath)} : "" };
  export const clipboard = { readText: () => "", writeText: () => {} };
  export const dialog = { showOpenDialog: async () => ({ canceled: true, filePaths: [] }), showMessageBox: async () => ({ response: 0 }) };
  export const globalShortcut = { register: () => true, unregister: () => {}, unregisterAll: () => {} };
  export const ipcMain = { on: () => {}, off: () => {}, removeListener: () => {}, handle: () => {} };
  export const Menu = { buildFromTemplate: (template) => ({ popup: () => {} }) };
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
    if (specifier.endsWith("/pet-fetch.js") || specifier.endsWith("/pet-fetch.ts")) return { url: ${JSON.stringify(fetchMock)}, shortCircuit: true };
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);

const {
  getAppStateSnapshot,
  initializeAppState,
  releaseStartupInstallLock,
} = await import("../../src/state/state-store.js");

const {
  buildPetContextMenuTemplate,
  handlePetScaleChange,
} = await import("../../src/pets/pet-window-context-menu.js");
const { setPluginServiceForTests } = await import("../../src/plugins/plugin-service.js");

try {
  initializeAppState();

  // 1. Initial state: petScale defaults to Medium (0.75)
  assert.equal(getAppStateSnapshot().preferences.petScale, 0.75);

  // 2. Default pet context menu contains Size submenu with correct checkmarks
  const defaultMenu = await buildPetContextMenuTemplate({
    label: "Hide pet",
    click: () => {},
    companion: true,
  });

  const defaultSizeItem = defaultMenu.find((item) => Array.isArray(item.submenu) && item.label === "Size");
  const launcherMenu = defaultMenu.find((item) => item.label === "App launcher");
  assert.equal(launcherMenu, undefined, "empty app launcher is hidden from the right-click menu");
  assert.ok(defaultMenu.some((item) => typeof item.label === "string" && item.label.startsWith("Customize ")), "companion menu links directly to customizing this pet");
  assert.ok(defaultSizeItem, "default pet menu includes a submenu for Size");
  const defaultSubmenu = defaultSizeItem.submenu as Electron.MenuItemConstructorOptions[];
  assert.equal(defaultSubmenu.length, petScaleOptions.length, "size submenu contains all scale options");

  const mediumOption = defaultSubmenu.find((opt) => opt.label === "Medium");
  assert.ok(mediumOption, "Medium scale option is present");
  assert.equal(mediumOption.checked, true, "Medium option is initially checked");

  // Fetch is only offered when the appearance supports it; an active game can always end.
  assert.equal(defaultMenu.some((item) => typeof item.label === "string" && item.label.includes("etch")), false);
  fetchMenuState.supported = true;
  fetchMenuState.blockedReason = "fullscreen";
  const blockedMenu = await buildPetContextMenuTemplate({ label: "Hide pet", click: () => {}, companion: true });
  assert.equal(blockedMenu.find((item) => item.label === "Fetch paused for fullscreen")?.enabled, false, JSON.stringify(blockedMenu.map((item) => item.label)));
  fetchMenuState.active = true;
  fetchMenuState.supported = false;
  const activeMenu = await buildPetContextMenuTemplate({ label: "Hide pet", click: () => {}, companion: true });
  const endFetch = activeMenu.find((item) => item.label === "End fetch");
  assert.ok(endFetch && endFetch.enabled !== false);
  endFetch?.click?.({} as Electron.MenuItem, undefined, {} as Electron.KeyboardEvent);
  assert.equal(fetchMenuState.ended, true);
  fetchMenuState.active = false;
  fetchMenuState.supported = true;
  fetchMenuState.blockedReason = undefined;
  const readyMenu = await buildPetContextMenuTemplate({ label: "Hide pet", click: () => {}, companion: true });
  assert.equal(readyMenu.find((item) => item.label === "Play fetch")?.enabled, true);

  const hugeOption = defaultSubmenu.find((opt) => opt.label === "Huge");
  assert.ok(hugeOption, "Huge scale option is present");
  assert.equal(hugeOption.checked, false, "Huge option is initially unchecked");

  // 3. Selecting a different size option updates both global scales.
  if (typeof hugeOption.click === "function") {
    hugeOption.click({} as any, undefined as any, undefined as any);
  }
  assert.equal(getAppStateSnapshot().preferences.petScale, 1.25, "clicking Huge updates the global petScale preference");
  assert.equal(getAppStateSnapshot().preferences.hudScale, 1.7, "clicking Huge updates the global HUD scale preference");

  // 4. Next menu build reflects the newly selected size as checked
  const updatedDefaultMenu = await buildPetContextMenuTemplate({
    label: "Hide pet",
    click: () => {},
    companion: true,
  });
  const updatedSizeItem = updatedDefaultMenu.find((item) => Array.isArray(item.submenu) && item.label === "Size");
  const updatedSubmenu = updatedSizeItem?.submenu as Electron.MenuItemConstructorOptions[];
  const updatedHugeOption = updatedSubmenu.find((opt) => opt.label === "Huge");
  const updatedMediumOption = updatedSubmenu.find((opt) => opt.label === "Medium");
  assert.equal(updatedHugeOption?.checked, true, "Huge option is now checked");
  assert.equal(updatedMediumOption?.checked, false, "Medium option is no longer checked");

  // 5. Agent pet context menu also includes the Size submenu and reflects the same global preference
  const agentMenu = await buildPetContextMenuTemplate({
    label: "Close pet",
    click: () => {},
    petId: "fox",
  });
  const agentSizeItem = agentMenu.find((item) => Array.isArray(item.submenu) && item.label === "Size");
  assert.ok(agentSizeItem, "agent pet menu includes Size submenu");
  const agentSubmenu = agentSizeItem.submenu as Electron.MenuItemConstructorOptions[];
  const agentHugeOption = agentSubmenu.find((opt) => opt.label === "Huge");
  assert.equal(agentHugeOption?.checked, true, "agent pet menu reflects global Huge scale");

  // 6. Direct scale change through handlePetScaleChange updates preference across all stepped tiers
  handlePetScaleChange(0.35 as PetScaleValue);
  assert.equal(getAppStateSnapshot().preferences.petScale, 0.35, "handlePetScaleChange updates global preference to XS");
  assert.equal(getAppStateSnapshot().preferences.hudScale, 0.85, "XS pet size uses the minimum readable HUD scale (0.85)");

  handlePetScaleChange(0.5 as PetScaleValue);
  assert.equal(getAppStateSnapshot().preferences.petScale, 0.5, "handlePetScaleChange updates global preference to Small");
  assert.equal(getAppStateSnapshot().preferences.hudScale, 0.85, "Small pet size keeps the minimum readable HUD scale (0.85)");

  handlePetScaleChange(0.75 as PetScaleValue);
  assert.equal(getAppStateSnapshot().preferences.petScale, 0.75, "handlePetScaleChange updates global preference to Medium");
  assert.equal(getAppStateSnapshot().preferences.hudScale, 1.1, "Medium pet size uses the 1.1 HUD scale");

  handlePetScaleChange(1 as PetScaleValue);
  assert.equal(getAppStateSnapshot().preferences.petScale, 1, "handlePetScaleChange updates global preference to Large");
  assert.equal(getAppStateSnapshot().preferences.hudScale, 1.4, "Large pet size uses the 1.4 HUD scale");

  // 7. Companion menus expose every featured/top-level command; there is no
  // implicit eight-item cap on the rendered context menu.
  const manyTopLevelPlugins = Array.from({ length: 9 }, (_, index) => {
    const suffix = String(index + 1).padStart(2, "0");
    return {
      id: `plugin-${suffix}`,
      name: `Plugin ${suffix}`,
      version: "1.0.0",
      source: "catalog",
      enabled: true,
      approvedPermissions: [],
      commands: [{ id: "run", title: `Plugin ${suffix} action`, placement: "top", featured: true }],
    };
  });
  setPluginServiceForTests({
    getSnapshot: async () => ({ plugins: manyTopLevelPlugins }),
    runtime: { getPluginState: () => ({ commands: [], menuItems: [] }) },
    stop() {},
  } as never);
  // Every persistent companion (not only a legacy default window) offers the
  // global plugin actions, so a secondary pet's menu is never empty of them.
  const populatedDefaultMenu = await buildPetContextMenuTemplate({
    label: "Hide pet",
    click: () => {},
    companion: true,
    petId: "fox",
  });
  assert.deepEqual(
    populatedDefaultMenu
      .map((item) => item.label)
      .filter((label): label is string => typeof label === "string" && label.startsWith("Plugin ")),
    manyTopLevelPlugins.map((plugin) => `${plugin.name} action`),
    "all nine top-level plugin commands remain accessible from a companion menu",
  );

  // 8. Live root-level actions stay grouped per plugin, with a divider between
  // plugins, even when their priorities would interleave.
  const livePlugins = [
    {
      id: "timer",
      name: "Timer",
      version: "1.0.0",
      source: "catalog",
      enabled: true,
      approvedPermissions: [],
      commands: [
        { id: "pause", title: "Pause timer", placement: "top", priority: 3 },
        { id: "cancel", title: "Cancel timer", placement: "top", priority: 1 },
      ],
    },
    {
      id: "focus",
      name: "Focus",
      version: "1.0.0",
      source: "catalog",
      enabled: true,
      approvedPermissions: [],
      commands: [{ id: "end", title: "End focus session", placement: "top", priority: 2 }],
    },
  ];
  setPluginServiceForTests({
    getSnapshot: async () => ({ plugins: livePlugins }),
    runtime: { getPluginState: () => ({ commands: [], menuItems: [] }) },
    stop() {},
  } as never);
  const liveMenu = await buildPetContextMenuTemplate({
    label: "Hide pet",
    click: () => {},
    companion: true,
  });
  assert.deepEqual(
    liveMenu.slice(0, 5).map((item) => item.type === "separator" ? "---" : item.label),
    ["Pause timer", "Cancel timer", "---", "End focus session", "---"],
    "live root actions lead the companion menu, grouped per plugin and separated from pet actions",
  );
} finally {
  setPluginServiceForTests(null);
  Reflect.deleteProperty(globalThis, "openPetsFetchMenuTest");
  releaseStartupInstallLock();
  rmSync(userDataPath, { recursive: true, force: true });
}
