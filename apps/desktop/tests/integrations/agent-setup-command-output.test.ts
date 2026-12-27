import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Protects Claude status detection against output that the display sanitizer
// would truncate or redact, while still keeping paths out of shown messages.
const homeDir = realpathSync(mkdtempSync(join(tmpdir(), "openpets-agent-setup-output-")));
const responsesPath = join(homeDir, "responses.json");
const scriptPath = join(homeDir, "fake-claude.cjs");
const isWindows = process.platform === "win32";
const claudePath = join(homeDir, isWindows ? "claude.cmd" : "claude");
const failingCliPath = join(homeDir, isWindows ? "failing-cli.cmd" : "failing-cli");

interface FakeResponse {
  readonly stdout?: string;
  readonly stderr?: string;
  readonly exitCode?: number;
}

function setResponses(responses: Readonly<Record<"get" | "list", FakeResponse>>): void {
  writeFileSync(responsesPath, JSON.stringify(responses), "utf8");
}

writeFileSync(scriptPath, `
  const { readFileSync } = require("node:fs");
  const args = process.argv.slice(2);
  if (args[0] === "--version") {
    process.stdout.write("2.0.0 (Claude Code)");
  } else {
    const response = JSON.parse(readFileSync(${JSON.stringify(responsesPath)}, "utf8"))[args[1]];
    process.stdout.write(response.stdout ?? "");
    process.stderr.write(response.stderr ?? "");
    process.exitCode = response.exitCode ?? 0;
  }
`, "utf8");
const launcher = isWindows
  ? `@"${process.execPath}" "${scriptPath}" %*\r\n`
  : `#!/bin/sh\nexec "${process.execPath}" "${scriptPath}" "$@"\n`;
writeFileSync(claudePath, launcher, "utf8");
chmodSync(claudePath, 0o700);
writeFileSync(failingCliPath, isWindows ? "@exit /b 1\r\n" : "#!/bin/sh\nexit 1\n", "utf8");
chmodSync(failingCliPath, 0o700);

const electronMock = `data:text/javascript,${encodeURIComponent(`
  let ready = true;
  export const app = {
    isPackaged: false,
    getVersion: () => "5.0.0",
    getPath: () => ${JSON.stringify(homeDir)},
    isReady: () => ready,
    __setReady: (next) => { ready = next; },
  };
  export const net = {};
  export const powerMonitor = { on: () => {}, getSystemIdleTime: () => 0 };
  export const screen = { on: () => {}, getAllDisplays: () => [] };
  export const shell = { openPath: async () => "" };
  export default { app, net, powerMonitor, screen, shell };
`)}`;
register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === "electron") return { url: ${JSON.stringify(electronMock)}, shortCircuit: true };
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);

// The test runs in its own process, so these never need restoring. They keep
// the snapshot from reading the developer's own agent configuration.
for (const name of ["HOME", "USERPROFILE", "APPDATA", "XDG_CONFIG_HOME", "OPENCODE_CONFIG_DIR"]) {
  process.env[name] = homeDir;
}

const getUnavailable: FakeResponse = { stderr: "error: unknown command 'get'", exitCode: 1 };

try {
  const { initializeAppState, releaseStartupInstallLock } = await import("../../src/state/state-store.js");
  const { updatePreferences } = await import("../../src/state/preferences-state.js");
  try {
    initializeAppState();
    updatePreferences({
      claudeCommandPath: claudePath,
      // Keeps the snapshot from running the developer's own CLIs.
      opencodeCommandPath: failingCliPath,
      openclawCommandPath: failingCliPath,
    });
    const { getAgentSetupSnapshot, sanitizeAgentSetupOutput } = await import("../../src/integrations/agent-setup.js");
    const electron = await import("electron") as unknown as { readonly app: { __setReady: (next: boolean) => void } };

    // An expected entry contains a path-like package name or script path.
    const missing: FakeResponse = { stderr: 'No MCP server named "openpets".', exitCode: 1 };
    setResponses({ get: missing, list: {} });
    const unconfigured = await getAgentSetupSnapshot();
    assert.equal(unconfigured.status.state, "needs_setup");
    const expected = unconfigured.preview.mcpJson.mcpServers.openpets;
    const getOutput = [
      "openpets:",
      "  Scope: User config (available in all your projects)",
      "  Type: stdio",
      `  Command: ${expected.command}`,
      `  Args: ${expected.args.join(" ")}`,
      "  Environment:",
    ].join("\n");
    setResponses({ get: { stdout: getOutput }, list: {} });
    const configured = await getAgentSetupSnapshot();
    assert.equal(configured.status.openPetsEntry.matchesExpected, true);
    assert.equal(configured.status.canReplace, false);

    // A custom entry's raw arguments may hold secrets and must stay out of the snapshot.
    const customOutput = "openpets:\n  Type: stdio\n  Command: node\n  Args: server.js --token=custom-entry-secret\n";
    setResponses({ get: { stdout: customOutput }, list: {} });
    const custom = await getAgentSetupSnapshot();
    assert.equal(custom.status.canReplace, true);
    assert.ok(!JSON.stringify(custom.status).includes("custom-entry-secret"));

    // The openpets entry can appear late in a long server list.
    const otherServers = Array.from({ length: 20 }, (_, index) => `server-${index}: https://example.com/mcp/${index} - Connected`);
    const longList = [...otherServers, "openpets: npx -y @open-pets/mcp - Connected"].join("\n");
    setResponses({ get: getUnavailable, list: { stdout: longList } });
    const listed = await getAgentSetupSnapshot();
    assert.equal(listed.status.state, "configured");

    // Failure details replace the home directory with ~ while preserving actionable paths and package names, and still redact secrets.
    const privatePath = join(homeDir, "private", "config.json");
    setResponses({ get: getUnavailable, list: { stderr: `cannot read ${privatePath} for @open-pets/mcp Bearer secret-tok api_key=abc123`, exitCode: 1 } });
    const failed = await getAgentSetupSnapshot();
    assert.equal(failed.status.state, "error");
    assert.ok(!failed.status.details.includes(homeDir));
    assert.ok(failed.status.details.includes("private"));
    assert.ok(failed.status.details.includes("@open-pets/mcp"));
    assert.ok(!failed.status.details.includes("secret-tok"));
    assert.ok(!failed.status.details.includes("abc123"));

    // Guard against empty home when app is not ready (must not interleave ~ between every character).
    electron.app.__setReady(false);
    try {
      assert.equal(
        sanitizeAgentSetupOutput("failed to install @open-pets/mcp token=xyz"),
        "failed to install @open-pets/mcp token=<redacted>",
      );
    } finally {
      electron.app.__setReady(true);
    }
  } finally {
    releaseStartupInstallLock();
  }
} finally {
  rmSync(homeDir, { recursive: true, force: true, maxRetries: 5 });
}
