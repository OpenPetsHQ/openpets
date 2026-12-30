import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mock } from "node:test";
import { fileURLToPath } from "node:url";
import type { CompanionRecord, CompanionSnapshot } from "../../src/state/companion-state.js";
import { defaultPetAssistantPersonality } from "../../src/assistant/pet-assistant-personality.js";
import type { AgentPetWindowOptions, PetTransientDisplay } from "../../src/pets/pet-window.js";

if (Number(process.versions.node.split(".")[0]) < 22) {
  console.warn("Agent borrow test requires Node 22 module mocking.");
} else if (!process.execArgv.includes("--experimental-test-module-mocks")) {
  const result = spawnSync(process.execPath, ["--experimental-test-module-mocks", fileURLToPath(import.meta.url)], { stdio: "inherit" });
  assert.equal(result.status, 0, "agent borrow subprocess failed");
} else {
  const noop = () => {};
  const stub = (name: string, namedExports: Record<string, unknown>): void => {
    mock.module(new URL(`../../src/${name}.js`, import.meta.url), { namedExports });
  };
  class FakeWindow extends EventEmitter {
    visible = false;
    destroyed = false;
    constructor(readonly id: number, public position: { x: number; y: number }) { super(); }
    isDestroyed() { return this.destroyed; }
    isVisible() { return this.visible; }
    isMinimized() { return false; }
    getPosition() { return [this.position.x, this.position.y]; }
    setIgnoreMouseEvents() {}
    destroy() { this.destroyed = true; this.emit("closed"); }
  }
  const record = (id: string, visible: boolean): CompanionRecord => ({
    id, petId: `pet-${id}`, displayName: id, visible, roamingEnabled: false,
    position: { x: 1, y: 2 }, personality: defaultPetAssistantPersonality,
  });
  let snapshot: CompanionSnapshot = {
    primaryCompanionId: "a", companions: [record("a", true), record("b", true)], pluginPresenters: {},
  };
  let reconcile = () => {};
  const windows: FakeWindow[] = [];
  const options: AgentPetWindowOptions[] = [];
  const displays = new Map<number, PetTransientDisplay | null>();
  const needsYou = new Map<number, boolean>();
  const installed = [{ id: "pet-a", displayName: "A" }, { id: "pet-b", displayName: "B" }];
  mock.module("electron", { namedExports: { BrowserWindow: FakeWindow } });
  stub("state/state-store", {
    getAppStateSnapshot: () => ({ pets: { installed }, preferences: { petScale: 1, bubbleDurationScale: 1 } }),
  });
  stub("state/companions-state", {
    getCompanionSnapshot: () => snapshot,
    setCompanionDesktopPosition: noop,
    updateCompanion: (id: string, patch: Partial<CompanionRecord>) => {
      snapshot = { ...snapshot, companions: snapshot.companions.map((item) => item.id === id ? { ...item, ...patch } : item) };
      reconcile();
    },
  });
  stub("pets/default-pet-chat", {
    bindDefaultPetChatWindow: noop, collapseDefaultPetChat: noop,
    unbindDefaultPetChatWindow: noop, openDefaultPetCheckIn: noop,
  });
  stub("platform/display", {
    defaultPetWindowSize: { width: 200, height: 200 }, getAllDisplayKeys: () => [],
    findFreePetPosition: () => ({ x: 0, y: 0 }),
    getDefaultPetInitialPosition: () => ({ x: 0, y: 0 }), getDisplayKey: () => "display",
    getDisplayKeyForPosition: () => "display",
  });
  stub("pets/pet-motion-engine", {
    motionCancelExplicitMove: noop,
    motionHasPlay: () => false,
    motionMoveTo: () => Promise.resolve(),
    motionSetRoaming: noop,
    motionStop: noop,
  });
  stub("pets/pet-activities", { getPetReducedMotion: () => null });
  stub("pets/pet-roaming-controller", { registerRoamingPet: noop, unregisterRoamingPet: noop });
  stub("shared/logger", { debug: noop, info: noop, warn: noop });
  stub("i18n/index", { t: noop });
  stub("pets/pet-window", {
    applyPetBodyReaction: noop, clearTransientReaction: (display: PetTransientDisplay) => display, getCommittedCompanionAppearance: noop, getCompanionPresentation: noop,
    getCompanionSemanticState: () => null, setPetNeedsYou: (window: FakeWindow, needed: boolean) => { needsYou.set(window.id, needed); }, showPetHearts: noop,
    createPersistentPetWindow: (input: AgentPetWindowOptions) => {
      options.push(input);
      const window = new FakeWindow(windows.length + 1, input.position);
      windows.push(window);
      return window;
    },
    getSafeDefaultPetPosition: (position?: { x: number; y: number }) => position ?? { x: 0, y: 0 },
    getTransientDisplayDurationMs: () => 5000, getTransientReactionAnimationMs: () => null,
    hidePetWindow: (window: FakeWindow) => { window.visible = false; },
    isPetWindowDragging: () => false,
    loadPersistentPetContent: (window: FakeWindow, _id: string, _paused: boolean, display: PetTransientDisplay | null) => {
      displays.set(window.id, display);
      return Promise.resolve();
    },
    mergePetTransientDisplay: (_old: PetTransientDisplay | null, next: PetTransientDisplay) => next,
    readWindowPosition: (window: FakeWindow) => window.position,
    recoverPetMouseInterop: noop, setPetReactionState: noop,
    showPetWindowInactive: (window: FakeWindow) => { window.visible = true; },
  });
  stub("platform/window-position", {
    setWindowPosition: (window: FakeWindow, x: number, y: number) => { window.position = { x, y }; },
  });
  stub("platform/external-url-opener", { openExternalUrl: noop });
  stub("platform/confinement-manager", {
    clampToTerminalBounds: (point: unknown) => point,
    getEffectiveConfinementBounds: () => null,
    getConfinementState: () => ({ terminalOwnerPid: 42 }),
  });
  let focused = 0;
  stub("platform/terminal-focus", { focusTerminalWindow: () => { focused += 1; return Promise.resolve(); } });

  const carriers = await import("../../src/pets/companion-carriers.js");
  const agent = await import("../../src/pets/agent-pet-controller.js");
  const currentFocus = () => options[1].onFocusSessionWindow;
  reconcile = () => carriers.reconcileCompanionCarriers(snapshot, false);
  reconcile();
  const carrier = carriers.getCompanionCarrier("b");
  assert.ok(carrier);
  const window = carrier.getDefaultPetWindowForPlugins();
  assert.ok(window);
  assert.equal(windows.length, 2);
  assert.equal(agent.showAgentPet("pet-b"), true);
  assert.equal(carrier.getDefaultPetWindowForPlugins(), window);
  assert.equal(windows.length, 2);
  assert.equal(focused, 0);
  options[1].onFocusSessionWindow?.();
  assert.equal(focused, 1);
  agent.applyAgentPetSay("pet-b", "agent");
  carrier.applyExternalPetSay("newer");
  agent.clearAgentPetLeaseState("pet-b");
  assert.equal(displays.get(2)?.message, "newer");
  assert.equal(windows[1].destroyed, false);
  assert.equal(windows[1].visible, true);
  assert.equal(currentFocus(), undefined);

  const focusEvents: string[] = [];
  const removeOldFocus = carrier.registerAgentFocus(() => { focusEvents.push("old"); });
  const removeNewFocus = carrier.registerAgentFocus(() => { focusEvents.push("new"); });
  removeOldFocus();
  currentFocus()?.();
  assert.deepEqual(focusEvents, ["new"]);
  removeNewFocus();
  assert.equal(currentFocus(), undefined);

  agent.applyAgentPetSay("pet-b", "owned");
  agent.clearAgentPetLeaseState("pet-b");
  assert.equal(displays.get(2), null);

  // Giving a borrowed pet back is no news about the agent that was there before.
  carrier.applyExternalPetReaction("waiting");
  agent.applyAgentPetReaction("pet-b", "working");
  agent.clearAgentPetLeaseState("pet-b");
  assert.equal(needsYou.get(2), true, "an unanswered question is still open");
  agent.applyAgentPetReaction("pet-b", "waiting");
  carrier.acknowledgeAgentNeed();
  agent.clearAgentPetLeaseState("pet-b");
  assert.equal(needsYou.get(2), true, "seeing the borrower's question does not answer the first one");
  agent.applyAgentPetSay("pet-b", "borrowed");
  carrier.acknowledgeAgentNeed();
  agent.clearAgentPetLeaseState("pet-b");
  assert.equal(needsYou.get(2), false, "a question seen meanwhile stays seen");
  agent.applyAgentPetReaction("pet-b", "working");
  agent.clearAgentPetLeaseState("pet-b");
  assert.equal(needsYou.get(2), false, "a question seen before stays seen");

  snapshot = { ...snapshot, companions: snapshot.companions.map((item) => item.id === "b" ? { ...item, visible: false } : item) };
  reconcile();
  assert.equal(windows[1].visible, false);
  assert.equal(agent.showAgentPet("pet-b"), true);
  assert.equal(windows[1].visible, true);
  assert.equal(windows.length, 2);
  carrier.hideDefaultPet();
  assert.equal(windows[1].visible, false);
  assert.equal(agent.showAgentPet("pet-b"), false);
  agent.clearAgentPetLeaseState("pet-b");
  assert.equal(windows[1].visible, false);
  assert.equal(snapshot.companions.find((item) => item.id === "b")?.visible, false);
  assert.equal(windows[1].destroyed, false);
  carriers.reconcileCompanionCarriers(snapshot, true);
  assert.equal(agent.showAgentPet("pet-a"), false);
  agent.clearAgentPetLeaseState("pet-a");
  reconcile();
  carriers.disposeCompanionCarriers();
}
