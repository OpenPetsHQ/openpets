import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validatePluginFolder } from "./plugin-validate.js";

const root = mkdtempSync(join(tmpdir(), "openpets-cli-compatibility-"));
try {
  writeFileSync(join(root, "index.js"), "export default {};");
  const manifest = {
    manifestVersion: 3, id: "example.plugin", name: "Example", version: "1.0.0",
    runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0",
    entry: "index.js", permissions: [],
  };
  const validate = (overrides: Record<string, unknown>) => {
    writeFileSync(join(root, "openpets.plugin.json"), JSON.stringify({ ...manifest, ...overrides }));
    return validatePluginFolder(root).ok;
  };
  assert.equal(validate({}), true);
  assert.equal(validate({ sdkVersion: "3.0.0" }), false);
  assert.equal(validate({ minOpenPetsVersion: undefined }), false);
  assert.equal(validate({ minOpenPetsVersion: "5.1.0", maxOpenPetsVersion: "5.0.0" }), false);
} finally {
  rmSync(root, { recursive: true, force: true });
}
