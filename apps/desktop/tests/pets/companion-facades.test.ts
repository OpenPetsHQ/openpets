import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mock } from "node:test";
import { fileURLToPath } from "node:url";
import type { CompanionRecord, CompanionSnapshot } from "../../src/state/companion-state.js";
import { defaultPetAssistantPersonality } from "../../src/assistant/pet-assistant-personality.js";

if (Number(process.versions.node.split(".")[0]) < 22) {
  console.warn("Companion facade test requires Node 22 module mocking.");
} else if (!process.execArgv.includes("--experimental-test-module-mocks")) {
  const result = spawnSync(process.execPath, ["--experimental-test-module-mocks", fileURLToPath(import.meta.url)], { stdio: "inherit" });
  assert.equal(result.status, 0, "companion facade subprocess failed");
} else {
  const stub = (name: string, namedExports: Record<string, unknown>): void => {
    mock.module(new URL(`../../src/${name}.js`, import.meta.url), { namedExports });
  };
  const record = (id: string): CompanionRecord => ({
    id, petId: `pet-${id}`, displayName: id, visible: true, roamingEnabled: false,
    position: null, personality: defaultPetAssistantPersonality,
  });
  let snapshot: CompanionSnapshot = {
    primaryCompanionId: "a", companions: [record("a"), record("b")], pluginPresenters: {},
  };
  const carrier = (petId: string) => {
    const window = { id: petId };
    const arbiter = { id: petId };
    let shows = 0;
    let refreshes = 0;
    let destroyed = 0;
    return {
      window, arbiter,
      defaultPetBubbleArbiter: arbiter,
      getDefaultPetWindowForPlugins: () => window,
      getDefaultPetPaused: () => false,
      isDefaultPetVisible: () => true,
      showDefaultPet: () => { shows += 1; },
      syncDefaultCompanion: () => {},
      refreshDefaultPetContent: () => { refreshes += 1; },
      destroyDefaultPet: () => { destroyed += 1; },
      showCount: () => shows,
      refreshCount: () => refreshes,
      destroyCount: () => destroyed,
    };
  };
  const carriers = new Map<string, ReturnType<typeof carrier>>();
  let stateSnapshot = {
    pets: {
      installed: [
        { id: "pet-a", broken: false },
        { id: "pet-b", broken: false },
      ],
    },
  };
  stub("state/state-store", {
    getAppStateSnapshot: () => stateSnapshot,
  });
  stub("state/companions-state", {
    getCompanionSnapshot: () => snapshot,
    setCompanionDesktopPosition: () => {},
    updateCompanion: (id: string, patch: Partial<CompanionRecord>) => {
      snapshot = { ...snapshot, companions: snapshot.companions.map((item) => item.id === id ? { ...item, ...patch } : item) };
    },
  });
  stub("pets/companion-carrier", {
    createPetController: (port: { getPetId: () => string }) => {
      const id = port.getPetId() === "pet-a" ? "a" : "b";
      const entry = carrier(id);
      carriers.set(id, entry);
      return entry;
    },
  });
  stub("pets/default-pet-chat", {
    bindDefaultPetChatWindow: () => {},
    collapseDefaultPetChat: () => {},
    openDefaultPetCheckIn: () => {},
    unbindDefaultPetChatWindow: () => {},
  });
  stub("shared/shell-ui-port", { notifyDashboardRefresh: () => {} });
  stub("shared/logger", { error: () => {} });

  const companionCarriers = await import("../../src/pets/companion-carriers.js");
  assert.equal(companionCarriers.getDefaultPetWindowForPlugins(), null);
  assert.equal(companionCarriers.isDefaultPetVisible(), false);
  assert.equal(companionCarriers.getDefaultPetPaused(), false);
  assert.throws(() => companionCarriers.getDefaultPetBubbleArbiter(), /unavailable/);
  assert.equal(carriers.size, 0);

  companionCarriers.showDefaultPet();
  const a = carriers.get("a")!;
  const b = carriers.get("b")!;
  assert.ok(a && b);
  assert.equal(a.showCount(), 1);
  assert.equal(companionCarriers.getDefaultPetBubbleArbiter(), a.arbiter);
  companionCarriers.syncPinnedPets();
  assert.deepEqual(companionCarriers.getPinnedPetWindowIds(), ["pet-b"]);

  snapshot = { ...snapshot, primaryCompanionId: "b" };
  companionCarriers.syncPinnedPets("close");
  assert.equal(companionCarriers.getDefaultPetBubbleArbiter(), b.arbiter);
  assert.equal(companionCarriers.getDefaultPetWindowForPlugins(), b.window);
  assert.deepEqual(companionCarriers.getPinnedPetWindowIds(), ["pet-a"]);
  companionCarriers.refreshPinnedPetContent("pet-a");
  assert.equal(a.refreshCount(), 1);

  companionCarriers.unpinPinnedPet("pet-a");
  assert.equal(snapshot.companions[0]?.visible, false);
  assert.deepEqual(companionCarriers.getPinnedPetWindowIds(), []);
  assert.equal(a.destroyCount(), 0);
  companionCarriers.closeAllPinnedPets();
  companionCarriers.destroyDefaultPet();
  assert.equal(a.destroyCount(), 1);
  assert.equal(b.destroyCount(), 1);
}
