import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import { join, sep } from "node:path";
import { tmpdir } from "node:os";

const userDataPath = realpathSync(mkdtempSync(join(tmpdir(), "openpets-node-command-path-")));
const nodeDirectory = join(userDataPath, "node");
const nodePath = join(nodeDirectory, "node.exe");
const rawNodePath = `${nodeDirectory}${sep}..${sep}node${sep}node.exe`;
mkdirSync(nodeDirectory, { recursive: true });
writeFileSync(nodePath, "node", "utf8");
chmodSync(nodePath, 0o700);
const sourcePath = join(userDataPath, "openpets-state.json");
const source = JSON.stringify({
  version: 1,
  preferences: { defaultPetId: "builtin", nodeCommandPath: rawNodePath },
  pets: { installed: [{ id: "builtin", displayName: "Hoodie Cat", builtIn: true, protected: true, installed: true }] },
});
writeFileSync(sourcePath, source, "utf8");

const electronMock = `data:text/javascript,${encodeURIComponent(`
  export const app = { getVersion: () => "4.1.0", getPath: (name) => name === "userData" ? ${JSON.stringify(userDataPath)} : ${JSON.stringify(userDataPath)}, isReady: () => true };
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

try {
  const { getAppStateSnapshot, getV5DomainRootPath, initializeAppState, releaseStartupInstallLock } = await import("../../src/state/state-store.js");
  try {
    initializeAppState();
    assert.equal(getAppStateSnapshot().preferences.nodeCommandPath, rawNodePath);
    const persisted = JSON.parse(readFileSync(join(getV5DomainRootPath(), "openpets-state.json"), "utf8")) as { preferences?: { nodeCommandPath?: unknown } };
    assert.equal(persisted.preferences?.nodeCommandPath, rawNodePath);
    assert.equal(readFileSync(sourcePath, "utf8"), source);
  } finally {
    releaseStartupInstallLock();
  }
} finally {
  rmSync(userDataPath, { recursive: true, force: true });
}

console.error("Node command paths are resolved for validation and preserved in their safe configured form.");
