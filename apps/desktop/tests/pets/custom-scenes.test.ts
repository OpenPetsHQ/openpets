import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { customSceneLimits } from "../../src/pets/custom-scene-contract.js";
import { addCustomScene, listCustomScenes, readCustomScene, removeCustomScene } from "../../src/pets/custom-scenes.js";
import { patchCompanion, type CompanionSnapshot } from "../../src/state/companion-state.js";
import { defaultPetAssistantPersonality } from "../../src/assistant/pet-assistant-personality.js";

function webp(byteLength = 32): Uint8Array {
  const bytes = new Uint8Array(byteLength);
  bytes.set(Buffer.from("RIFF"), 0);
  bytes.set(Buffer.from("WEBP"), 8);
  return bytes;
}

const root = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "openpets-scenes-"));
const directory = join(root, "scenes");
try {
  // A fresh profile has no scenes folder yet.
  assert.deepEqual(await listCustomScenes(directory), []);

  const id = await addCustomScene(directory, webp());
  assert.deepEqual(await listCustomScenes(directory), [id]);
  assert.deepEqual(await readCustomScene(directory, id), webp());

  // An added image can be saved as a pet's scene.
  const snapshot: CompanionSnapshot = {
    primaryCompanionId: "first",
    companions: [{ id: "first", petId: "cat", displayName: "Cat", visible: true, roamingEnabled: false, position: null, personality: defaultPetAssistantPersonality }],
    pluginPresenters: {},
  };
  assert.equal(patchCompanion(snapshot, "first", { previewScene: id }).companions[0]?.previewScene, id);

  // Anything that is not a reasonably sized WebP image is refused and leaves nothing behind.
  await assert.rejects(addCustomScene(directory, Buffer.from("<svg onload=alert(1)>")));
  await assert.rejects(addCustomScene(directory, "not bytes"));
  await assert.rejects(addCustomScene(directory, webp(customSceneLimits.maxBytes + 1)));
  assert.equal(readdirSync(directory).length, 1);

  // Ids from the renderer can never reach files outside the scenes folder.
  const outside = join(root, "openpets-state.webp");
  writeFileSync(outside, "keep");
  await assert.rejects(readCustomScene(directory, "../openpets-state"));
  await assert.rejects(removeCustomScene(directory, "../openpets-state"));
  assert.ok(existsSync(outside));

  await removeCustomScene(directory, id);
  assert.deepEqual(await listCustomScenes(directory), []);

  // The library stays bounded.
  for (let index = 0; index < customSceneLimits.maxScenes; index += 1) {
    await addCustomScene(directory, webp());
  }
  await assert.rejects(addCustomScene(directory, webp()));
} finally {
  rmSync(root, { recursive: true, force: true });
}
