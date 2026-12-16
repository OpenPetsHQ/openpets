import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Protects users' disks: a tray app runs for weeks, so log files must stay
// bounded while it runs, not only when it launches.
const userData = mkdtempSync(join(tmpdir(), "openpets-logger-rotation-"));
const logsDir = join(userData, "logs");
const maxFileBytes = 2 * 1024 * 1024;
const maxRetainedFiles = 3;

const electronMock = `data:text/javascript,${encodeURIComponent(`
  export default {
    app: { isPackaged: true, getPath: () => ${JSON.stringify(userData)} },
    shell: {},
  };
`)}`;
register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === "electron") return { url: ${JSON.stringify(electronMock)}, shortCircuit: true };
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);

function readRetainedLogs(): string {
  const oldestFirst = ["openpets.previous.old.log", "openpets.previous.log", "openpets.log"];
  return oldestFirst.map((name) => readFileSync(join(logsDir, name), "utf8")).join("");
}

process.env.OPENPETS_LOG_LEVEL = "debug";
delete process.env.OPENPETS_LOG_CONSOLE;
delete process.env.OPENPETS_DEV;

try {
  const { drainLogs, info, initializeLogger } = await import("../../src/shared/logger.js");
  initializeLogger();

  // About 8 MB, far more than the retained files may hold.
  const entryCount = 8_000;
  const padding = "log entry ".repeat(100);
  for (let seq = 0; seq < entryCount; seq++) {
    info("app", "entry", { seq, padding });
    if (seq % 500 === 0) await drainLogs();
  }
  info("app", "final marker");
  await drainLogs();
  assert.ok(readRetainedLogs().includes("final marker"));

  const files = readdirSync(logsDir);
  assert.ok(files.length <= maxRetainedFiles, `expected at most ${maxRetainedFiles} log files, found ${files.join(", ")}`);
  for (const file of files) {
    const { size } = statSync(join(logsDir, file));
    assert.ok(size <= maxFileBytes, `${file} grew to ${size} bytes`);
  }

  const retained = [...readRetainedLogs().matchAll(/ entry seq=(\d+)/g)].map((match) => Number(match[1]));
  const first = retained[0];
  assert.ok(first !== undefined && first > 0, "the oldest entries should have been discarded");
  const expected = Array.from({ length: entryCount - first }, (_, index) => first + index);
  assert.deepEqual(retained, expected, "recent entries should be kept in order with none lost");

  // One plugin log call may carry any amount of text; it must not outgrow a file.
  info("plugin", "oversized", { text: "log entry ".repeat(400_000) });
  info("app", "marker after oversized");
  await drainLogs();
  assert.ok(readRetainedLogs().includes("marker after oversized"));
  for (const file of readdirSync(logsDir)) {
    const { size } = statSync(join(logsDir, file));
    assert.ok(size <= maxFileBytes, `${file} grew to ${size} bytes`);
  }

  // A synchronous burst keeps the in-flight write from settling until the queue fills.
  info("app", "start burst");
  info("app", "old queued line");
  for (let seq = 0; seq < 400; seq++) {
    info("plugin", "burst", { seq, padding: "log burst ".repeat(1_500) });
  }
  info("app", "latest queued line");
  await drainLogs();
  const burst = readRetainedLogs();
  assert.ok(!burst.includes("old queued line"));
  assert.match(burst, /Dropped \d+ queued log lines/);
  assert.ok(burst.includes("latest queued line"));

  // Simulate a rotation error without depending on OS-specific file locking.
  const previous = join(logsDir, "openpets.previous.log");
  rmSync(previous);
  mkdirSync(previous);
  const largeEntry = "log burst ".repeat(1_500);
  for (let seq = 0; seq < 200; seq++) {
    info("plugin", "cannot rotate", { seq, padding: largeEntry });
    if (seq % 25 === 0) await drainLogs();
  }
  await drainLogs();
  assert.ok(statSync(join(logsDir, "openpets.log")).size <= maxFileBytes);
} finally {
  rmSync(userData, { recursive: true, force: true });
}

console.log("Logger rotation validation passed.");
