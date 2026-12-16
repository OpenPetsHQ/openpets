import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PluginSdkBridge } from "../../src/plugins/plugin-sdk-bridge.js";
import { pluginSdkQuotas } from "../../src/plugins/plugin-sdk-quotas.js";
import { PluginStateStore, type PluginStateRecord } from "../../src/plugins/plugin-state.js";
import type { OpenPetsJavascriptPluginManifest } from "../../src/plugins/plugin-manifest.js";
import { validatePluginOverview } from "../../src/plugins/plugin-sdk-overview.js";

// 1. Pure validation tests
{
  const overview = validatePluginOverview(
    {
      summary: "Hydration\tstatus\n",
      blocks: [
        { type: "notice", tone: "info", title: "Paused", text: "Paused until tomorrow.", actions: [{ id: "resume", label: "Resume", style: "primary" }] },
        { type: "actions", items: [{ id: "drink", label: "Log a drink", style: "primary" }, { commandId: "set-reminder", label: "Set reminder" }] },
        { type: "metrics", items: [{ label: "Today", value: "5 / 8", hint: "3 left", tone: "info" }] },
        { type: "progress", items: [{ label: "Goal", value: 5, max: 8, displayValue: "5 / 8", tone: "blue" }] },
        { type: "bars", title: "Last 7 days", unit: "glasses", goal: 8, items: [{ label: "Mon", value: 6 }, { label: "Today", value: 5, highlight: true, tone: "blue" }] },
        { type: "list", title: "Log", emptyText: "Nothing yet", items: [{ id: "row-1", title: "14:00", detail: "Water break", badge: "+1", actions: [{ id: "undo:row-1", label: "Undo" }] }] },
      ],
    },
    { now: 1_700_000_000_000 },
  );

  assert.equal(overview.summary, "Hydration status");
  assert.equal(overview.updatedAt, 1_700_000_000_000);
  assert.equal(overview.blocks.length, 6);
}

// Reject invalid block types, malformed actions, and oversized payloads
assert.throws(
  () => validatePluginOverview({ blocks: [{ type: "html", content: "<script>" }] }),
  /Unsupported plugin overview block type/,
);
assert.throws(
  () => validatePluginOverview({ blocks: [{ type: "actions", items: [{ id: "a", commandId: "b", label: "Both" }] }] }),
  /exactly one of id or commandId/,
);
assert.throws(
  () => validatePluginOverview({ blocks: [{ type: "actions", items: [{ id: "bad id!", label: "Invalid" }] }] }),
  /Invalid plugin overview action id/,
);
assert.throws(
  () => validatePluginOverview({ blocks: [{ type: "progress", items: [{ label: "Goal", value: -1, max: 10 }] }] }),
  /non-negative finite number/,
);
assert.throws(
  () => validatePluginOverview({ blocks: [{ type: "progress", items: [{ label: "Goal", value: 5, max: 0 }] }] }),
  /positive finite number/,
);
assert.throws(
  () => validatePluginOverview(
    {
      blocks: [
        {
          type: "list",
          items: Array.from({ length: 20 }, (_, index) => ({
            title: `Item ${index} ${"x".repeat(100)}`,
            detail: "y".repeat(130),
          })),
        },
      ],
    },
    { maxBytes: 512 },
  ),
  /exceeds 512 byte limit/,
);

// 2. Bridge lifecycle, zero-permission contract, live change callback, and teardown cleanup
{
  const dir = mkdtempSync(join(tmpdir(), "openpets-overview-test-"));
  try {
    const store = new PluginStateStore({ userDataPath: dir });
    store.initialize();
    const record: PluginStateRecord = {
      id: "water-test",
      version: "1.0.0",
      source: "local",
      installPath: dir,
      manifestPath: join(dir, "openpets.plugin.json"),
      manifestVersion: 3,
      runtime: "javascript",
      sdkVersion: "4.0.0",
      enabled: true,
      approvedPermissions: [], // Deliberately zero permissions — overview requires none.
      config: {},
    };
    store.upsertRecord(record);
    const manifest: OpenPetsJavascriptPluginManifest = {
      manifestVersion: 3,
      id: "water-test",
      name: "Water Test",
      description: "Test",
      version: "1.0.0",
      runtime: "javascript",
      sdkVersion: "4.0.0",
      minOpenPetsVersion: "5.0.0",
      entry: "index.js",
      permissions: [],
    };

    const changed: string[] = [];
    const bridge = new PluginSdkBridge({
      stateStore: store,
      petApi: {
        speak: async () => undefined,
        moveBy: async () => undefined,
        wander: async () => undefined,
        moveToHome: async () => undefined,
      },
      scheduler: { setTimeout: () => ({ cancel: () => undefined }) },
      onOverviewChanged: (id) => changed.push(id),
    });

    const api = bridge.createApi(record, manifest);
    const seenActions: string[] = [];
    const sub = api.ui.overviewOnAction(async (actionId: string) => {
      seenActions.push(actionId);
      await api.ui.overviewSet({
        blocks: [{ type: "metrics", items: [{ label: "Count", value: String(seenActions.length) }] }],
      });
    });

    await api.ui.overviewSet({
      blocks: [{ type: "metrics", items: [{ label: "Count", value: "0" }] }],
    });
    assert.equal(bridge.getOverview("water-test")?.blocks.length, 1);
    assert.deepEqual(changed, ["water-test"]);

    await bridge.executeOverviewAction("water-test", "drink");
    assert.deepEqual(seenActions, ["drink"]);
    const updatedBlock = bridge.getOverview("water-test")?.blocks[0];
    assert.equal(updatedBlock?.type, "metrics");
    if (updatedBlock?.type === "metrics") {
      assert.equal(updatedBlock.items[0]?.value, "1");
    }

    // Disposer removes handler
    api.ui.overviewOffAction(sub.subscriptionId);
    await assert.rejects(
      () => bridge.executeOverviewAction("water-test", "drink"),
      /action handler is not registered/,
    );

    // clearPlugin wipes overview and invalidates stale API generation
    await bridge.clearPlugin("water-test");
    assert.equal(bridge.getOverview("water-test"), null);
    await assert.rejects(
      () => api.ui.overviewSet({ blocks: [{ type: "notice", text: "stale" }] }),
      /no longer active/,
    );

    // Rate quota check on fresh generation
    const freshApi = bridge.createApi(record, manifest);
    for (let i = 0; i < pluginSdkQuotas.overviewUpdatesPerMinute; i += 1) {
      await freshApi.ui.overviewSet({ blocks: [{ type: "notice", text: `tick ${i}` }] });
    }
    await assert.rejects(
      () => freshApi.ui.overviewSet({ blocks: [{ type: "notice", text: "overflow" }] }),
      /overview quota exceeded/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log("Plugin SDK overview tests passed.");
