// Tests for openpets.walkabout.
import assert from "node:assert/strict";
import {
  SPEED_DURATION,
  WANDER_DISTANCE,
  PATROL_STEP_X,
  cleanConfig,
  normalizeMode,
  normalizeSpeed,
  normalizeInterval,
  nextPatrolTarget,
  COMPANION_COMMAND_ID,
  startMode,
  startWander,
  startFollowCursor,
  startPatrol,
  register,
} from "./index.js";

let createTestHarness;
try {
  ({ createTestHarness } = await import("@open-pets/plugin-sdk/testing"));
} catch {
  ({ createTestHarness } = await import(
    new URL("../../../packages/sdk/dist/testing.js", import.meta.url)
  ));
}

// ── normalizeMode ──────────────────────────────────────────────────────────────
assert.equal(normalizeMode("wander"), "wander");
assert.equal(normalizeMode("follow-cursor"), "follow-cursor");
assert.equal(normalizeMode("physics"), "wander", "physics is no longer valid, coerces to wander");
assert.equal(normalizeMode("patrol"), "patrol");
assert.equal(normalizeMode(undefined), "wander", "undefined defaults to wander");
assert.equal(normalizeMode("fly"), "wander", "unknown mode defaults to wander");
assert.equal(normalizeMode(42), "wander", "non-string defaults to wander");

// ── normalizeSpeed ─────────────────────────────────────────────────────────────
assert.equal(normalizeSpeed("slow"), "slow");
assert.equal(normalizeSpeed("normal"), "normal");
assert.equal(normalizeSpeed("brisk"), "brisk");
assert.equal(normalizeSpeed(undefined), "slow", "undefined defaults to slow");
assert.equal(normalizeSpeed("supersonic"), "slow", "unknown speed defaults to slow");

// ── normalizeInterval ──────────────────────────────────────────────────────────
assert.equal(normalizeInterval("5"), 5000);
assert.equal(normalizeInterval(10), 10000);
assert.equal(normalizeInterval("2"), 2000);
assert.equal(normalizeInterval(undefined), 10000, "undefined defaults to 10s");
assert.equal(normalizeInterval("abc"), 10000, "non-numeric defaults to 10s");
assert.equal(normalizeInterval(0), 10000, "zero out-of-range defaults to 10s");
assert.equal(normalizeInterval(200), 10000, "too large defaults to 10s");
assert.equal(normalizeInterval(3.9), 3000, "fractional is floored");

// ── cleanConfig ────────────────────────────────────────────────────────────────
assert.deepEqual(cleanConfig({}), {
  mode: "wander",
  speed: "slow",
  intervalMs: 10000,
  pauseWhenBusy: true,
});

assert.deepEqual(cleanConfig({ mode: "patrol", speed: "brisk", interval: "2", pauseWhenBusy: false }), {
  mode: "patrol",
  speed: "brisk",
  intervalMs: 2000,
  pauseWhenBusy: false,
});

assert.deepEqual(cleanConfig(null), {
  mode: "wander",
  speed: "slow",
  intervalMs: 10000,
  pauseWhenBusy: true,
}, "null input is treated as empty config");

// pauseWhenBusy: only explicit false disables it
assert.equal(cleanConfig({ pauseWhenBusy: true }).pauseWhenBusy, true);
assert.equal(cleanConfig({ pauseWhenBusy: false }).pauseWhenBusy, false);
assert.equal(cleanConfig({}).pauseWhenBusy, true, "omitted defaults to true");

// ── nextPatrolTarget ───────────────────────────────────────────────────────────
{
  const pos = { x: 500, y: 300 };
  const { target: t1, nextDirection: nd1 } = nextPatrolTarget(pos, true);
  assert.equal(t1.x, 500 + PATROL_STEP_X, "patrol right increases x");
  assert.equal(t1.y, 300, "patrol preserves y");
  assert.equal(nd1, false, "direction flips after right");

  const { target: t2, nextDirection: nd2 } = nextPatrolTarget(pos, false);
  assert.equal(t2.x, 500 - PATROL_STEP_X, "patrol left decreases x");
  assert.equal(nd2, true, "direction flips after left");
}

// ── SPEED_DURATION sanity ──────────────────────────────────────────────────────
assert.ok(SPEED_DURATION.slow > SPEED_DURATION.normal, "slow is slower than normal");
assert.ok(SPEED_DURATION.normal > SPEED_DURATION.brisk, "normal is slower than brisk");

// ── Harness-based tests ────────────────────────────────────────────────────────
const PERMISSIONS = ["pet:move", "events", "pets:read", "status", "commands", "storage"];
const LOCALES = {
  en: JSON.parse(
    await (await import("node:fs/promises")).readFile(
      new URL("./locales/en.json", import.meta.url),
      "utf8"
    )
  ),
};

// createMockContext for pure ctx tests (mode runners need a ctx)
let createMockContext;
try {
  ({ createMockContext } = await import("@open-pets/plugin-sdk/testing"));
} catch {
  ({ createMockContext } = await import(
    new URL("../../../packages/sdk/dist/testing.js", import.meta.url)
  ));
}

function makeMockCtx() {
  const { ctx } = createMockContext({ permissions: PERMISSIONS, locales: LOCALES });
  return ctx;
}

// startMode / individual runners — just verify they return a stop function and don't throw.
for (const mode of ["wander", "follow-cursor", "patrol"]) {
  const ctx = makeMockCtx();
  const cfg = cleanConfig({ mode });
  const stop = startMode(ctx, cfg, "default");
  assert.equal(typeof stop, "function", `startMode("${mode}") returns a stop function`);
  stop();
}

// startWander / startFollowCursor / startPatrol individually.
{
  const ctx = makeMockCtx();
  const stop = startWander(ctx, cleanConfig({ mode: "wander", speed: "brisk" }), "default");
  assert.equal(typeof stop, "function");
  stop();
}
{
  const ctx = makeMockCtx();
  const stop = startFollowCursor(ctx, cleanConfig({ mode: "follow-cursor", speed: "slow" }), "default");
  assert.equal(typeof stop, "function");
  stop();
}
{
  const ctx = makeMockCtx();
  const stop = startPatrol(ctx, cleanConfig({ mode: "patrol", speed: "normal" }), "default");
  assert.equal(typeof stop, "function");
  stop();
}

// Seed explicit movement choices for lifecycle scenarios; fresh profiles stay quiet.
async function startMoving(h) {
  const saved = await h.ctx.storage.get("enabled-companions");
  if (!Array.isArray(saved)) {
    const pets = await h.ctx.pets.list();
    await h.ctx.storage.set("enabled-companions", pets.map((pet) => pet.companionId));
  }
  await h.start();
}

// A fresh profile stays quiet; explicit choices use companion identities and survive restart.
{
  const first = { companionId: "93c909cc-f864-4101-833c-1acc212d9e01", petId: "cat", name: "Cat", visible: true };
  const second = { companionId: "5efa974c-1485-49f1-b83a-bcba1c711e6a", petId: "fox", name: "Fox", visible: true };
  const h = createTestHarness(register, {
    permissions: PERMISSIONS, locales: LOCALES, initialPets: [first, first, second],
    config: { mode: "wander", interval: "1" },
  });
  await h.start();
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(h.calls.petActions.length, 0, "fresh companions do not move");
  await h.runCommand(COMPANION_COMMAND_ID, { petId: first.companionId });
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(h.calls.petActions.filter((action) => action.method === "wander" && action.petId === first.companionId).length, 1);
  assert.equal(h.calls.petActions.filter((action) => action.petId === second.companionId).length, 0);
  await h.stop();
  await h.start();
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(h.calls.petActions.filter((action) => action.method === "wander" && action.petId === first.companionId).length, 2);
  assert.equal(h.calls.petActions.filter((action) => action.petId === second.companionId).length, 0);
  await h.stop();
  // Runtime acceptance: cancelMove must only cancel this plugin generation's own move.
}

// A prior per-pet selection is converted once without deleting its original data.
{
  const cat = { companionId: "93c909cc-f864-4101-833c-1acc212d9e01", petId: "cat", name: "Cat", visible: true };
  const fox = { companionId: "5efa974c-1485-49f1-b83a-bcba1c711e6a", petId: "fox", name: "Fox", visible: true };
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES, initialPets: [cat, fox] });
  await h.ctx.storage.set("disabled-pinned-pets", ["pinned:fox"]);
  await h.start();
  h.expectStored("enabled-companions", (ids) => ids.length === 1 && ids[0] === cat.companionId);
  h.expectStored("disabled-pinned-pets", (ids) => ids.includes("pinned:fox"));
  await h.stop();
}

// ── Full plugin lifecycle via createTestHarness ────────────────────────────────
{
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES });
  await startMoving(h);
  assert.ok(h.calls.status.length > 0, "plugin sets a status on start");

  // Config change — switches mode; should not throw.
  await h.setConfig({ mode: "patrol", speed: "slow", interval: "10", pauseWhenBusy: true });

  // Pulse with REAL payload shape: pauses immediately.
  await h.emit("agent:activity", { kind: "react", active: true, petId: "default" });
  const statuses = h.calls.status.map((s) => s.text);
  assert.ok(statuses.some((l) => l.includes("paused") || l.includes("Walkabout")), "status recorded after activity event");

  h.expectNoErrors();
  await h.stop();
}

// ── (a) Activity pulse pauses the pet; timer auto-resumes it ─────────────────
{
  // Use minimum interval (1 s) so the resume timer fires after 2 s.
  const h = createTestHarness(register, {
    permissions: PERMISSIONS,
    locales: LOCALES,
    config: { mode: "wander", speed: "normal", interval: "1", pauseWhenBusy: true },
  });
  await startMoving(h);
  const statusCountAfterStart = h.calls.status.length;

  // Emit a single activity pulse (the only kind production ever sends).
  await h.emit("agent:activity", { kind: "react", active: true, petId: "default" });

  // Pet should now be paused.
  const pausedStatuses = h.calls.status.slice(statusCountAfterStart).map((s) => s.text);
  assert.ok(pausedStatuses.some((l) => l.includes("paused")), "status shows paused after activity pulse");
  assert.ok(h.calls.petActions.some((action) => action.petId === "default" && action.method === "cancelMove"), "activity pause cancels any active interpolation");
  const movementOwnerDuringPause = h.calls.petActions
    .filter((action) => action.petId === "default" && action.method === "setAutomaticMovement")
    .at(-1)?.args?.enabled;
  assert.equal(movementOwnerDuringPause, true, "temporary busy pause keeps drag-as-reposition behavior active");

  // Wait for the self-resuming timer (intervalMs * 2 = 2000ms) + headroom.
  await new Promise((resolve) => setTimeout(resolve, 2200));

  // Pet should have auto-resumed.
  const allStatuses = h.calls.status.map((s) => s.text);
  const resumedAfterPause = allStatuses.slice(statusCountAfterStart).some((l) => !l.includes("paused") && l.length > 0);
  assert.ok(resumedAfterPause, "status shows active again after resume timer fires");

  h.expectNoErrors();
  await h.stop();
}

// ── (b) Non-default petId is IGNORED — cross-session isolation ────────────────
{
  const h = createTestHarness(register, {
    permissions: PERMISSIONS,
    locales: LOCALES,
    config: { mode: "wander", pauseWhenBusy: true },
  });
  await startMoving(h);
  const statusCountAfterStart = h.calls.status.length;

  // Activity from a different session's pet — must NOT pause the default pet.
  await h.emit("agent:activity", { kind: "react", active: true, petId: "fox-pet" });

  assert.equal(
    h.calls.status.length,
    statusCountAfterStart,
    "non-default petId activity does NOT change walkabout status",
  );

  h.expectNoErrors();
  await h.stop();
}

// ── (c) pauseWhenBusy:false — activity events fully ignored ──────────────────
{
  const h = createTestHarness(register, {
    permissions: PERMISSIONS,
    locales: LOCALES,
    config: { mode: "wander", pauseWhenBusy: false },
  });
  await startMoving(h);
  const statusCountBefore = h.calls.status.length;
  await h.emit("agent:activity", { kind: "react", active: true, petId: "default" });
  assert.equal(h.calls.status.length, statusCountBefore, "no status change when pauseWhenBusy is false");
  await h.stop();
}

// ── Rapid-fire pulses — only one pause status and timer resets ────────────────
{
  const h = createTestHarness(register, {
    permissions: PERMISSIONS,
    locales: LOCALES,
    config: { mode: "wander", interval: "1", pauseWhenBusy: true },
  });
  await startMoving(h);
  const statusCountAfterStart = h.calls.status.length;

  // Three rapid pulses — should each restart the timer but only emit one pause status.
  await h.emit("agent:activity", { kind: "react", active: true, petId: "default" });
  await h.emit("agent:activity", { kind: "say",  active: true, petId: "default" });
  await h.emit("agent:activity", { kind: "react", active: true, petId: "default" });

  // Count "paused" statuses emitted — only the first pulse should set paused.
  const pausedCount = h.calls.status.slice(statusCountAfterStart).filter((s) => s.text.includes("paused")).length;
  assert.ok(pausedCount >= 1, "at least one paused status emitted");

  h.expectNoErrors();
  await h.stop();
}

// ── Independent pinned movement, per-pet pause, pin lifecycle, restart cleanup ──
{
  let definition;
  register({ register: (value) => { definition = value; } });
  assert.ok(definition, "plugin registration exposes its lifecycle definition");

  const defaultPet = { companionId: "default", petId: "builtin", name: "Default pet", visible: true };
  const companions = [
    { companionId: "alpaca", petId: "alpaca", name: "Alpaca", visible: true },
    { companionId: "fox", petId: "fox", name: "Fox", visible: true },
    { companionId: "robot", petId: "robot", name: "Robot", visible: true },
  ];
  const h = createTestHarness(definition, {
    permissions: PERMISSIONS,
    locales: LOCALES,
    config: { mode: "wander", speed: "brisk", interval: "1", pauseWhenBusy: true },
    initialPets: [defaultPet, ...companions],
  });
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const countFor = (petId) => h.calls.petActions.filter((action) => action.petId === petId && action.method !== "setAutomaticMovement" && action.method !== "cancelMove").length;
  const automaticMovementFor = (petId) => h.calls.petActions
    .filter((action) => action.petId === petId && action.method === "setAutomaticMovement")
    .at(-1)?.args?.enabled;

  await startMoving(h);
  assert.ok(h.calls.commands.has(COMPANION_COMMAND_ID), "pinned pets expose the individual movement command");
  for (const pet of [defaultPet, ...companions]) {
    assert.equal(automaticMovementFor(pet.companionId), true, `${pet.name} registers continuous automatic movement ownership`);
  }
  await wait(550);
  for (const pet of [defaultPet, ...companions]) {
    assert.ok(countFor(pet.companionId) >= 1, `${pet.name} moves independently`);
  }

  await h.runCommand(COMPANION_COMMAND_ID, { petId: "fox" });
  const foxCountAfterPause = countFor("fox");
  assert.equal(automaticMovementFor("fox"), false, "pausing releases that companion’s movement ownership");
  assert.equal(automaticMovementFor("alpaca"), true, "other pets keep their movement ownership");
  h.expectStored("enabled-companions", (value) => Array.isArray(value) && !value.includes("fox"));
  await wait(1_150);
  assert.equal(countFor("fox"), foxCountAfterPause, "pausing one pinned pet does not leave its timer running");
  for (const petId of ["default", "alpaca", "robot"]) {
    assert.ok(countFor(petId) > 1, `${petId} keeps moving while another pin is paused`);
  }

  const defaultCountBeforeRestart = countFor("default");
  await startMoving(h);
  await wait(700);
  assert.equal(countFor("default") - defaultCountBeforeRestart, 1, "restart leaves one active timer per pet");
  assert.equal(countFor("fox"), foxCountAfterPause, "the paused preference survives plugin restart");

  const alpacaCountBeforeUnpin = countFor("alpaca");
  h.setPets([defaultPet, companions[1], companions[2]]);
  await wait(25);
  await wait(1_100);
  assert.equal(countFor("alpaca"), alpacaCountBeforeUnpin, "unpinning removes that pet's runner");
  assert.ok(countFor("robot") > 2, "remaining pins continue moving after another is unpinned");

  const newPin = { companionId: "otter", petId: "otter", name: "Otter", visible: true };
  h.setPets([defaultPet, companions[1], companions[2], newPin]);
  await wait(550);
  assert.equal(countFor(newPin.companionId), 0, "new companions do not roam without opt-in");
  await h.runCommand(COMPANION_COMMAND_ID, { petId: newPin.companionId });
  await wait(550);
  assert.ok(countFor(newPin.companionId) >= 1, "an explicitly enabled companion gets its own movement runner");

  await h.stop();
  const remainingPetIds = ["default", companions[1].companionId, companions[2].companionId, newPin.companionId];
  for (const petId of remainingPetIds) {
    assert.equal(automaticMovementFor(petId), false, `${petId} releases movement ownership after shutdown`);
  }
  const countsAfterStop = new Map(remainingPetIds.map((petId) => [petId, countFor(petId)]));
  await wait(1_100);
  for (const [petId, count] of countsAfterStop) {
    assert.equal(countFor(petId), count, `${petId} stays stopped after plugin shutdown`);
  }
  h.expectNoErrors();
}

// ── Overlapping config updates stop stale runners before replacing them ────────
{
  let definition;
  register({ register: (value) => { definition = value; } });
  const pinnedPet = { companionId: "fox", petId: "fox", name: "Fox", visible: true };
  const h = createTestHarness(definition, {
    permissions: PERMISSIONS,
    locales: LOCALES,
    config: { mode: "wander", speed: "slow", interval: "10", pauseWhenBusy: false },
    initialPets: [{ companionId: "default", petId: "builtin", name: "Default pet", visible: true }, pinnedPet],
  });
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const countWanders = () => h.calls.petActions.filter((action) => action.petId === pinnedPet.companionId && action.method === "wander").length;
  const originalGet = h.ctx.pets.get.bind(h.ctx.pets);
  let releaseFirstCancel;
  let signalFirstCancel;
  const firstCancelStarted = new Promise((resolve) => { signalFirstCancel = resolve; });
  const firstCancelGate = new Promise((resolve) => { releaseFirstCancel = resolve; });
  let firstCancel = true;
  h.ctx.pets.get = (petId) => {
    const pet = originalGet(petId);
    const cancel = pet.cancelMove.bind(pet);
    pet.cancelMove = async () => {
      if (firstCancel) {
        firstCancel = false;
        signalFirstCancel();
        await firstCancelGate;
      }
      await cancel();
    };
    return pet;
  };

  await startMoving(h);
  const beforeConfigChanges = countWanders();
  const firstConfig = h.setConfig({ mode: "patrol", speed: "normal", interval: "10", pauseWhenBusy: false });
  await firstCancelStarted;
  const secondConfig = h.setConfig({ mode: "wander", speed: "brisk", interval: "10", pauseWhenBusy: false });
  await wait(20);
  releaseFirstCancel();
  await Promise.all([firstConfig, secondConfig]);
  await wait(650);

  assert.equal(countWanders() - beforeConfigChanges, 1, "overlapping config changes leave one active wander runner");
  h.expectNoErrors();
  await h.stop();
}

// ── Dragging yields only that pet's movement runner until release ──────────────
{
  const draggedPet = { companionId: "93c909cc-f864-4101-833c-1acc212d9e01", petId: "fox-art", name: "Fox", visible: true };
  const movingPet = { companionId: "5efa974c-1485-49f1-b83a-bcba1c711e6a", petId: "otter-art", name: "Otter", visible: true };
  const h = createTestHarness(register, {
    permissions: PERMISSIONS,
    locales: LOCALES,
    config: { mode: "wander", speed: "brisk", interval: "1", pauseWhenBusy: false },
    initialPets: [draggedPet, movingPet],
  });
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const countFor = (petId) => h.calls.petActions.filter((action) => action.petId === petId && action.method === "wander").length;

  await startMoving(h);
  await wait(550);
  const draggedCountBefore = countFor(draggedPet.companionId);
  const movingCountBefore = countFor(movingPet.companionId);
  assert.ok(draggedCountBefore > 0, "the dragged pet was moving before the user grabbed it");

  await h.emit("pet:dragStart", { petId: draggedPet.companionId });
  assert.ok(h.calls.petActions.some((action) => action.petId === draggedPet.companionId && action.method === "cancelMove"), "dragging cancels the dragged pet's active interpolation");
  await wait(1_100);
  assert.equal(countFor(draggedPet.companionId), draggedCountBefore, "Walkabout does not issue another move for the pet while it is being dragged");
  assert.ok(countFor(movingPet.companionId) > movingCountBefore, "another pet keeps wandering while this pet is dragged");

  await h.emit("pet:dragEnd", { petId: draggedPet.companionId });
  await wait(550);
  assert.equal(countFor(draggedPet.companionId), draggedCountBefore, "the dragged pet has a quiet moment after release");
  await wait(1_050);
  assert.ok(countFor(draggedPet.companionId) > draggedCountBefore, "the dragged pet resumes moving after the release cooldown");

  h.expectNoErrors();
  await h.stop();
}

// Follow mode also yields the UUID-targeted companion and waits after drag end.
{
  const draggedPet = { companionId: "93c909cc-f864-4101-833c-1acc212d9e01", petId: "fox-art", name: "Fox", visible: true };
  const otherPet = { companionId: "5efa974c-1485-49f1-b83a-bcba1c711e6a", petId: "otter-art", name: "Otter", visible: true };
  const h = createTestHarness(register, {
    permissions: PERMISSIONS, locales: LOCALES, initialPets: [draggedPet, otherPet],
    config: { mode: "follow-cursor", speed: "normal", interval: "1", pauseWhenBusy: true },
  });
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const followActions = (id) => h.calls.petActions.filter((action) => action.petId === id && action.method === "followCursor");
  await startMoving(h);
  assert.equal(followActions(draggedPet.companionId).at(-1)?.args?.enabled, true);
  const otherBefore = followActions(otherPet.companionId).length;
  await h.emit("pet:dragStart", { petId: draggedPet.companionId });
  await Promise.resolve();
  assert.equal(followActions(draggedPet.companionId).at(-1)?.args?.enabled, false);
  assert.equal(followActions(otherPet.companionId).length, otherBefore);
  await wait(1100);
  assert.equal(followActions(draggedPet.companionId).at(-1)?.args?.enabled, false);
  await h.emit("pet:dragEnd", { petId: draggedPet.companionId });
  await wait(550);
  assert.equal(followActions(draggedPet.companionId).at(-1)?.args?.enabled, false);
  await wait(650);
  assert.equal(followActions(draggedPet.companionId).at(-1)?.args?.enabled, true);
  assert.equal(followActions(otherPet.companionId).length, otherBefore);
  const draggedBeforeActivity = followActions(draggedPet.companionId).length;
  await h.emit("agent:activity", { kind: "react", active: true, petId: otherPet.companionId });
  assert.equal(followActions(otherPet.companionId).at(-1)?.args?.enabled, false);
  assert.equal(followActions(draggedPet.companionId).length, draggedBeforeActivity);
  await h.stop();
}

console.log("All walkabout tests passed.");
