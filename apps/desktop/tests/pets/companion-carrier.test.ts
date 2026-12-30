import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mock } from "node:test";
import { fileURLToPath } from "node:url";
import type { BrowserWindow } from "electron";
import type { PetControllerPort } from "../../src/pets/companion-carrier.js";
import type { AgentPetWindowOptions, PetTransientDisplay } from "../../src/pets/pet-window.js";

if (Number(process.versions.node.split(".")[0]) < 22) {
  console.warn("Carrier isolation test requires Node 22 module mocking.");
} else if (!process.execArgv.includes("--experimental-test-module-mocks")) {
  const result = spawnSync(process.execPath, ["--experimental-test-module-mocks", fileURLToPath(import.meta.url)], { stdio: "inherit" });
  assert.equal(result.status, 0, "carrier isolation subprocess failed");
} else {
  const noop = () => {};
  const stub = (name: string, namedExports: Record<string, unknown>): void => {
    mock.module(new URL(`../../src/${name}.js`, import.meta.url), { namedExports });
  };
  class FakeWindow extends EventEmitter {
    destroyed = false;
    visible = false;
    size = { width: 340, height: 420 };
    constructor(readonly id: number, public position: { x: number; y: number }) { super(); }
    isDestroyed() { return this.destroyed; }
    isVisible() { return this.visible; }
    isMinimized() { return false; }
    getBounds() { return { ...this.position, ...this.size }; }
    setIgnoreMouseEvents() {}
    destroy() { this.destroyed = true; this.emit("closed"); }
  }
  const windows: FakeWindow[] = [];
  const options: AgentPetWindowOptions[] = [];
  const renders: Array<{ window: FakeWindow; petId: string; display?: { readonly reaction?: string; readonly suppressReactionMessage?: boolean } | null }> = [];
  const motions: string[] = [];
  const appliedReactions: string[] = [];
  const needsYou: boolean[] = [];
  const hearts: string[] = [];
  let heldState: string | null = null;
  let artworkReady = false;
  const performed: string[] = [];
  const movedPositions: Array<{ window: FakeWindow; x: number; y: number }> = [];
  let primary = "a";
  let speechBubblesEnabled = true;
  let reducedMotion: boolean | null = false;
  let selectedChat: BrowserWindow | null = null;

  mock.module("electron", { namedExports: { BrowserWindow: FakeWindow } });
  stub("state/state-store", {
    getAppStateSnapshot: () => ({
      preferences: { defaultPetId: primary, petScale: 1, bubbleDurationScale: 1, speechBubblesEnabled },
      pets: { installed: [{ id: "a", displayName: "A" }, { id: "b", displayName: "B" }] },
    }),
  });
  stub("platform/display", {
    defaultPetWindowSize: { width: 340, height: 420 }, getAllDisplayKeys: () => [],
    getDefaultPetInitialPosition: () => ({ x: 0, y: 0 }),
    getDisplayKey: () => "display", getDisplayKeyForPosition: () => "display",
  });
  stub("pets/pet-motion-engine", {
    motionCancelExplicitMove: noop,
    motionHasPlay: () => false,
    motionMoveTo: (id: string) => { motions.push(id); return Promise.resolve(); },
    motionSetRoaming: noop,
    motionStop: noop,
  });
  stub("pets/pet-activities", { getPetReducedMotion: () => reducedMotion });
  stub("pets/pet-roaming-controller", { registerRoamingPet: noop, unregisterRoamingPet: noop });
  stub("shared/logger", { debug: noop, info: noop, warn: noop });
  stub("i18n/index", { t: noop });
  stub("pets/pet-window", {
    applyPetBodyReaction: (_window: FakeWindow, reaction: string) => { appliedReactions.push(reaction); },
    clearTransientReaction: noop,
    getCommittedCompanionAppearance: () => (artworkReady ? { capabilities: { available: true } } : null),
    getCompanionPresentation: () => ({
      perform: async (_owner: unknown, actionId: string) => {
        performed.push(actionId);
        return { status: "completed" };
      },
      holdState: async (_owner: unknown, state: string) => {
        heldState = state;
        return { release: async () => { heldState = null; } };
      },
    }),
    getCompanionSemanticState: () => heldState,
    setPetNeedsYou: (_window: FakeWindow, needed: boolean) => { needsYou.push(needed); },
    showPetHearts: (_window: FakeWindow, reason: string) => { hearts.push(reason); },
    createPersistentPetWindow: (input: AgentPetWindowOptions) => {
      options.push(input);
      const window = new FakeWindow(windows.length + 1, input.position);
      windows.push(window);
      return window;
    },
    getSafeDefaultPetPosition: (position?: { x: number; y: number }) => position ?? { x: 0, y: 0 },
    getTransientDisplayDurationMs: () => 1000,
    getTransientReactionAnimationMs: () => null,
    hidePetWindow: (window: FakeWindow) => { window.visible = false; },
    isPetWindowDragging: () => false,
    loadPersistentPetContent: (window: FakeWindow, petId: string, _paused: boolean, display?: { readonly reaction?: string; readonly suppressReactionMessage?: boolean } | null) => {
      renders.push({ window, petId, display });
      return Promise.resolve();
    },
    mergePetTransientDisplay: (_current: PetTransientDisplay | null, next: PetTransientDisplay) => ({ ...next }),
    readWindowPosition: (window: FakeWindow) => {
      if (window.size.width > 340 || window.size.height > 420) {
        return {
          x: Math.round(window.position.x + (window.size.width - 340) / 2),
          y: Math.round(window.position.y + (window.size.height - 420)),
        };
      }
      return window.position;
    },
    recoverPetMouseInterop: noop, setPetReactionState: noop,
    showPetWindowInactive: (window: FakeWindow) => { window.visible = true; },
  });
  stub("platform/window-position", {
    setWindowPosition: (window: FakeWindow, x: number, y: number) => {
      movedPositions.push({ window, x, y });
      window.position = { x, y };
    },
  });
  stub("platform/external-url-opener", { openExternalUrl: noop });

  const { createPetController } = await import("../../src/pets/companion-carrier.js");
  const saved: Record<string, Array<{ x: number; y: number }>> = { a: [], b: [] };
  const makePort = (petId: "a" | "b", x: number): PetControllerPort => ({
    getPetId: () => petId,
    motionHandleId: `carrier:${petId}`,
    getPositionState: () => ({ position: { x, y: 0 } }),
    recordPosition: (position) => { saved[petId].push(position); },
    resetPosition: noop,
    setVisibleIntent: noop,
    getVisibleIntent: () => true,
    shouldShowForExternalEvent: (_visible, paused) => !paused,
    bindChatWindow: (window) => { selectedChat = window; },
    collapseChatWindow: noop,
    unbindChatWindow: (window) => { if (selectedChat === window) selectedChat = null; },
    openManagerCheckIn: noop,
  });
  const first = createPetController(makePort("a", 10));
  const second = createPetController(makePort("b", 20));
  first.showDefaultPet();
  second.showDefaultPet();
  assert.deepEqual(windows.map((window) => window.position.x), [10, 20]);

  // A pet that was just added waits for its artwork before it waves.
  first.greetOnArrival();
  assert.deepEqual(performed, []);
  artworkReady = true;
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.deepEqual(performed, ["greet"]);

  speechBubblesEnabled = false;
  assert.deepEqual(first.applyExternalPetSay("Hidden text", "success"), { shown: false, reason: "disabled" });
  assert.equal(appliedReactions.at(-1), "success", "a hidden speech bubble still applies its requested reaction");
  assert.equal(renders.at(-1)?.display?.reaction, "success", "a hidden speech bubble still applies its requested reaction");
  assert.equal(renders.at(-1)?.display?.suppressReactionMessage, undefined, "a hidden speech bubble does not mark voice input active");
  assert.deepEqual(first.applyExternalPetShowMedia({ mediaPath: "preview.webp", reaction: "waving" }), { shown: false, reason: "disabled" });
  assert.equal(appliedReactions.at(-1), "waving", "a hidden media bubble still applies its requested reaction");
  assert.equal(renders.at(-1)?.display?.reaction, "waving", "a hidden media bubble still applies its requested reaction");
  assert.equal(renders.at(-1)?.display?.suppressReactionMessage, undefined, "a hidden media bubble does not mark voice input active");
  speechBubblesEnabled = true;
  primary = "b";
  first.refreshDefaultPetContent();
  assert.equal(renders.at(-1)?.petId, "a");
  assert.equal(renders.at(-1)?.window, windows[0]);
  windows[0].position = { x: 33, y: 44 };
  windows[0].emit("move");
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.deepEqual(saved.a.at(-1), { x: 33, y: 44 });
  assert.deepEqual(saved.b, []);
  await second.applyExternalPetWander({});
  assert.deepEqual(motions, ["carrier:b"]);

  first.setDefaultPetPaused(true);
  assert.equal(second.getDefaultPetPaused(), false);
  second.setDefaultPetPaused(true);
  const callbacks = { onAction: noop, onSubmit: noop, onDismiss: noop };
  first.defaultPetBubbleArbiter.show("first", { text: "first", priority: "normal", sticky: true }, callbacks);
  second.defaultPetBubbleArbiter.show("second", { text: "second", priority: "normal", sticky: true }, callbacks);
  assert.equal(first.getDefaultPetPluginBubbles()?.transient?.bubble.text, "first");
  assert.equal(second.getDefaultPetPluginBubbles()?.transient?.bubble.text, "second");
  first.defaultPetBubbleArbiter.clearPlugin("first");
  first.destroyDefaultPet();
  assert.equal(selectedChat, windows[1] as unknown as BrowserWindow);
  assert.equal(windows[1].destroyed, false);
  const stale = new FakeWindow(3, { x: 0, y: 0 });
  options[0].onWindowReplaced?.(stale as unknown as BrowserWindow);
  assert.equal(stale.destroyed, true);
  assert.equal(selectedChat, windows[1] as unknown as BrowserWindow);
  second.defaultPetBubbleArbiter.clearPlugin("second");
  second.destroyDefaultPet();

  const third = createPetController(makePort("a", 30));
  third.showDefaultPet();
  const closed: string[] = [];
  const makeCallbacks = (name: string, throws = false) => ({
    onAction: noop,
    onSubmit: noop,
    onDismiss: () => {
      closed.push(name);
      third.showDefaultPet();
      if (throws) throw new Error("dismiss callback failed");
    },
  });
  const current = third.defaultPetBubbleArbiter.show("one", { text: "current", priority: "normal", durationMs: 20 }, makeCallbacks("current", true));
  const queued = third.defaultPetBubbleArbiter.show("two", { text: "queued", priority: "normal" }, makeCallbacks("queued"));
  const pinned = third.defaultPetBubbleArbiter.show("three", { text: "pinned", priority: "normal", pin: true, durationMs: 20 }, makeCallbacks("pinned"));
  const windowCount = windows.length;
  third.destroyDefaultPet();
  third.destroyDefaultPet();
  await current.update({ text: "late", priority: "normal" });
  await queued.pin();
  await pinned.unpin();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual(closed.sort(), ["current", "pinned", "queued"]);
  assert.equal(windows.length, windowCount);
  assert.equal(windows.at(-1)?.destroyed, true);
  assert.throws(() => third.defaultPetBubbleArbiter.show("late", { text: "late", priority: "normal" }, makeCallbacks("late")), /disposed/);

  // Regression: syncing a persisted collapsed position while the carrier is expanded
  // (e.g. breathing session 460x599) must not write collapsed coordinates back into
  // the expanded window and trigger a self-amplifying drift to the bottom-right corner.
  const fourth = createPetController(makePort("a", 800));
  fourth.showDefaultPet();
  const sessionWin = windows.at(-1)!;
  sessionWin.size = { width: 460, height: 599 };
  sessionWin.position = { x: 862, y: 234 };
  movedPositions.length = 0;
  saved.a.length = 0;

  sessionWin.emit("move");
  await new Promise((resolve) => setTimeout(resolve, 200));
  const persistedCollapsed = saved.a.at(-1)!;
  assert.deepEqual(persistedCollapsed, { x: 922, y: 413 });

  const baseRecord = {
    id: "comp-1",
    petId: "a",
    displayName: "Tony",
    visible: true,
    roamingEnabled: false,
    position: { x: 800, y: 324 },
    personality: {
      petName: "Tony",
      tone: "Warm and clear",
      style: "Friendly, grounded, and helpful.",
      ownerAddress: "there",
      responseLength: "balanced" as const,
    },
  };
  fourth.syncDefaultCompanion({ ...baseRecord, position: persistedCollapsed }, baseRecord, false);
  assert.equal(movedPositions.length, 0, "echoed persisted collapsed position must not move the expanded window");
  assert.deepEqual(sessionWin.position, { x: 862, y: 234 });

  // External position updates (e.g. reset position) while expanded must convert
  // collapsed coordinates into expanded window coordinates.
  fourth.syncDefaultCompanion({ ...baseRecord, position: { x: 500, y: 400 } }, { ...baseRecord, position: persistedCollapsed }, false);
  assert.equal(movedPositions.length, 1);
  assert.deepEqual(sessionWin.position, { x: 440, y: 221 });
  fourth.destroyDefaultPet();

  // Agents never report "idle": the end of a turn is what puts the body back at rest.
  const fifth = createPetController(makePort("a", 0));
  fifth.showDefaultPet();
  fifth.applyExternalPetReaction("working");
  assert.equal(fifth.sleeper.restState(), "busy", "a pet does not doze off next to a working agent");
  appliedReactions.length = 0;
  fifth.applyExternalPetReaction("success");
  assert.deepEqual(appliedReactions, ["idle", "success"], "the body returns to rest and then celebrates");
  assert.equal(fifth.sleeper.restState(), "free");

  // A waiting agent raises the sign; a click on the pet means the user has seen it.
  fifth.applyExternalPetReaction("waiting");
  assert.equal(needsYou.at(-1), true);
  assert.equal(fifth.sleeper.restState(), "busy");
  fifth.acknowledgeAgentNeed();
  assert.equal(needsYou.at(-1), false);

  const nap = await fifth.sleeper.fallAsleep();
  assert.equal(fifth.sleeper.restState(), "resting");
  await nap.release();
  fifth.sleeper.welcomeBack();
  assert.deepEqual(hearts, ["welcome"]);
  reducedMotion = true;
  assert.equal(fifth.sleeper.restState(), "busy", "reduced motion keeps the pet as it is");
  fifth.destroyDefaultPet();
}
