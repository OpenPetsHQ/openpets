import assert from "node:assert/strict";

import { createPetModelPool } from "../../src/renderer/src/pets/pet-model-pool.js";

interface FakeView {
  readonly name: string;
  isDisposed: boolean;
  dispose(): void;
}

const keepMs = 20;
const built: FakeView[] = [];
const build = (name: string) => async (): Promise<FakeView> => {
  const view: FakeView = { name, isDisposed: false, dispose: () => { view.isDisposed = true; } };
  built.push(view);
  return view;
};
const settle = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const pool = createPetModelPool<FakeView>(keepMs);
const otto = {};
const cat = {};

// Pointing at a card starts the build; the click that follows takes it over, even before it is ready.
const card = pool.lease(otto, build("otto"));
card.release();
const page = pool.lease(otto, build("otto again"));
assert.equal((await page.view).name, "otto", "the page takes over what the card started");
await settle(keepMs * 2);
assert.equal(built[0]?.isDisposed, false, "a view in use outlives the waiting time");

// Two places at once never draw on the same canvas.
const second = pool.lease(otto, build("second"));
assert.equal((await second.view).name, "second");
second.release();
page.release();
await settle();
assert.equal(built.find((view) => view.name === "second")?.isDisposed, true, "only the last one waits");

// Nobody came back for it.
await settle(keepMs * 2);
assert.equal(built[0]?.isDisposed, true, "an unused view gives its memory back");

// A broken view is never handed out again.
const broken = pool.lease(cat, build("broken"));
await broken.view;
broken.discard();
broken.release();
const fresh = pool.lease(cat, build("fresh"));
assert.equal((await fresh.view).name, "fresh");
fresh.release();

// Neither is a build that failed.
const failing = pool.lease(otto, () => Promise.reject(new Error("no graphics card")));
await assert.rejects(failing.view, /no graphics card/);
failing.release();
const retried = pool.lease(otto, build("retried"));
assert.equal((await retried.view).name, "retried");
retried.discard();
await settle(keepMs * 2);
assert.equal(built.every((view) => view.isDisposed), true);

console.log("3D pet pool passed.");
