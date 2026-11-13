import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mock } from "node:test";
import { fileURLToPath } from "node:url";
import type { BrowserWindow } from "electron";

if (!process.execArgv.includes("--experimental-test-module-mocks")) {
  const source = fileURLToPath(import.meta.url);
  const loader: string[] = [];
  if (source.endsWith(".ts")) {
    for (let index = 0; index < process.execArgv.length; index++) {
      if (process.execArgv[index] === "--require" || process.execArgv[index] === "--import") {
        loader.push(process.execArgv[index], process.execArgv[++index]);
      }
    }
  }
  const result = spawnSync(process.execPath, ["--experimental-test-module-mocks", ...loader, source], { stdio: "inherit" });
  assert.equal(result.status, 0);
} else {
  const handlers = new Map<string, (event: { sender: { id: number } }, ...args: unknown[]) => unknown>();
  const windows = new Map<number, BrowserWindow>();
  let switching = false;
  const sent: Array<{ id: number; channel: string; payload: unknown }> = [];
  mock.module("electron", { namedExports: {
    app: { getAppPath: () => "/app" },
    BrowserWindow: { fromWebContents: (contents: { id: number }) => windows.get(contents.id) },
    ipcMain: {
      on: (channel: string, handler: (event: { sender: { id: number } }, ...args: unknown[]) => unknown) => handlers.set(channel, handler),
      handle: (channel: string, handler: (event: { sender: { id: number } }, ...args: unknown[]) => unknown) => handlers.set(channel, handler),
    },
    screen: { getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }) },
  } });
  const stub = (name: string, namedExports: Record<string, unknown>) => {
    const extension = import.meta.url.endsWith(".ts") ? "ts" : "js";
    mock.module(new URL(`../src/${name}.${extension}`, import.meta.url), { namedExports });
  };
  const noop = () => {};
  const preferences = {
    defaultPetId: "primary", petScale: 1, hudScale: 1, bubbleScale: 1, bubbleTheme: "light",
    waitingAnimationDurationMs: 1010, showChatButton: true, showTalkButton: true,
    petButtonsPosition: "right", petButtonsSize: "normal",
  };
  stub("app-state", {
    getAppStateSnapshot: () => ({ preferences, pets: { installed: [] } }),
    getCompanionSnapshot: () => ({ companions: [{ petId: "builtin", displayName: "Secondary" }] }),
    isPetFlippedHorizontally: () => false,
    markPetBroken: noop,
    resolveCompanionDisplayName: (name: string | undefined, fallback: string) => name || fallback,
  });
  stub("logger", { debug: noop, error: noop, warn: noop });
  stub("pet-assistant-host", {
    getPetAssistantConversationController: () => null,
    getPetAssistantConversationId: () => "selected",
    isPetAssistantConversationSwitching: () => switching,
    onPetAssistantConversationControllerChange: () => noop,
  });
  stub("pet-assistant-conversation", {
    createEmptyPetAssistantConversationSnapshot: (id: string) => ({ conversationId: id }),
    validateConversationMessageInput: (value: unknown) => value,
  });
  stub("voice-assistant-host", {
    endVoiceAssistant: noop, getVoiceAssistantSnapshot: () => ({ status: "idle" }),
    interruptVoiceAssistant: noop, muteVoiceAssistant: noop, onVoiceAssistantEvent: () => noop,
    retryVoiceAssistant: noop, startVoiceAssistant: noop, toggleVoiceAssistant: noop, unmuteVoiceAssistant: noop,
  });
  stub("manager-check-in-service", { getManagerCheckInService: () => ({ getPetSnapshot: () => ({}) }) });
  stub("pet-activities", { interruptPetActivity: noop });
  stub("pet-window", { applyLinuxPetWindowShapeWithExpansion: noop, refreshDefaultPetFocusPolicy: noop });
  stub("pet-wardrobe", { resolveRenderedPetOutfit: () => "default" });
  stub("i18n/index", { getActiveLocale: () => "en", getActiveLocaleLang: () => "en", t: (key: string) => key });
  stub("pet-atlas-validation", {
    validateCodexPetSpritesheet: noop,
    readPetActivitySpritesheet: async () => {
      throw new Error("This fixture declares no activity assets.");
    },
  });
  stub("installed-pet-layout", { readInstalledPetPackage: noop });
  stub("pet-motion-snapshot", { prepareInstalledMotionSnapshot: noop });
  stub("pet-motion-render", { createInstalledMotionRender: noop });

  const chat = await import("../src/default-pet-chat.js");
  const render = await import("../src/pet-window-render.js");
  const builtIn = await import("../src/built-in-pet.js");
  const companion = await render.createPersistentPetRenderContent(builtIn.builtInPet.id, false, null, null);
  assert.equal(companion.renderedPetId, builtIn.builtInPet.id);
  assert.match(companion.html, /data-pet-role="default"/);
  assert.equal(companion.displayName, "Secondary");
  assert.notEqual(companion.renderedPetId, preferences.defaultPetId);
  await assert.rejects(
    render.createPersistentPetRenderContent("missing-companion", false, null, null),
    /Cannot render persistent pet/,
  );

  function makeWindow(id: number): BrowserWindow {
    let bounds = { x: 100, y: 100, width: 200, height: 200 };
    const window = {
      id,
      isDestroyed: () => false,
      getBounds: () => bounds,
      setBounds: (next: typeof bounds) => { bounds = next; },
      setFocusable: noop, focus: noop, once: noop,
      webContents: {
        id, isDestroyed: () => false,
        send: (channel: string, payload: unknown) => sent.push({ id, channel, payload }),
      },
    } as unknown as BrowserWindow;
    windows.set(id, window);
    return window;
  }
  const a = makeWindow(1);
  const b = makeWindow(2);
  chat.bindPetCarrierSurface(b);
  chat.bindDefaultPetChatWindow(a);
  chat.installDefaultPetChatIpcHandlers();
  chat.getCarrierSessionTarget(b)?.open(300);
  assert.equal(chat.getCarrierPanelState(b), "expanded-session");
  assert.equal(chat.getCarrierPanelState(a), "collapsed");
  assert.equal(a.getBounds().width, 200);
  assert.ok(b.getBounds().width > 200);
  assert.throws(() => handlers.get("openpets:default-pet-chat-get-snapshot")?.({ sender: { id: 2 } }), /unexpected window/);
  assert.throws(() => handlers.get("openpets:default-pet-chat-get-voice-snapshot")?.({ sender: { id: 2 } }), /unexpected window/);
  assert.ok(handlers.get("openpets:default-pet-chat-get-snapshot")?.({ sender: { id: 1 } }));
  switching = true;
  assert.throws(() => handlers.get("openpets:default-pet-chat-get-snapshot")?.({ sender: { id: 1 } }), /unexpected window/);
  assert.equal(sent.some((entry) => entry.id === 2 && entry.channel === "openpets:default-pet-chat-event"), false);
  chat.getCarrierSessionTarget(b)?.close();
  chat.unbindDefaultPetChatWindow();
}
