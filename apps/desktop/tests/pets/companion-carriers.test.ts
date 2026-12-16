import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mock } from "node:test";
import { fileURLToPath } from "node:url";
import type { BrowserWindow } from "electron";
import type { PetControllerPort } from "../../src/pets/companion-carrier.js";
import type { CompanionRecord, CompanionSnapshot } from "../../src/state/companion-state.js";
import { defaultPetAssistantPersonality } from "../../src/assistant/pet-assistant-personality.js";

if (Number(process.versions.node.split(".")[0]) < 22) {
  console.warn("Companion carrier adapter test requires Node 22 module mocking.");
} else if (!process.execArgv.includes("--experimental-test-module-mocks")) {
  const result = spawnSync(process.execPath, ["--experimental-test-module-mocks", fileURLToPath(import.meta.url)], { stdio: "inherit" });
  assert.equal(result.status, 0, "companion carrier adapter subprocess failed");
} else {
  const stub = (name: string, namedExports: Record<string, unknown>): void => {
    mock.module(new URL(`../../src/${name}.js`, import.meta.url), { namedExports });
  };
  const record = (id: string): CompanionRecord => ({
    id, petId: `pet-${id}`, displayName: id, visible: true, roamingEnabled: false,
    position: { x: id === "a" ? 10 : 20, y: 0 }, personality: defaultPetAssistantPersonality,
  });
  let snapshot: CompanionSnapshot = {
    primaryCompanionId: "a", companions: [record("a"), record("b")], pluginPresenters: {},
  };
  const writes: Array<{ id: string; patch: unknown }> = [];
  let selectedWindow: BrowserWindow | null = null;
  let collapseCount = 0;
  const ports = new Map<string, PetControllerPort>();
  const created: string[] = [];
  const destroyed: string[] = [];
  const effectiveVisibility = new Map<string, boolean>();
  const previous: Array<{ id: string; prior: string | undefined; away: boolean }> = [];
  const installed = [{ id: "pet-a", broken: false }, { id: "pet-b", broken: false }];

  function updateCompanion(id: string, patch: Partial<CompanionRecord>): void {
    assert.ok(snapshot.companions.some((item) => item.id === id));
    writes.push({ id, patch });
    snapshot = {
      ...snapshot,
      companions: snapshot.companions.map((item) => item.id === id ? { ...item, ...patch } : item),
    };
  }

  stub("state/state-store", {
    getAppStateSnapshot: () => ({ pets: { installed } }),
  });
  stub("state/companions-state", {
    getCompanionSnapshot: () => snapshot,
    updateCompanion,
    setCompanionDesktopPosition: (id: string, position: { x: number; y: number }, displayKey?: string) => {
      const companion = snapshot.companions.find((item) => item.id === id);
      if (!companion) return;
      const perMonitorPositions = displayKey ? { ...companion.perMonitorPositions, [displayKey]: position } : undefined;
      updateCompanion(id, { position, perMonitorPositions });
    },
  });
  stub("pets/default-pet-chat", {
    bindDefaultPetChatWindow: (window: BrowserWindow) => { selectedWindow = window; },
    collapseDefaultPetChat: () => { collapseCount += 1; },
    unbindDefaultPetChatWindow: () => { selectedWindow = null; },
    openDefaultPetCheckIn: () => {},
  });
  stub("pets/companion-carrier", {
    createPetController: (port: PetControllerPort) => {
      const id = port.motionHandleId;
      ports.set(id, port);
      created.push(id);
      let window: BrowserWindow | null = null;
      return {
        syncDefaultCompanion: (item: CompanionRecord, old: CompanionRecord | null, away: boolean) => {
          previous.push({ id, prior: old?.id, away });
          effectiveVisibility.set(id, item.visible && !away);
          if (item.visible && !away && !window) {
            window = { id } as unknown as BrowserWindow;
            port.bindChatWindow(window);
          }
        },
        getDefaultPetWindowForPlugins: () => window,
        destroyDefaultPet: () => {
          port.recordPosition({ x: 99, y: 99 }, "display");
          if (window) port.unbindChatWindow(window);
          destroyed.push(id);
        },
      };
    },
  });

  const adapter = await import("../../src/pets/companion-carriers.js");
  assert.equal(adapter.getCompanionCarrier("a"), undefined);
  assert.equal(adapter.getPrimaryCompanionCarrier(), undefined);
  const earlyBorrow = adapter.borrowCompanionForPet("pet-a");
  assert.ok(earlyBorrow);
  earlyBorrow.release();
  adapter.reconcileCompanionCarriers(snapshot, false);
  const a = adapter.getCompanionCarrier("a");
  const b = adapter.getCompanionCarrier("b");
  assert.ok(a && b);
  const windowA = a.getDefaultPetWindowForPlugins();
  const windowB = b.getDefaultPetWindowForPlugins();
  assert.ok(windowA && windowB);
  assert.equal(selectedWindow, windowA);
  assert.deepEqual(created, ["a", "b"]);
  assert.equal(ports.get("a")?.getPetId(), "pet-a");
  assert.equal(ports.get("b")?.getPetId(), "pet-b");
  assert.deepEqual(ports.get("b")?.getPositionState(), { position: { x: 20, y: 0 } });

  snapshot = { ...snapshot, primaryCompanionId: "b" };
  adapter.reconcileCompanionCarriers(snapshot, true);
  assert.equal(adapter.getPrimaryCompanionCarrier(), b);
  assert.equal(selectedWindow, windowB);
  assert.equal(previous.at(-1)?.away, true);
  snapshot = { ...snapshot, primaryCompanionId: "a" };
  adapter.reconcileCompanionCarriers(snapshot, false);
  assert.equal(selectedWindow, windowA);
  assert.equal(a.getDefaultPetWindowForPlugins(), windowA);
  assert.equal(b.getDefaultPetWindowForPlugins(), windowB);
  assert.deepEqual(created, ["a", "b"]);
  assert.ok(collapseCount >= 2);
  assert.ok(previous.some((entry) => entry.id === "b" && entry.prior === "b"));

  const secondMonitor = "1920,0,1920x1080";
  const savedPosition = { x: 2055, y: 66 };
  ports.get("b")?.recordPosition(savedPosition, secondMonitor);
  assert.deepEqual(ports.get("b")?.getPositionState().perMonitorPositions?.[secondMonitor], savedPosition);
  assert.equal(ports.get("a")?.getPositionState().perMonitorPositions, undefined);
  ports.get("b")?.setVisibleIntent(false);
  assert.equal(ports.get("b")?.getVisibleIntent(), false);
  adapter.reconcileCompanionCarriers(snapshot, false);
  ports.get("b")?.setVisibleIntent(true);
  adapter.reconcileCompanionCarriers(snapshot, false);
  assert.equal(adapter.getCompanionCarrier("b"), b);
  assert.equal(b.getDefaultPetWindowForPlugins(), windowB);
  assert.equal(selectedWindow, windowA);

  const visibleBorrow = adapter.borrowCompanionForPet("pet-b");
  assert.ok(visibleBorrow);
  assert.equal(visibleBorrow.carrier, b);
  assert.equal(visibleBorrow.companionId, "b");
  assert.equal(b.getDefaultPetWindowForPlugins(), windowB);
  visibleBorrow.release();
  assert.equal(effectiveVisibility.get("b"), true);

  ports.get("b")?.setVisibleIntent(false);
  adapter.reconcileCompanionCarriers(snapshot, false);
  assert.equal(effectiveVisibility.get("b"), false);
  assert.equal(ports.get("b")?.shouldShowForExternalEvent(false, false), false);
  const firstBorrow = adapter.borrowCompanionForPet("pet-b");
  const secondBorrow = adapter.borrowCompanionForPet("pet-b");
  assert.ok(firstBorrow && secondBorrow);
  assert.equal(firstBorrow.carrier, b);
  assert.equal(secondBorrow.carrier, b);
  assert.equal(b.getDefaultPetWindowForPlugins(), windowB);
  assert.equal(effectiveVisibility.get("b"), true);
  assert.equal(snapshot.companions.find((item) => item.id === "b")?.visible, false);
  firstBorrow.release();
  firstBorrow.release();
  assert.equal(effectiveVisibility.get("b"), true);
  secondBorrow.release();
  assert.equal(effectiveVisibility.get("b"), false);
  const userChangedBorrow = adapter.borrowCompanionForPet("pet-b");
  assert.ok(userChangedBorrow);
  ports.get("b")?.setVisibleIntent(true);
  adapter.reconcileCompanionCarriers(snapshot, false);
  userChangedBorrow.release();
  assert.equal(effectiveVisibility.get("b"), true);
  assert.equal(snapshot.companions.find((item) => item.id === "b")?.visible, true);
  assert.deepEqual(created, ["a", "b"]);

  adapter.reconcileCompanionCarriers(snapshot, true);
  const awayBorrow = adapter.borrowCompanionForPet("pet-a");
  assert.ok(awayBorrow);
  assert.equal(effectiveVisibility.get("a"), false);
  awayBorrow.release();
  assert.equal(effectiveVisibility.get("a"), false);
  adapter.reconcileCompanionCarriers(snapshot, false);

  const removedBorrow = adapter.borrowCompanionForPet("pet-b");
  assert.ok(removedBorrow);
  ports.get("b")?.setVisibleIntent(false);
  assert.equal(removedBorrow.isActive(), false);
  adapter.reconcileCompanionCarriers(snapshot, false);
  assert.equal(effectiveVisibility.get("b"), false);
  snapshot = { ...snapshot, companions: snapshot.companions.filter((item) => item.id !== "b") };
  const beforeRemoval = writes.length;
  adapter.reconcileCompanionCarriers(snapshot, false);
  assert.equal(adapter.getCompanionCarrier("b"), undefined);
  assert.deepEqual(destroyed, ["b"]);
  ports.get("b")?.resetPosition({ x: 8, y: 9 });
  ports.get("b")?.setVisibleIntent(true);
  assert.equal(writes.length, beforeRemoval);
  assert.equal(selectedWindow, windowA);
  removedBorrow.release();
  assert.equal(adapter.getCompanionCarrier("b"), undefined);

  const lateBorrow = adapter.borrowCompanionForPet("pet-a");
  assert.ok(lateBorrow);
  adapter.disposeCompanionCarriers();
  adapter.disposeCompanionCarriers();
  assert.deepEqual(destroyed, ["b", "a"]);
  assert.equal(selectedWindow, null);
  assert.deepEqual(adapter.listCompanionCarriers(), []);
  lateBorrow.release();
  assert.deepEqual(adapter.listCompanionCarriers(), []);
  adapter.reconcileCompanionCarriers(snapshot, false);
  assert.notEqual(adapter.getCompanionCarrier("a"), a);
  lateBorrow.release();
  assert.ok(adapter.getCompanionCarrier("a"));
  adapter.disposeCompanionCarriers();
}
