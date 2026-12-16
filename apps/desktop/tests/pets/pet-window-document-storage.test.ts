import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { createPetWindowDocumentStorage } from "../../src/pets/pet-window-document-storage.js";

test("each carrier reloads its own document after another carrier writes", async () => {
  const root = await mkdtemp(join(tmpdir(), "openpets-carrier-documents-"));
  try {
    const primary = createPetWindowDocumentStorage(root);
    const secondary = createPetWindowDocumentStorage(root);
    const primaryPath = await primary.write("<html>builtin artwork</html>");
    const secondaryPath = await secondary.write("<html>witch artwork</html>");

    assert.notEqual(primaryPath, secondaryPath);
    assert.equal(await readFile(primaryPath, "utf8"), "<html>builtin artwork</html>");
    assert.equal(await readFile(secondaryPath, "utf8"), "<html>witch artwork</html>");
    assert.equal(await primary.write("<html>updated builtin artwork</html>"), primaryPath);
    assert.equal(await readFile(secondaryPath, "utf8"), "<html>witch artwork</html>");
    await primary.dispose();
    assert.equal(await readFile(secondaryPath, "utf8"), "<html>witch artwork</html>");
    await secondary.dispose();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
