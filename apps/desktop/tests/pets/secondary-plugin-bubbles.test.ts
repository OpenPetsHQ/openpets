import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { spawnSync } from "node:child_process";
import { mock } from "node:test";
import { fileURLToPath } from "node:url";
import { PetBubbleArbiter } from "../../src/pets/plugin-bubble-arbiter.js";

if (!process.execArgv.includes("--experimental-test-module-mocks")) {
  const result = spawnSync(process.execPath, ["--experimental-test-module-mocks", fileURLToPath(import.meta.url)], { stdio: "inherit" });
  assert.equal(result.status, 0);
} else {
  const stub = (name: string, namedExports: Record<string, unknown>) => mock.module(new URL(`../../src/${name}.js`, import.meta.url), { namedExports });
  const noop = () => {};
  const records = [{ id: "a", visible: true }, { id: "b", visible: true }];
  let primary = "a";
  const movement: string[] = [];
  const displayed: Record<string, string | null> = {};
  const makeCarrier = (id: string) => {
    const window = Object.assign(new EventEmitter(), { isDestroyed: () => false, getPosition: () => [10, 20], getSize: () => [40, 50] });
    const arbiter = new PetBubbleArbiter({ present: (slot, content) => { displayed[`${id}:${slot}`] = content?.bubble.text ?? null; } });
    let present = true;
    let shown = 0;
    return { window, defaultPetBubbleArbiter: arbiter, getDefaultPetWindowForPlugins: () => present ? window : null, getDefaultPetPaused: () => false, refreshDefaultPetContent: noop, showDefaultPet: () => { shown++; }, hideDefaultPet: noop, setPresent: (value: boolean) => { present = value; }, showCount: () => shown };
  };
  const a = makeCarrier("a");
  const b = makeCarrier("b");
  const carriers = new Map([["a", a], ["b", b]]);
  stub("state/state-store", { getAppStateSnapshot: () => ({ companions: { primaryCompanionId: primary, companions: records } }) });
  stub("pets/companion-carriers", { getCompanionCarrier: (id: string) => carriers.get(id), listCompanionCarriers: () => [...carriers] });
  stub("platform/display", { defaultPetWindowSize: { width: 40, height: 50 }, getDefaultPetInitialPosition: () => ({ x: 0, y: 0 }) });
  stub("pets/pet-motion-engine", {
    motionCancelMove: noop, motionClearOwner: noop, motionClearAutomaticMovementForOwner: noop,
    motionMoveTo: async (id: string) => { movement.push(id); }, motionSetAutomaticMovement: noop,
    motionSetFollowCursor: noop, motionSetPhysics: noop,
  });
  stub("pets/pet-window", { isPetWindowDragging: () => false, setPetWindowScale: noop });
  const registry = await import("../../src/plugins/plugin-pet-registry.js");
  const owner = { pluginId: "one", generation: 1 };
  await registry.movePluginPetBy("b", { x: 5, y: 0 }, owner);
  primary = "b";
  await registry.movePluginPetBy("b", { x: 5, y: 0 }, owner);
  assert.deepEqual(movement, ["b", "b"]);
  assert.deepEqual(registry.getPluginPetState("b"), { position: { x: 10, y: 20 }, bounds: { x: 10, y: 20, width: 40, height: 50 }, visible: true, dragging: false });
  assert.throws(() => registry.getPluginPetState("default"), /not available/);
  const callbacks = { onAction: noop, onSubmit: noop, onDismiss: noop };
  a.defaultPetBubbleArbiter.show("one", { text: "first", priority: "normal", pin: true }, callbacks);
  b.defaultPetBubbleArbiter.show("one", { text: "second", priority: "normal", pin: true }, callbacks);
  registry.clearPluginPetsForPlugin("one");
  assert.equal(displayed["a:pinned"], null);
  assert.equal(displayed["b:pinned"], null);
  const dispose = registry.onPluginPetTick("b", noop);
  assert.equal(b.window.listenerCount("closed"), 1);
  b.window.emit("closed");
  assert.equal(b.window.listenerCount("closed"), 0);
  dispose();
  records[1]!.visible = false;
  b.setPresent(false);
  assert.deepEqual(registry.getPluginPetState("b"), { position: { x: 0, y: 0 }, bounds: { x: 0, y: 0, width: 40, height: 50 }, visible: false, dragging: false });
  registry.showPluginPet("b");
  assert.equal(b.showCount(), 1);
  registry.cancelPluginPetMove("b", owner);
  assert.equal("spawnPluginPet" in registry, false);
  assert.equal("closePluginPet" in registry, false);
}
