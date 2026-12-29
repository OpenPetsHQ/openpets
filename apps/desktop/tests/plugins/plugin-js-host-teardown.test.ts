import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Quitting the app destroys plugin windows before the plugin host is told to
 * stop. Electron then refuses to hand out a destroyed window's webContents, and
 * an error thrown here reaches the user as one crash dialog per plugin.
 */
const directory = mkdtempSync(join(tmpdir(), "openpets-plugin-js-host-"));

class FakeWebContents extends EventEmitter {
  destroyed = false;
  readonly session = new EventEmitter();
  setWindowOpenHandler(): void {}
  setWebRTCIPHandlingPolicy(): void {}
  isDestroyed(): boolean {
    return this.destroyed;
  }
  async executeJavaScript(): Promise<boolean> {
    if (this.destroyed) throw new TypeError("Object has been destroyed");
    return true;
  }
}

class FakeBrowserWindow extends EventEmitter {
  static readonly created: FakeBrowserWindow[] = [];
  readonly #contents = new FakeWebContents();
  constructor() {
    super();
    FakeBrowserWindow.created.push(this);
  }
  get webContents(): FakeWebContents {
    if (this.#contents.destroyed) throw new TypeError("Object has been destroyed");
    return this.#contents;
  }
  async loadURL(): Promise<void> {
    this.#contents.emit("did-finish-load");
  }
  isDestroyed(): boolean {
    return this.#contents.destroyed;
  }
  destroy(): void {
    this.#contents.destroyed = true;
    this.#contents.emit("destroyed");
  }
}

const fakeSession = {
  setPermissionRequestHandler() {},
  setPermissionCheckHandler() {},
  webRequest: { onBeforeRequest() {} },
  async setProxy() {},
  async clearStorageData() {},
  async clearCache() {},
};

const globals = globalThis as typeof globalThis & { __pluginHostElectron?: Record<string, unknown> };
globals.__pluginHostElectron = {
  app: { getAppPath: () => directory, getPath: () => directory, isPackaged: false },
  BrowserWindow: FakeBrowserWindow,
  ipcMain: { handle() {}, on() {}, off() {}, removeHandler() {} },
  session: { fromPartition: () => fakeSession },
  shell: {},
};

const electronMock = `data:text/javascript,${encodeURIComponent(`
  const fake = globalThis.__pluginHostElectron;
  export const { app, BrowserWindow, ipcMain, session, shell } = fake;
  export default fake;
`)}`;

register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === "electron") return { url: ${JSON.stringify(electronMock)}, shortCircuit: true };
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);

const { ElectronPluginJsHost } = await import("../../src/plugins/plugin-js-host.js");

try {
  const entryPath = join(directory, "index.js");
  writeFileSync(entryPath, "export default {};");
  const startOptions = { record: { id: "local.sample" }, manifest: {}, entryPath, onBroken: () => undefined };
  const host = new ElectronPluginJsHost();
  const plugin = await host.startPlugin(startOptions as unknown as Parameters<typeof host.startPlugin>[0]);

  const [window] = FakeBrowserWindow.created;
  assert.ok(window, "starting a plugin opens its hidden window");
  assert.doesNotThrow(() => window.destroy(), "a plugin window can close on its own when the app quits");
  assert.doesNotThrow(() => plugin.stop(), "a plugin can still be stopped after its window is gone");
} finally {
  rmSync(directory, { recursive: true, force: true });
}
