import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock } from "node:test";

// The last lines before an exit explain why the app stopped, so they must be on
// disk by the time the process may end.
const userData = mkdtempSync(join(tmpdir(), "openpets-quit-logging-"));
const logPath = join(userData, "logs", "openpets.log");

class FakeApp extends EventEmitter {
  readonly isPackaged = true;
  quit: () => void = () => {};
  exit: () => void = () => {};
  getPath(): string {
    return userData;
  }
}

const fakeApp = new FakeApp();
(globalThis as { fakeApp?: FakeApp }).fakeApp = fakeApp;

const electronMock = `data:text/javascript,${encodeURIComponent(`
  export const app = globalThis.fakeApp;
  export default { app, shell: {} };
`)}`;
const serviceNames = [
  "closeAllAgentPets", "disposeCompanionCarriers", "cleanupAllMotionSnapshots", "stopLocalIpcServer",
  "stopRemoteControlService", "closeAllLanVisitingPets", "stopPluginService",
  "stopPluginEventSources", "stopPetAssistantHost", "stopVoiceAssistantHost", "shutdownPluginVoice", "parseTeamEnrollmentLink",
  "findPetInstallLink", "parsePetInstallLink", "findStudioAuthLink", "parseStudioAuthLink",
  "findStudioBillingLink", "parseStudioBillingLink",
  "focusOpenTaskWindows", "shutdownAllGlobalShortcuts", "stopLanController",
  "stopUpdateCoordinator", "stopDeliverySystem", "flushPendingAppStateSync",
];
const servicesMock = `data:text/javascript,${encodeURIComponent(
  serviceNames.map((name) => `export async function ${name}() {}`).join("\n"),
)}`;
register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === "electron") return { url: ${JSON.stringify(electronMock)}, shortCircuit: true };
    const fromLifecycle = context.parentURL?.includes("/src/app/lifecycle.js");
    if (fromLifecycle && specifier !== "../shared/logger.js") return { url: ${JSON.stringify(servicesMock)}, shortCircuit: true };
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);

delete process.env.OPENPETS_LOG_CONSOLE;
delete process.env.OPENPETS_DEV;

type LifecycleModule = typeof import("../../src/app/lifecycle.js");

/** Starts a quit and returns what the log holds at the moment the process may end. */
async function logAtProcessEnd(lifecycle: LifecycleModule, stopTeams: () => Promise<void>): Promise<string> {
  fakeApp.removeAllListeners();
  lifecycle.installAppLifecycle({ stopTeams });
  const ended = new Promise<string>((resolve) => {
    fakeApp.quit = () => resolve(readFileSync(logPath, "utf8"));
    fakeApp.exit = fakeApp.quit;
  });
  fakeApp.emit("before-quit", { preventDefault: () => {} });
  return ended;
}

try {
  const { info, initializeLogger } = await import("../../src/shared/logger.js");
  initializeLogger();
  const logBurst = (marker: string): void => {
    for (let line = 0; line < 200; line++) info("app", "cleanup step", { line, padding: "log entry ".repeat(100) });
    info("app", marker);
  };

  const clean = await logAtProcessEnd(await import("../../src/app/lifecycle.js"), async () => logBurst("last cleanup line"));
  assert.ok(clean.includes("last cleanup line"), "a clean quit must keep the lines logged during cleanup");

  // Cleanup that never finishes ends through the forced exit instead.
  const forcedUrl = "../../src/app/lifecycle.js?forced";
  const forcedLifecycle = (await import(forcedUrl)) as LifecycleModule;
  mock.timers.enable({ apis: ["setTimeout"] });
  const forcedLog = logAtProcessEnd(forcedLifecycle, () => new Promise<void>(() => {}));
  logBurst("last line before forced exit");
  mock.timers.tick(2_000);
  const forced = await forcedLog;
  assert.ok(forced.includes("last line before forced exit"), "a forced exit must keep the lines already queued");
  assert.ok(forced.includes("hard exit fallback"), "a forced exit must record why the app stopped");
} finally {
  mock.timers.reset();
  rmSync(userData, { recursive: true, force: true, maxRetries: 5 });
}

console.log("Quit logging validation passed.");
