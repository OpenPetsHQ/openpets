import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompanionActionResult } from "@open-pets/plugin-sdk/companion";

import { createPettingResponse, type PettingTarget } from "../../src/pets/pet-petting-response.js";

test("ongoing rubbing never queues up petted animations, and a failed one does not block the next", async () => {
  let performed = 0;
  let settle: { resolve: (result: CompanionActionResult) => void; reject: (error: Error) => void } | null = null;
  const target: PettingTarget = {
    perform: () => {
      performed += 1;
      return new Promise((resolve, reject) => { settle = { resolve, reject }; });
    },
  };
  const response = createPettingResponse(() => 0);
  const first = response.pet(() => target);
  assert.equal(await response.pet(() => target), null);
  assert.equal(performed, 1);

  settle!.reject(new Error("window closed"));
  await assert.rejects(first);
  void response.pet(() => target);
  assert.equal(performed, 2);
});
