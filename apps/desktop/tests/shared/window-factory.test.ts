import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { BrowserWindowConstructorOptions, HandlerDetails, WindowOpenHandlerResponse } from "electron";

import {
  buildHardenedBrowserWindowOptions,
  createHardenedWindowWithCtor,
  type HardenedBrowserWindowOptions,
  type HardenedWebContentsTarget,
  type HardenedWindowGuardTarget,
} from "../../src/shared/window-factory-core.js";

class MockWebContents extends EventEmitter implements HardenedWebContentsTarget {
  windowOpenHandler: ((details: HandlerDetails) => WindowOpenHandlerResponse) | null = null;

  setWindowOpenHandler(handler: (details: HandlerDetails) => WindowOpenHandlerResponse): void {
    this.windowOpenHandler = handler;
  }
}

class MockBrowserWindow extends EventEmitter implements HardenedWindowGuardTarget {
  readonly id = 42;
  readonly webContents = new MockWebContents();
  menuSetTo: null | undefined = undefined;

  constructor(readonly options: BrowserWindowConstructorOptions) {
    super();
  }

  setMenu(menu: null): void {
    this.menuSetTo = menu;
  }
}

// 1. Security-critical webPreferences flags cannot be relaxed by callers.
const unsafeInput = {
  width: 320,
  height: 240,
  webPreferences: {
    preload: "/app/preload.cjs",
    nodeIntegration: true,
    contextIsolation: false,
    sandbox: false,
    webSecurity: false,
  },
} as unknown as HardenedBrowserWindowOptions;

const hardened = buildHardenedBrowserWindowOptions(unsafeInput);
assert.equal(hardened.webPreferences?.preload, "/app/preload.cjs");
assert.equal(hardened.webPreferences?.nodeIntegration, false);
assert.equal(hardened.webPreferences?.contextIsolation, true);
assert.equal(hardened.webPreferences?.sandbox, true);
assert.equal(hardened.webPreferences?.webSecurity, true);

// 2. Default policy hides menu when requested, denies popups/navigations/redirects, and logs crashes.
const logs: Array<{ level: string; scope: string; message: string; fields: Record<string, unknown> }> = [];
let blockedNavUrl = "";
let blockedRedirectUrl = "";
let goneReason = "";
let unresponsiveCalled = false;

const defaultWin = createHardenedWindowWithCtor(
  MockBrowserWindow,
  { width: 200, height: 100 },
  {
    label: "test-default",
    logScope: "ui",
    hideMenu: true,
    onNavigationBlocked: (url) => { blockedNavUrl = url; },
    onRedirectBlocked: (url) => { blockedRedirectUrl = url; },
    onRenderProcessGone: (_event, details) => { goneReason = details.reason; },
    onUnresponsive: () => { unresponsiveCalled = true; },
    onLog: (level, scope, message, fields) => logs.push({ level, scope, message, fields }),
  },
);

assert.equal(defaultWin.menuSetTo, null);
assert.deepEqual(defaultWin.webContents.windowOpenHandler?.({ url: "https://evil.example" } as HandlerDetails), { action: "deny" });

let navPrevented = false;
defaultWin.webContents.emit("will-navigate", { preventDefault: () => { navPrevented = true; } }, "https://evil.example/nav");
assert.equal(navPrevented, true);
assert.equal(blockedNavUrl, "https://evil.example/nav");

let redirectPrevented = false;
defaultWin.webContents.emit("will-redirect", { preventDefault: () => { redirectPrevented = true; } }, "https://evil.example/redir");
assert.equal(redirectPrevented, true);
assert.equal(blockedRedirectUrl, "https://evil.example/redir");

defaultWin.webContents.emit("render-process-gone", {}, { reason: "crashed", exitCode: 1 });
assert.equal(goneReason, "crashed");
assert.equal(logs.some((entry) => entry.level === "error" && entry.message === "window render-process-gone" && entry.fields.label === "test-default"), true);

defaultWin.emit("unresponsive");
assert.equal(unresponsiveCalled, true);
assert.equal(logs.some((entry) => entry.level === "warn" && entry.message === "window unresponsive" && entry.fields.windowId === 42), true);

// 3. Explicit navigation/window-open overrides are respected when provided.
const openedPopups: string[] = [];
const allowedWin = createHardenedWindowWithCtor(
  MockBrowserWindow,
  { width: 400, height: 300 },
  {
    label: "test-allowed",
    allowNavigation: (url) => url.startsWith("file://"),
    allowRedirect: (url) => url === "file:///safe.html",
    onWindowOpen: ({ url }) => {
      openedPopups.push(url);
      return { action: "deny" };
    },
  },
);

let allowedNavPrevented = false;
allowedWin.webContents.emit("will-navigate", { preventDefault: () => { allowedNavPrevented = true; } }, "file:///ok.html");
assert.equal(allowedNavPrevented, false);

let disallowedNavPrevented = false;
allowedWin.webContents.emit("will-navigate", { preventDefault: () => { disallowedNavPrevented = true; } }, "https://remote.example");
assert.equal(disallowedNavPrevented, true);

let allowedRedirectPrevented = false;
allowedWin.webContents.emit("will-redirect", { preventDefault: () => { allowedRedirectPrevented = true; } }, "file:///safe.html");
assert.equal(allowedRedirectPrevented, false);

allowedWin.webContents.windowOpenHandler?.({ url: "https://study.example" } as HandlerDetails);
assert.deepEqual(openedPopups, ["https://study.example"]);

console.log("Hardened BrowserWindow factory tests passed.");
