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
  const carrier = (id: string) => {
    const window = { id };
    const arbiter = { id };
    let shows = 0;
    let refreshes = 0;
    return {
      window, arbiter,
      defaultPetBubbleArbiter: arbiter,
      getDefaultPetWindowForPlugins: () => window,
      getDefaultPetPaused: () => false,
      isDefaultPetVisible: () => true,
      showDefaultPet: () => { shows += 1; },
      refreshDefaultPetContent: () => { refreshes += 1; },
      showCount: () => shows,
      refreshCount: () => refreshes,
    };
  };
  const a = carrier("a");
  const b = carrier("b");
  let active = false;
  let disposals = 0;
  let reconciles = 0;
  stub("state/companions-state", {
    getCompanionSnapshot: () => snapshot,
    updateCompanion: (id: string, patch: Partial<CompanionRecord>) => {
      snapshot = { ...snapshot, companions: snapshot.companions.map((item) => item.id === id ? { ...item, ...patch } : item) };
    },
  });
  stub("pets/companion-carriers", {
    getPrimaryCompanionCarrier: () => active ? (snapshot.primaryCompanionId === "a" ? a : b) : undefined,
    listCompanionCarriers: () => active ? [["a", a], ["b", b]] : [],
    reconcileCompanionCarriers: () => { active = true; reconciles += 1; },
    disposeCompanionCarriers: () => { if (active) disposals += 1; active = false; },
  });
  stub("lan/lan-controller", { isDefaultPetAwayForLan: () => false });
  stub("shared/logger", { error: () => {} });
  stub("control-center/windows", { broadcastDashboardRefresh: () => {} });

  const primary = await import("../../src/pets/default-pet-controller.js");
  const secondary = await import("../../src/pets/pinned-pet-controller.js");
  assert.equal(primary.getDefaultPetWindowForPlugins(), null);
  assert.equal(primary.isDefaultPetVisible(), false);
  assert.equal(primary.getDefaultPetPaused(), false);
  assert.throws(() => primary.getDefaultPetBubbleArbiter(), /unavailable/);
  assert.equal(reconciles, 0);
  primary.showDefaultPet();
  assert.equal(reconciles, 1);
  assert.equal(a.showCount(), 1);
  assert.equal(primary.getDefaultPetBubbleArbiter(), a.arbiter);
  secondary.syncPinnedPets();
  assert.deepEqual(secondary.getPinnedPetWindowIds(), ["pet-b"]);

  snapshot = { ...snapshot, primaryCompanionId: "b" };
  secondary.syncPinnedPets("close");
  assert.equal(primary.getDefaultPetBubbleArbiter(), b.arbiter);
  assert.equal(primary.getDefaultPetWindowForPlugins(), b.window);
  assert.deepEqual(secondary.getPinnedPetWindowIds(), ["pet-a"]);
  secondary.refreshPinnedPetContent("pet-a");
  assert.equal(a.refreshCount(), 1);

  secondary.unpinPinnedPet("pet-a");
  assert.equal(snapshot.companions[0]?.visible, false);
  assert.deepEqual(secondary.getPinnedPetWindowIds(), []);
  assert.equal(disposals, 0);
  secondary.closeAllPinnedPets();
  primary.destroyDefaultPet();
  assert.equal(disposals, 1);
}
