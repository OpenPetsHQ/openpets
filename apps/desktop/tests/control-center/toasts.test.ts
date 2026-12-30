import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { dismissToast, getToasts, showToast } from "../../src/renderer/src/shell/toasts.js";

afterEach(() => {
  for (const toast of getToasts()) dismissToast(toast.id);
});

function shownMessages(): string[] {
  return getToasts().map((toast) => toast.message);
}

test("repeating an action replaces its toast, and never hides an error", () => {
  showToast("The server can't be reached", { tone: "error" });
  showToast("Link copied");
  showToast("Pet installed");

  assert.deepEqual(shownMessages(), ["The server can't be reached", "Pet installed"]);
});

test("an error waits for the user, while a success goes away by itself", () => {
  showToast("The server can't be reached", { tone: "error" });
  showToast("Link copied");
  const [error, success] = getToasts();

  assert.equal(error?.durationMs, null);
  assert.ok(success?.durationMs);
});

test("a page that clears its own old toast leaves the newer one alone", () => {
  const first = showToast("First failure", { tone: "error" });
  showToast("Second failure", { tone: "error" });
  dismissToast(first);

  assert.deepEqual(shownMessages(), ["Second failure"]);
});
