import assert from "node:assert/strict";
import { test } from "node:test";
import { PetBubbleArbiter } from "../../src/pets/plugin-bubble-arbiter.js";

test("disposal retires all bubbles before callbacks without advancing the queue", async () => {
  const shown: string[] = [];
  const dismissed: string[] = [];
  const arbiter = new PetBubbleArbiter({
    present: (_slot, content) => {
      if (content?.bubble.text) shown.push(content.bubble.text);
    },
  });
  const callbacks = (name: string, throws = false) => ({
    onAction: () => {},
    onSubmit: () => {},
    onDismiss: () => {
      dismissed.push(name);
      if (throws) throw new Error("callback failed");
    },
  });
  const current = arbiter.show("one", { text: "current", priority: "normal", durationMs: 20 }, callbacks("current", true));
  const queued = arbiter.show("two", { text: "queued", priority: "normal" }, callbacks("queued"));
  const pinned = arbiter.show("three", { text: "pinned", priority: "normal", pin: true, durationMs: 20 }, callbacks("pinned"));

  assert.throws(() => arbiter.dispose(), AggregateError);
  arbiter.dispose();
  await current.update({ text: "late", priority: "normal" });
  await queued.pin();
  await pinned.unpin();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual(shown, ["current", "pinned"]);
  assert.deepEqual(dismissed.sort(), ["current", "pinned", "queued"]);
  assert.deepEqual(arbiter.snapshot(), { current: null, pinned: null, queued: 0 });
  assert.throws(() => arbiter.show("late", { text: "late", priority: "normal" }, callbacks("late")), /disposed/);
});

test("disposal from a presentation callback does not arm a late timeout", async () => {
  let dismissed = 0;
  const arbiter = new PetBubbleArbiter({
    present: (_slot, content) => {
      if (content) arbiter.dispose();
    },
  });
  arbiter.show("plugin", { text: "current", priority: "normal", durationMs: 10 }, {
    onAction: () => {},
    onSubmit: () => {},
    onDismiss: () => { dismissed++; },
  });
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(dismissed, 1);
});
