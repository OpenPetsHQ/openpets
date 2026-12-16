import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const userData = mkdtempSync(join(tmpdir(), "openpets-lifecycle-teardown-"));

class FakePowerMonitor extends EventEmitter {
  getSystemIdleTime(): number {
    return 0;
  }
}

class FakeScreen extends EventEmitter {
  getAllDisplays(): readonly unknown[] {
    return [];
  }
}

const globals = globalThis as typeof globalThis & {
  __teardownUserData?: string;
  __teardownPowerMonitor?: FakePowerMonitor;
  __teardownScreen?: FakeScreen;
};
globals.__teardownUserData = userData;
globals.__teardownPowerMonitor = new FakePowerMonitor();
globals.__teardownScreen = new FakeScreen();

const electronMock = `data:text/javascript,${encodeURIComponent(`
  export const app = { getPath: () => globalThis.__teardownUserData, isPackaged: false };
  export const shell = { openPath: async () => "" };
  export const net = { online: true };
  export const powerMonitor = globalThis.__teardownPowerMonitor;
  export const screen = globalThis.__teardownScreen;
  export default { app, shell, net, powerMonitor, screen };
`)}`;

register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === "electron") return { url: ${JSON.stringify(electronMock)}, shortCircuit: true };
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);

const { createLifecycleScope } = await import("../../src/shared/lifecycle-registry.js");
const {
  publishPluginPetEvent,
  readDroppedFileText,
  startPluginEventSources,
  stopPluginEventSources,
} = await import("../../src/plugins/plugin-events-source.js");
const { getLogFilePath, initializeLogger, resetLoggerForTesting } = await import("../../src/shared/logger.js");

try {
  // 1. LifecycleScope disposes in LIFO order, survives throwing disposers, and clears OS listeners/timers.
  const errors: unknown[] = [];
  const scope = createLifecycleScope({ onError: (error) => errors.push(error) });
  const order: string[] = [];
  const emitter = new EventEmitter();
  let calls = 0;

  scope.track(() => order.push("first"));
  scope.track(() => {
    order.push("throwing");
    throw new Error("boom");
  });
  scope.addListener(emitter, "ping", () => {
    calls += 1;
    order.push("listener");
  });
  scope.addInterval(() => {}, 60_000);
  scope.addTimeout(() => {}, 60_000);
  assert.equal(scope.size, 5);

  emitter.emit("ping");
  assert.equal(calls, 1);

  scope.dispose();
  assert.equal(scope.size, 0);
  assert.deepEqual(order, ["listener", "throwing", "first"]);
  assert.equal(errors.length, 1);
  assert.equal(emitter.listenerCount("ping"), 0);

  emitter.emit("ping");
  assert.equal(calls, 1);
  // Idempotent double dispose does not re-run disposers.
  scope.dispose();
  assert.deepEqual(order, ["listener", "throwing", "first"]);

  // 2. plugin-events-source start -> stop -> start -> stop cleans all listeners & droppedFileTexts without leaks.
  const pm = globals.__teardownPowerMonitor!;
  const scr = globals.__teardownScreen!;
  startPluginEventSources();
  assert.equal(pm.listenerCount("lock-screen"), 1);
  assert.equal(scr.listenerCount("display-added"), 1);

  let dropId = "";
  publishPluginPetEvent("pet-1", "pet:drop", {
    kind: "files",
    droppedFiles: [{ name: "notes.txt", text: "secret drop content", sizeBytes: 19 }],
  });
  // Verify drop entry was created (drop-1).
  assert.equal(readDroppedFileText("drop-1"), "secret drop content");
  dropId = "drop-1";

  stopPluginEventSources();
  assert.equal(pm.listenerCount("lock-screen"), 0);
  assert.equal(pm.listenerCount("unlock-screen"), 0);
  assert.equal(pm.listenerCount("on-battery"), 0);
  assert.equal(pm.listenerCount("on-ac"), 0);
  assert.equal(pm.listenerCount("suspend"), 0);
  assert.equal(pm.listenerCount("resume"), 0);
  assert.equal(scr.listenerCount("display-added"), 0);
  assert.equal(scr.listenerCount("display-removed"), 0);
  assert.equal(scr.listenerCount("display-metrics-changed"), 0);
  assert.equal(readDroppedFileText(dropId), undefined, "stopPluginEventSources must purge cached dropped files");

  startPluginEventSources();
  assert.equal(pm.listenerCount("resume"), 1, "restarting after stop must not accumulate duplicate listeners");
  assert.equal(scr.listenerCount("display-metrics-changed"), 1);
  stopPluginEventSources();
  assert.equal(pm.listenerCount("resume"), 0);
  assert.equal(scr.listenerCount("display-metrics-changed"), 0);

  // 3. logger state container resets cleanly between tests.
  initializeLogger();
  assert.ok(getLogFilePath()?.endsWith("openpets.log"));
  resetLoggerForTesting();
  assert.equal(getLogFilePath(), null);
} finally {
  rmSync(userData, { recursive: true, force: true });
}

console.log("Lifecycle registry, teardown, and logger reset tests passed.");
