import assert from "node:assert/strict";
import { test } from "node:test";

import { describe3dPet } from "../../src/ipc/local-ipc-pet-3d-facts.js";
import type { InstalledPetPresentation } from "../../src/pets/installed-pet-layout.js";

const robot = { format: "motion", is3d: true } as InstalledPetPresentation;

test("a team's 3D pet is named as one, without a folder to copy", () => {
  assert.deepEqual(describe3dPet({ id: "team-robot", source: { kind: "team" } } as Parameters<typeof describe3dPet>[0], robot), { is3d: true });
});

test("other pets say nothing about 3D", () => {
  assert.deepEqual(describe3dPet({ id: "cat" }, { format: "motion", is3d: false } as InstalledPetPresentation), {});
  assert.deepEqual(describe3dPet({ id: "cat" }, { format: "classic" } as InstalledPetPresentation), {});
});
