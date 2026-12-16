import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mock } from "node:test";
import { fileURLToPath } from "node:url";

import { PetBubbleArbiter } from "../../src/pets/plugin-bubble-arbiter.js";

if (!process.execArgv.includes("--experimental-test-module-mocks")) {
  const result = spawnSync(process.execPath, ["--experimental-test-module-mocks", fileURLToPath(import.meta.url)], { stdio: "inherit" });
  assert.equal(result.status, 0);
} else {
  const records = [
    { id: "primary", petId: "cat", visible: true },
    { id: "secondary", petId: "dog", visible: true },
  ];
  const state = {
    companions: { companions: records, primaryCompanionId: "primary", pluginPresenters: { plugin: "secondary" } },
    pets: { installed: [{ id: "cat", broken: false }, { id: "dog", broken: false }] },
  };
  const presented: Record<string, string | null> = {};
  const windows = {
    primary: { isDestroyed: () => false },
    secondary: { isDestroyed: () => false },
  };
  let paused = false;
  let committed = true;
  const carriers = Object.fromEntries(Object.entries(windows).map(([id, window]) => [id, {
    getDefaultPetPaused: () => id === "secondary" && paused,
    getDefaultPetWindowForPlugins: () => window,
    defaultPetBubbleArbiter: new PetBubbleArbiter({
      present(slot, content) { presented[`${id}:${slot}`] = content?.bubble.text ?? null; },
    }),
  }]));
  const stub = (name: string, namedExports: Record<string, unknown>) =>
    mock.module(new URL(`../../src/${name}.js`, import.meta.url), { namedExports });
  stub("state/state-store", { getAppStateSnapshot: () => state });
  stub("pets/companion-carriers", { getCompanionCarrier: (id: string) => carriers[id] });
  stub("pets/pet-window", {
    getCommittedCompanionAppearance: (_window: unknown, id: string) =>
      committed ? { capabilities: { appearanceRevision: `revision-${id}` } } : null,
  });
  const {
    resolvePluginCompanionTarget,
    resolvePluginCompanionIdentity,
    requirePluginCompanionTarget,
    setPluginInvokedCompanion,
    clearPluginInvokedCompanion,
  } = await import("../../src/plugins/plugin-companion-target.js");
  const selected = requirePluginCompanionTarget("plugin", "default");
  assert.equal(selected.companionId, "secondary");
  assert.equal(selected.appearanceRevision, "revision-secondary");
  const callbacks = { onAction: () => {}, onSubmit: () => {}, onDismiss: () => {} };
  const bubble = selected.carrier.defaultPetBubbleArbiter.show("plugin", { text: "first", priority: "normal", pin: true }, callbacks);
  state.companions.pluginPresenters.plugin = "primary";
  await bubble.update({ text: "updated", priority: "normal", pin: true });
  assert.equal(presented["secondary:pinned"], "updated");
  assert.equal(requirePluginCompanionTarget("plugin").companionId, "primary");
  state.companions.pluginPresenters.plugin = "secondary";
  records[1]!.visible = false;
  assert.equal(requirePluginCompanionTarget("plugin").companionId, "primary");
  assert.equal(resolvePluginCompanionIdentity("plugin", null), "secondary");
  assert.equal(resolvePluginCompanionTarget("plugin", "secondary"), null);
  records[1]!.visible = true;
  paused = true;
  assert.equal(requirePluginCompanionTarget("plugin").companionId, "primary");
  paused = false;
  state.pets.installed[1]!.broken = true;
  assert.equal(requirePluginCompanionTarget("plugin").companionId, "primary");
  assert.equal(resolvePluginCompanionIdentity("plugin", null), "primary");
  state.pets.installed[1]!.broken = false;

  // When primary is hidden and no assignment is set, default presentation falls
  // back to another visible companion rather than failing.
  delete (state.companions.pluginPresenters as Record<string, string | undefined>).plugin;
  records[0]!.visible = false;
  records[1]!.visible = true;
  assert.equal(requirePluginCompanionTarget("plugin").companionId, "secondary");
  // When all companions are hidden, no presenter is available (never reveal hidden pets).
  records[1]!.visible = false;
  assert.throws(() => requirePluginCompanionTarget("plugin"), /No visible, available companion presenter/);

  // Clicking a pet's context menu targets that pet even when primary is visible,
  // and yields when explicit settings assignment changes or plugin stops.
  records[0]!.visible = true;
  records[1]!.visible = true;
  assert.equal(requirePluginCompanionTarget("plugin").companionId, "primary");
  setPluginInvokedCompanion("plugin", "secondary");
  assert.equal(requirePluginCompanionTarget("plugin").companionId, "secondary");
  state.companions.pluginPresenters.plugin = "primary";
  assert.equal(requirePluginCompanionTarget("plugin").companionId, "primary");
  setPluginInvokedCompanion("plugin", "secondary");
  assert.equal(requirePluginCompanionTarget("plugin").companionId, "secondary");
  clearPluginInvokedCompanion("plugin");
  assert.equal(requirePluginCompanionTarget("plugin").companionId, "primary");

  committed = false;
  assert.throws(() => requirePluginCompanionTarget("plugin"), /No visible, available companion presenter/);
  await bubble.dismiss();
}
