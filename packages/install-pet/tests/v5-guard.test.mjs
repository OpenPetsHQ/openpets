import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { installPet } from "../dist/index.js";

test("offline installation cannot modify the abandoned state after v5 activation", async () => {
  const root = await mkdtemp(join(tmpdir(), "openpets-install-v5-"));
  const previous = process.env.OPENPETS_USER_DATA;
  process.env.OPENPETS_USER_DATA = root;
  try {
    const source = '{"version":1}';
    await writeFile(join(root, "openpets-state.json"), source);
    await mkdir(join(root, "domain-v5"));
    await assert.rejects(installPet({ petId: "cat", preferRunningApp: false }), /app to be running/);
    assert.equal(await readFile(join(root, "openpets-state.json"), "utf8"), source);
    await assert.rejects(readFile(join(root, ".install-pet.lock", "owner.json")), { code: "ENOENT" });
  } finally {
    if (previous === undefined) delete process.env.OPENPETS_USER_DATA;
    else process.env.OPENPETS_USER_DATA = previous;
    await rm(root, { recursive: true, force: true });
  }
});
