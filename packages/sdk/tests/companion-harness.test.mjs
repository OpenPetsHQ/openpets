import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestHarness } from "../dist/testing.js";

const pets = [
  { companionId: "one", petId: "cat", name: "Cat", visible: true },
  { companionId: "two", petId: "dog", name: "Dog", visible: true },
];
const capability = (companionId, revision = "r1") => ({
  available: true, companionId, appearanceRevision: revision,
  states: ["idle"], actions: ["greet"],
  movement: { left: true, right: true },
});

test("self-perception exposes geometry and visibility without artwork animation state", async () => {
  const h = createTestHarness({ async start() {} }, { initialPets: pets });
  const state = await h.ctx.pets.get("one").getState();
  assert.deepEqual(state.position, { x: 100, y: 100 });
  assert.deepEqual(state.bounds, { x: 100, y: 100, width: 220, height: 240 });
  assert.equal(state.visible, true);
  assert.equal(state.dragging, false);
  assert.equal("currentAnimation" in state, false);
  await h.stop();
});

test("presenter resolution pins operations and state across target changes", async () => {
  const h = createTestHarness({ async start() {} }, { nowMs: 1000, initialPets: pets });
  h.companions.setCapabilities(capability("one"));
  h.companions.setCapabilities(capability("two"));
  const held = await h.ctx.pet.holdState("resting");
  const action = h.ctx.pet.perform("greet");
  h.companions.setTarget("two", "one");
  assert.equal((await h.ctx.pet.capabilities()).companionId, "two");
  assert.equal(held.companionId, "one");
  await held.update("focusing");
  assert.equal(h.companions.state("one"), "focusing");
  h.companions.complete("one", "completed");
  assert.equal((await action).companionId, "one");
  await held.release();
  await held.release();
  await assert.rejects(held.update("idle"));
  assert.equal(h.companions.state("one"), "idle");
  await h.stop();
});

test("unavailable and unsupported presentation stays truthful", async () => {
  const h = createTestHarness({ async start() {} }, { nowMs: 1000, initialPets: [] });
  assert.deepEqual(await h.ctx.pet.capabilities(), { available: false });
  assert.equal((await h.ctx.pet.perform("greet")).status, "unsupported");
  await assert.rejects(h.ctx.pet.holdState("resting"));
  h.setPets(pets);
  h.companions.setTarget(null, "one");
  assert.equal((await h.ctx.pet.perform("greet")).status, "unsupported");
  await h.stop();
});

test("absolute deadlines cover blocked queue and active playback", async () => {
  const h = createTestHarness({ async start() {} }, { nowMs: 1000, initialPets: pets });
  h.companions.setCapabilities(capability("one"));
  h.companions.setBlocked("one", true);
  const queued = h.ctx.pet.perform("greet", { expiresAt: 1100 });
  await h.clock.advance(100);
  assert.equal((await queued).status, "expired");
  h.companions.setBlocked("one", false);
  const active = h.ctx.pet.perform("greet", { expiresAt: 1200 });
  await h.clock.advance(100);
  assert.equal((await active).status, "expired");
  h.companions.setBlocked("one", true);
  const bounded = h.ctx.pet.perform("greet", { expiresAt: 9999999 });
  await h.clock.advance(120000);
  assert.equal((await bounded).status, "expired");
  await h.stop();
});

test("a scheduled callback awaiting playback reaches its fake-clock expiry", async () => {
  let result;
  const h = createTestHarness({
    async start(ctx) {
      await ctx.schedule.once("presentation", 100, async () => {
        result = await ctx.pet.perform("greet", { expiresAt: 1200 });
      });
    },
  }, { nowMs: 1000, initialPets: pets });
  h.companions.setCapabilities(capability("one"));
  await h.start();
  await h.clock.advance(150);
  assert.equal(result, undefined);
  await h.clock.advance(50);
  assert.equal(result?.status, "expired");
  await h.stop();
});

test("fake-clock advancement awaits ordinary callbacks and records errors", async () => {
  let completed = false;
  let completedAt;
  const h = createTestHarness({
    async start(ctx) {
      await ctx.schedule.once("work", 100, async () => {
        await Promise.resolve();
        await Promise.resolve();
        completed = true;
        completedAt = h.clock.now();
      });
      await ctx.schedule.once("error", 200, async () => {
        throw new Error("scheduled failure");
      });
    },
  }, { nowMs: 1000 });
  await h.start();
  h.clock.setTimer(1150, () => {});
  await h.clock.advance(200);
  assert.equal(completed, true);
  assert.equal(completedAt, 1100);
  assert.deepEqual(h.calls.errors, ["scheduled failure"]);
  await h.stop();
});

test("execution watchdog fails active playback without completing queued actions", async () => {
  const h = createTestHarness({ async start() {} }, { nowMs: 1000, initialPets: pets });
  h.companions.setCapabilities(capability("one"));
  const active = h.ctx.pet.perform("greet", { expiresAt: 60000 });
  const queued = h.ctx.pet.perform("greet", { expiresAt: 60000 });
  await h.clock.advance(20000);
  assert.equal((await active).status, "failed");
  h.companions.complete("one", "completed");
  assert.equal((await queued).status, "completed");
  await h.stop();
});

test("replacement, hidden presenter and plugin stop invalidate owned operations", async () => {
  const h = createTestHarness({ async start() {} }, { nowMs: 1000, initialPets: pets });
  h.companions.setCapabilities(capability("one"));
  const state = await h.ctx.pet.holdState("processing");
  const action = h.ctx.pet.perform("greet");
  h.companions.setCapabilities(capability("one", "r2"));
  assert.equal((await action).status, "cancelled");
  await assert.rejects(state.update("idle"));
  const hiddenState = await h.ctx.pet.holdState("speaking");
  h.setPets([{ ...pets[0], visible: false }, pets[1]]);
  await assert.rejects(hiddenState.update("idle"));
  h.companions.setTarget("two", "two");
  h.companions.setCapabilities(capability("two"));
  const finalState = await h.ctx.pet.holdState("resting");
  const finalAction = h.ctx.pet.perform("greet");
  await h.stop();
  assert.equal((await finalAction).status, "cancelled");
  await assert.rejects(finalState.update("idle"));
  await finalState.release();
});
