import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAtomicJsonStore, readBoundedFile, readBoundedJson, writeAtomicBytes, writeAtomicJson } from "../../src/shared/atomic-json-store.js";

const dir = mkdtempSync(join(tmpdir(), "openpets-atomic-store-"));

try {
  // 1. writeAtomicJson creates parent directories, writes JSON with 0o600, leaves no .tmp files
  const jsonPath = join(dir, "nested", "state.json");
  writeAtomicJson(jsonPath, { count: 1, label: "ok" });
  assert.deepEqual(readBoundedJson(jsonPath, { maxBytes: 4096 }), { count: 1, label: "ok" });
  assert.deepEqual(readdirSync(join(dir, "nested")), ["state.json"]);
  if (process.platform !== "win32") {
    assert.equal(statSync(jsonPath).mode & 0o777, 0o600);
  }

  // 2. maxBytes overflow fails before writing or leaving orphan .tmp files
  const bigPath = join(dir, "nested", "big.json");
  assert.throws(
    () => writeAtomicBytes(bigPath, "0123456789", { maxBytes: 4 }),
    /exceeds maximum size/,
  );
  assert.equal(existsSync(bigPath), false);
  assert.deepEqual(readdirSync(join(dir, "nested")), ["state.json"]);

  // 3. readBoundedFile rejects oversized files and symlinks
  const oversized = join(dir, "oversized.json");
  writeFileSync(oversized, JSON.stringify({ payload: "x".repeat(64) }), "utf8");
  assert.throws(() => readBoundedFile(oversized, { maxBytes: 16 }), /exceeds maximum allowed size/);
  if (process.platform !== "win32") {
    const linkPath = join(dir, "link.json");
    symlinkSync(jsonPath, linkPath);
    assert.throws(() => readBoundedFile(linkPath, { maxBytes: 4096 }), /symlink/i);
  }

  // 4. createAtomicJsonStore returns isolated clones and recovers on corrupt JSON
  const warnings: string[] = [];
  const storePath = join(dir, "store.json");
  writeFileSync(storePath, "{not-valid-json", "utf8");
  chmodSync(storePath, 0o600);
  const store = createAtomicJsonStore<{ items: string[] }>({
    path: storePath,
    defaultValue: () => ({ items: ["default"] }),
    normalize: (raw) => {
      const items = raw && typeof raw === "object" && "items" in raw && Array.isArray(raw.items)
        ? raw.items.filter((v): v is string => typeof v === "string")
        : ["default"];
      return { items };
    },
    maxBytes: 1024,
    onWarn: (message) => warnings.push(message),
  });
  const first = store.read();
  assert.deepEqual(first, { items: ["default"] });
  assert.equal(warnings.length, 1);
  first.items.push("mutated-caller");
  assert.deepEqual(store.read(), { items: ["default"] });

  store.update((current) => ({ items: [...current.items, "added"] }));
  assert.deepEqual(readBoundedJson(storePath, { maxBytes: 1024 }), { items: ["default", "added"] });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
