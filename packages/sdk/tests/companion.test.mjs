import assert from "node:assert/strict";
import { test } from "node:test";
import { isCompanionActionId } from "../dist/companion.js";

test("action identities accept only core actions and bounded package-local IDs", () => {
  for (const value of ["greet", "acknowledge", "celebrate", "error", "eat", "petted", "pet:hoodie-cat:roll_over"]) {
    assert.equal(isCompanionActionId(value), true);
  }
  for (const value of ["sleep", "pet::trick", "pet:cat:", "pet:cat:trick:extra", "pet:Cat:trick", `pet:${"a".repeat(65)}:trick`, `pet:cat:${"a".repeat(33)}`, null]) {
    assert.equal(isCompanionActionId(value), false);
  }
});
