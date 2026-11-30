import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// Protects users' disks: a tray app runs for weeks, so log files must stay
// bounded while it runs, not only when it launches.
const userData = mkdtempSync(join(tmpdir(), "openpets-logger-rotation-"));
const logsDir = join(userData, "logs");
const currentLogPath = join(logsDir, "openpets.log");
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

async function waitForLogEntry(marker: string): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (existsSync(currentLogPath) && readFileSync(currentLogPath, "utf8").includes(marker)) return;
    await delay(10);
  }
  assert.fail(`log entry was not written: ${marker}`);
}

function readRetainedSequence(): number[] {
  const oldestFirst = ["openpets.previous.old.log", "openpets.previous.log", "openpets.log"];
  const text = oldestFirst.map((name) => readFileSync(join(logsDir, name), "utf8")).join("");
  return [...text.matchAll(/ entry seq=(\d+)/g)].map((match) => Number(match[1]));
}

process.env.OPENPETS_LOG_LEVEL = "debug";
delete process.env.OPENPETS_LOG_CONSOLE;
delete process.env.OPENPETS_DEV;

try {
  const { info, initializeLogger } = await import("../src/logger.js");
  initializeLogger();

  // About 8 MB, far more than the retained files may hold.
  const entryCount = 8_000;
  const padding = "log entry ".repeat(100);
  for (let seq = 0; seq < entryCount; seq++) {
    info("app", "entry", { seq, padding });
    if (seq % 500 === 0) await delay(1);
  }
  info("app", "final marker");
  await waitForLogEntry("final marker");

  const files = readdirSync(logsDir);
  assert.ok(files.length <= maxRetainedFiles, `expected at most ${maxRetainedFiles} log files, found ${files.join(", ")}`);
  for (const file of files) {
    const { size } = statSync(join(logsDir, file));
    assert.ok(size <= maxFileBytes, `${file} grew to ${size} bytes`);
  }

  const retained = readRetainedSequence();
  const first = retained[0];
  assert.ok(first !== undefined && first > 0, "the oldest entries should have been discarded");
  const expected = Array.from({ length: entryCount - first }, (_, index) => first + index);
  assert.deepEqual(retained, expected, "recent entries should be kept in order with none lost");

  // One plugin log call may carry any amount of text; it must not outgrow a file.
  info("plugin", "oversized", { text: "log entry ".repeat(400_000) });
  info("app", "marker after oversized");
  await waitForLogEntry("marker after oversized");
  for (const file of readdirSync(logsDir)) {
    const { size } = statSync(join(logsDir, file));
    assert.ok(size <= maxFileBytes, `${file} grew to ${size} bytes`);
  }
} finally {
  rmSync(userData, { recursive: true, force: true });
}

console.log("Logger rotation validation passed.");
