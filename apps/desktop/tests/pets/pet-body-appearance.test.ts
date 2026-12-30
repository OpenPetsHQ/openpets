import assert from "node:assert/strict";
import { it } from "node:test";
import { createMotionAppearance, createPetBodyState } from "../../src/pets/pet-body-state.js";
import type { MotionActivityBodyState, MotionBodyDescriptor, PetBodySnapshot } from "../../src/pets/pet-body-contract.js";
import { validatePetPackageMetadata, type PetPackage } from "@open-pets/pet-format/package";

const assets = { snapshotId: "snapshot" } as MotionBodyDescriptor;

it("resolves Motion metadata and outfit only after the first committed frame", () => {
  const pkg = validatePetPackageMetadata({
    format: "motion", version: 2, id: "cat", displayName: "Cat", description: "Cat",
    geometry: { width: 10, height: 12, pixelsPerUnit: 1, footAnchor: { x: 5, y: 12 } },
    clips: { body: { file: "clips/body.webp", frames: 2 } },
    animations: { idle: { play: "loop", loop: "body" } },
    bindings: { idle: [{ animation: "idle" }], movement: { left: "idle", right: "idle" }, states: { listening: [{ animation: "idle" }] } },
    wardrobe: { outfits: [{ id: "coat", displayName: "Coat", bindings: { idle: [{ animation: "idle" }], movement: { left: "idle", right: "idle" } } }], schedule: [] },
  }, "cat");
  if (pkg.format !== "motion") throw new Error("Expected motion");
  const snapshots: PetBodySnapshot[] = [];
  const state = createPetBodyState((snapshot) => snapshots.push(snapshot), () => {});
  const descriptor = { snapshotId: "first", metadata: pkg.metadata } as MotionBodyDescriptor;
  const first = state.prepareMotionAppearance(descriptor, "default", "initial", false);
  state.publishMotionAppearance(first);
  assert.equal(state.committedAppearance("companion"), null);
  const epoch = snapshots.at(-1)!.input.epoch;
  state.result({ epoch, snapshotId: "first", presentationId: first.presentationId, outfitId: "default", playbackId: 1, outcome: "started" });
  assert.deepEqual(state.committedAppearance("companion")!.capabilities.states, ["idle", "listening"]);
  const pending = state.prepareMotionAppearance(descriptor, "coat", "manual", false);
  state.publishMotionAppearance(pending);
  assert.equal(state.committedAppearance("companion")!.capabilities.appearanceRevision, first.presentationId);
  state.result({ epoch, snapshotId: "first", presentationId: pending.presentationId, outfitId: "coat", playbackId: 2, outcome: "failed" });
  assert.deepEqual(state.committedAppearance("companion")!.capabilities.states, ["idle", "listening"]);
  const retry = state.prepareMotionAppearance(descriptor, "coat", "manual", true);
  state.publishMotionAppearance(retry);
  state.result({ epoch, snapshotId: "first", presentationId: retry.presentationId, outfitId: "coat", playbackId: 3, outcome: "started" });
  assert.deepEqual(state.committedAppearance("companion")!.capabilities.states, ["idle"]);
  assert.equal(state.committedAppearance("companion")!.capabilities.appearanceRevision, retry.presentationId);
});

it("pins semantic finite results to request, epoch, presentation and playback", () => {
  const pkg = validatePetPackageMetadata({
    format: "motion", version: 2, id: "cat", displayName: "Cat", description: "Cat",
    geometry: { width: 10, height: 12, pixelsPerUnit: 1, footAnchor: { x: 5, y: 12 } },
    clips: { body: { file: "clips/body.webp", frames: 2 } },
    animations: { idle: { play: "loop", loop: "body" }, wave: { play: "once", clip: "body" } },
    bindings: { idle: [{ animation: "idle" }], movement: { left: "idle", right: "idle" }, actions: { greet: [{ animation: "wave" }] } },
  }, "cat");
  if (pkg.format !== "motion") throw new Error("Expected motion");
  const snapshots: PetBodySnapshot[] = [];
  const outcomes: string[] = [];
  const state = createPetBodyState((snapshot) => snapshots.push(snapshot), () => {});
  const appearance = state.prepareMotionAppearance({ snapshotId: "snapshot", metadata: pkg.metadata } as MotionBodyDescriptor, "default", "initial", false);
  state.publishMotionAppearance(appearance);
  const epoch = snapshots.at(-1)!.input.epoch;
  const target = { epoch, snapshotId: "snapshot", presentationId: appearance.presentationId, outfitId: "default", playbackId: 1 };
  state.result({ ...target, outcome: "started" });
  state.startFiniteAction("first", "greet", appearance.presentationId, (outcome) => outcomes.push(outcome));
  state.result({ ...target, playbackId: 2, intentId: "first", outcome: "started" });
  state.result({ ...target, playbackId: 3, intentId: "first", outcome: "completed" });
  state.result({ ...target, epoch: "old", playbackId: 2, intentId: "first", outcome: "completed" });
  assert.equal(outcomes.length, 0);
  state.cancelFiniteAction("first");
  state.startFiniteAction("second", "greet", appearance.presentationId, (outcome) => outcomes.push(outcome));
  state.cancelFiniteAction("first");
  state.result({ ...target, playbackId: 2, intentId: "first", outcome: "completed" });
  assert.deepEqual(outcomes, ["cancelled"]);
  state.documentLost();
  state.result({ ...target, playbackId: 4, intentId: "second", outcome: "completed" });
  assert.deepEqual(outcomes, ["cancelled", "cancelled"]);
});

it("fetch stage receipts ignore old request and document generations", () => {
  const snapshots: PetBodySnapshot[] = [];
  const outcomes: string[] = [];
  const state = createPetBodyState(snapshot => snapshots.push(snapshot), () => {});
  const appearance = state.prepareMotionAppearance(assets, "default", "initial", false);
  state.publishMotionAppearance(appearance);
  const epoch = snapshots.at(-1)!.input.epoch;
  const target = { epoch, snapshotId: "snapshot", presentationId: appearance.presentationId, outfitId: "default" };
  state.result({ ...target, playbackId: 1, outcome: "started" });
  state.startFetchAction({ id: "first", stage: "pickup" }, appearance.presentationId, outcome => outcomes.push(`first:${outcome}`));
  state.result({ ...target, playbackId: 2, intentId: "first", outcome: "started" });
  state.startFetchAction({ id: "second", stage: "release" }, appearance.presentationId, outcome => outcomes.push(`second:${outcome}`));
  state.result({ ...target, playbackId: 2, intentId: "first", outcome: "completed" });
  state.result({ ...target, epoch: "stale", playbackId: 3, intentId: "second", outcome: "started" });
  state.documentLost();
  state.result({ ...target, playbackId: 3, intentId: "second", outcome: "completed" });
  assert.deepEqual(outcomes, ["first:started", "first:cancelled", "second:cancelled"]);
});

it("reports Classic capabilities only after commit and keeps the committed revision through unrelated refreshes", () => {
  const state = createPetBodyState(() => {}, () => {});
  const pet: PetPackage = { format: "classic", metadata: {
    id: "cat", displayName: "Cat", description: "Cat", spritesheetPath: "spritesheet.webp",
    wardrobe: { outfits: [{ id: "night", displayName: "Night", spritesheetPath: "outfits/night.webp" }], schedule: [] },
  } };
  assert.equal(state.committedAppearance("companion"), null);
  state.commitClassicAppearance(pet, "default", "base");
  const initial = state.committedAppearance("companion")!;
  assert.equal(initial.capabilities.companionId, "companion");
  assert.equal(state.committedAppearance("companion")!.capabilities.appearanceRevision, initial.capabilities.appearanceRevision);
  state.commitClassicAppearance(pet, "default", "base");
  assert.equal(state.committedAppearance("companion")!.capabilities.appearanceRevision, initial.capabilities.appearanceRevision);
  state.commitClassicAppearance(pet, "night", "night");
  assert.notEqual(state.committedAppearance("companion")!.capabilities.appearanceRevision, initial.capabilities.appearanceRevision);
  state.documentLost();
  assert.equal(state.committedAppearance("companion"), null);
});

it("cancels Classic preparation on replacement and ignores its late bytes", async () => {
  const snapshots: PetBodySnapshot[] = [];
  const outcomes: string[] = [];
  const state = createPetBodyState((snapshot) => snapshots.push(snapshot), () => {});
  const pet: PetPackage = { format: "classic", metadata: {
    id: "cat", displayName: "Cat", description: "Cat", spritesheetPath: "spritesheet.webp",
    activities: [{ id: "dance", displayName: "Dance", outfitId: "default", spritesheetPath: "activities/dance.webp", frameCount: 4, fps: 4 }],
  } };
  state.commitClassicAppearance(pet, "default", "one");
  const revision = state.committedAppearance("companion")!.capabilities.appearanceRevision;
  let finish!: (value: { imageUrl: string; scale: number }) => void;
  state.startFiniteAction("old", "pet:cat:dance", revision, outcome => outcomes.push(outcome),
    () => new Promise(resolve => { finish = resolve; }));
  state.commitClassicAppearance(pet, "default", "two");
  finish({ imageUrl: "data:image/webp;base64,YQ==", scale: 1 });
  await Promise.resolve();
  assert.deepEqual(outcomes, ["cancelled"]);
  assert.equal(snapshots.at(-1)!.input.semanticAction, undefined);
});

it("settles Classic completion only for its current epoch, revision and playback", async () => {
  const snapshots: PetBodySnapshot[] = [];
  const outcomes: string[] = [];
  const state = createPetBodyState((snapshot) => snapshots.push(snapshot), () => {});
  const pet: PetPackage = { format: "classic", metadata: {
    id: "cat", displayName: "Cat", description: "Cat", spritesheetPath: "spritesheet.webp",
    activities: [{ id: "dance", displayName: "Dance", outfitId: "default", spritesheetPath: "activities/dance.webp", frameCount: 4, fps: 4 }],
  } };
  state.commitClassicAppearance(pet, "default", "one");
  const revision = state.committedAppearance("companion")!.capabilities.appearanceRevision;
  state.startFiniteAction("request", "pet:cat:dance", revision, outcome => outcomes.push(outcome),
    async () => ({ imageUrl: "data:image/webp;base64,YQ==", scale: 1 }));
  await Promise.resolve();
  const epoch = snapshots.at(-1)!.input.epoch;
  const result = { epoch, snapshotId: revision, presentationId: revision, outfitId: "default", intentId: "request", playbackId: 4 };
  state.result({ ...result, outcome: "started" });
  state.result({ ...result, playbackId: 5, outcome: "completed" });
  state.result({ ...result, presentationId: "old", outcome: "completed" });
  assert.equal(outcomes.length, 0);
  state.result({ ...result, outcome: "completed" });
  state.result({ ...result, outcome: "completed" });
  assert.deepEqual(outcomes, ["completed"]);
});

it("publishes only the committed body, restoring it after replacement failure", () => {
  const snapshots: PetBodySnapshot[] = [];
  const bodies: Array<MotionActivityBodyState | null> = [];
  const state = createPetBodyState((snapshot) => snapshots.push(snapshot), () => {}, (body) => bodies.push(body));
  state.ready();
  assert.equal(bodies.at(-1), null);
  const a = state.prepareMotionAppearance(assets, "default", "initial", false);
  state.publishMotionAppearance(a);
  assert.equal(bodies.at(-1)?.appearancePending, true);
  const epoch = snapshots.at(-1)!.input.epoch;
  state.result({ epoch, snapshotId: "snapshot", presentationId: a.presentationId, outfitId: "default", playbackId: 1, outcome: "started" });
  assert.equal(bodies.at(-1)?.committed, a);
  assert.equal(bodies.at(-1)?.appearancePending, false);
  const count = bodies.length;
  const hud = state.prepareMotionAppearance(assets, "default", "manual", false);
  state.publishMotionAppearance(hud);
  assert.equal(bodies.length, count);
  const b = state.prepareMotionAppearance(assets, "night", "scheduled", false);
  state.publishMotionAppearance(b);
  assert.equal(bodies.at(-1)?.committed, a);
  assert.equal(bodies.at(-1)?.appearancePending, true);
  state.result({ epoch, snapshotId: "snapshot", presentationId: b.presentationId, outfitId: "night", playbackId: 2, outcome: "failed" });
  assert.equal(bodies.at(-1)?.committed, a);
  assert.equal(bodies.at(-1)?.appearancePending, false);
});

it("keeps the same appearance for HUD updates and allocates for explicit retry", () => {
  let next = 0;
  const allocate = () => String(++next);
  const first = createMotionAppearance(null, assets, "default", "initial", false, allocate);
  assert.equal(createMotionAppearance(first, assets, "default", "manual", false, allocate), first);
  assert.notEqual(createMotionAppearance(first, assets, "default", "manual", true, allocate).presentationId, first.presentationId);
  assert.notEqual(createMotionAppearance(first, assets, "night", "scheduled", false, allocate).presentationId, first.presentationId);
});

it("promotes a scheduled outfit once when the same outfit is manually chosen", () => {
  const snapshots: PetBodySnapshot[] = [];
  const state = createPetBodyState((snapshot) => snapshots.push(snapshot), () => {});
  const scheduled = state.prepareMotionAppearance(assets, "night", "scheduled", false);
  state.publishMotionAppearance(scheduled);
  const hud = state.prepareMotionAppearance(assets, "night", "manual", false);
  assert.equal(hud, scheduled);
  state.publishMotionAppearance(hud);
  const manual = state.prepareMotionAppearance(assets, "night", "manual", false, true);
  assert.notEqual(manual.presentationId, scheduled.presentationId);
  assert.equal(manual.reason, "manual");
  state.publishMotionAppearance(manual);
  assert.equal(state.prepareMotionAppearance(assets, "night", "manual", false), manual);
  assert.equal(snapshots.at(-1)!.motion, manual);
});

it("tracks a newly started event on the presented outfit while replacement is pending", () => {
  const snapshots: PetBodySnapshot[] = [];
  const results: string[] = [];
  const state = createPetBodyState((snapshot) => snapshots.push(snapshot), (appearance, outcome) => results.push(`${appearance.presentationId}:${outcome}`));
  const a = state.prepareMotionAppearance(assets, "default", "initial", false);
  state.publishMotionAppearance(a);
  const epoch = snapshots.at(-1)!.input.epoch;
  state.result({ epoch, snapshotId: "snapshot", presentationId: a.presentationId, outfitId: "default", playbackId: 1, outcome: "started" });
  const b = state.prepareMotionAppearance(assets, "night", "scheduled", false);
  state.publishMotionAppearance(b);
  state.react("success");
  const intentId = snapshots.at(-1)!.input.event!.id;
  state.result({ epoch, snapshotId: "snapshot", presentationId: a.presentationId, outfitId: "default", playbackId: 7, intentId, outcome: "started" });
  state.result({ epoch, snapshotId: "snapshot", presentationId: a.presentationId, outfitId: "default", playbackId: 8, intentId, outcome: "completed" });
  assert.equal(snapshots.at(-1)!.input.event?.id, intentId);
  state.result({ epoch, snapshotId: "snapshot", presentationId: a.presentationId, outfitId: "default", playbackId: 7, intentId, outcome: "completed" });
  assert.equal(snapshots.at(-1)!.input.event, undefined);
  state.result({ epoch, snapshotId: "snapshot", presentationId: b.presentationId, outfitId: "night", playbackId: 2, outcome: "started" });
  assert.deepEqual(results, [`${a.presentationId}:started`, `${b.presentationId}:started`]);
});

it("accepts old semantic completion while a new outfit is pending, rejecting stale presentations", () => {
  const snapshots: PetBodySnapshot[] = [];
  const results: string[] = [];
  const state = createPetBodyState((snapshot) => snapshots.push(snapshot), (appearance, outcome) => results.push(`${appearance.presentationId}:${outcome}`));
  const a = state.prepareMotionAppearance(assets, "default", "initial", false);
  assert.equal(state.publishMotionAppearance(a), true);
  const epoch = snapshots.at(-1)!.input.epoch;
  state.react("success");
  const intentId = snapshots.at(-1)!.input.event!.id;
  state.result({ epoch, snapshotId: "snapshot", presentationId: a.presentationId, outfitId: "default", playbackId: 1, intentId, outcome: "started" });
  const b = state.prepareMotionAppearance(assets, "night", "scheduled", false);
  state.publishMotionAppearance(b);
  state.result({ epoch, snapshotId: "snapshot", presentationId: b.presentationId, outfitId: "night", playbackId: 2, outcome: "deferred" });
  assert.equal(snapshots.at(-1)!.input.event?.id, intentId);
  state.result({ epoch, snapshotId: "snapshot", presentationId: a.presentationId, outfitId: "default", playbackId: 9, intentId, outcome: "completed" });
  assert.equal(snapshots.at(-1)!.input.event?.id, intentId);
  state.result({ epoch, snapshotId: "snapshot", presentationId: a.presentationId, outfitId: "default", playbackId: 1, intentId, outcome: "completed" });
  assert.equal(snapshots.at(-1)!.input.event, undefined);
  state.result({ epoch, snapshotId: "snapshot", presentationId: a.presentationId, outfitId: "default", playbackId: 3, outcome: "started" });
  state.result({ epoch, snapshotId: "snapshot", presentationId: b.presentationId, outfitId: "night", playbackId: 2, outcome: "started" });
  assert.deepEqual(results, [`${a.presentationId}:started`, `${b.presentationId}:deferred`, `${b.presentationId}:started`]);
});

it("rejects a candidate superseded before publication", () => {
  const state = createPetBodyState(() => {}, () => {});
  const a = state.prepareMotionAppearance(assets, "default", "initial", false);
  const b = state.prepareMotionAppearance(assets, "night", "manual", false);
  assert.equal(state.publishMotionAppearance(a), false);
  assert.equal(state.publishMotionAppearance(b), true);
});
