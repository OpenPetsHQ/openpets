import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createContext, Script } from "node:vm";

const desktopRoot = process.env.OPENPETS_DESKTOP_ROOT ?? process.cwd();
const preloadPath = join(desktopRoot, "dist", "preloads", "plugin-sdk-preload.cjs");
const preloadSource = readFileSync(preloadPath, "utf8");

type InvokeCall = { readonly channel: string; readonly path: string; readonly args: unknown[] };
const calls: InvokeCall[] = [];
let exposedSdk: Record<string, Record<string, (...args: unknown[]) => Promise<unknown>>> | undefined;

const electron = {
  contextBridge: {
    exposeInMainWorld(name: string, value: unknown) {
      if (name === "__openPetsSdk") {
        exposedSdk = value as typeof exposedSdk;
      }
    },
  },
  ipcRenderer: {
    invoke(channel: string, path: string, args: unknown[]) {
      calls.push({ channel, path, args });
      return Promise.resolve(undefined);
    },
    sendSync() {
      return "";
    },
  },
};

const context = createContext({
  require: (id: string) => {
    if (id === "electron") return electron;
    throw new Error(`Unexpected dependency: ${id}`);
  },
  process: { argv: ["node", "plugin-sdk-preload.cjs", "--openpets-plugin-token=preload-test"] },
});

new Script(preloadSource, { filename: preloadPath }).runInContext(context);
assert.ok(exposedSdk, "plugin SDK preload exposes __openPetsSdk");

// 1. Arrays and objects with >100 entries are not truncated.
const largeArray = Array.from({ length: 150 }, (_, index) => index);
const largeObject = Object.fromEntries(Array.from({ length: 150 }, (_, index) => [`k${index}`, index]));
await exposedSdk.storage.set("large", { items: largeArray, map: largeObject });
const largePayload = calls.at(-1)?.args[1] as { items: number[]; map: Record<string, number> };
assert.equal(largePayload.items.length, 150);
assert.equal(largePayload.items[149], 149);
assert.equal(Object.keys(largePayload.map).length, 150);
assert.equal(largePayload.map.k149, 149);

// 2. Date instances are preserved as Dates rather than turned into {}.
const timestamp = new Date("2026-06-15T12:34:56.789Z");
await exposedSdk.storage.set("date", { at: timestamp });
const datePayload = calls.at(-1)?.args[1] as { at: unknown };
assert.equal(Object.prototype.toString.call(datePayload.at), "[object Date]");
assert.equal((datePayload.at as Date).getTime(), timestamp.getTime());

// 3. Non-cloneables are stripped/converted, cycles terminate, and shared references survive.
const shared = { label: "shared" };
const cyclic: Record<string, unknown> = {
  fn: () => "skip",
  sym: Symbol("skip"),
  err: new TypeError("boom"),
  safeBig: 42n,
  hugeBig: 123456789012345678901234567890n,
  first: shared,
  second: shared,
};
cyclic.self = cyclic;
await exposedSdk.storage.set("mixed", cyclic);
const mixedPayload = calls.at(-1)?.args[1] as Record<string, unknown>;
assert.equal("fn" in mixedPayload, false);
assert.equal("sym" in mixedPayload, false);
const serializedErr = mixedPayload.err as { name: string; message: string };
assert.equal(serializedErr.name, "TypeError");
assert.equal(serializedErr.message, "boom");
assert.equal(mixedPayload.safeBig, 42);
assert.equal(mixedPayload.hugeBig, "123456789012345678901234567890");
assert.equal((mixedPayload.first as { label: string }).label, "shared");
assert.equal((mixedPayload.second as { label: string }).label, "shared");
assert.equal(mixedPayload.self, null);

console.error("Plugin SDK preload normalization tests passed.");
