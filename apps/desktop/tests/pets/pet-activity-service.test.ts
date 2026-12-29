import assert from "node:assert/strict";
import { PetActivityService, type PetActivityCarrier } from "../../src/pets/pet-activity-service.js";
import { normalizePetActivityPreferences } from "../../src/pets/pet-activity-policy.js";
import type { PetLiveliness } from "../../src/state/app-state-core.js";

const activities = ["read", "stretch"].map((id) => ({ id, displayName: id, durationMs: 2000 }));

function fixture(enabled: readonly string[] | "default" = ["read", "stretch"]) {
  let now = 0;
  let busy: string | null = null;
  const played: Array<{ id: string; generation: number; windowId: number }> = [];
  const stopped: number[] = [];
  const failed: string[] = [];
  const playing: boolean[] = [];
  let variations = 0;
  let liveliness: PetLiveliness = "normal";
  const service = new PetActivityService({
    now: () => now, random: () => 0, enabledIds: () => (enabled === "default" ? undefined : enabled),
    liveliness: () => liveliness,
    onPlayingChanged: (_windowId, value) => playing.push(value),
    onFailure: (_pet, id, outfit, revision) => failed.push(`${id}:${outfit}:${revision}`),
  });
  const carrier = (id = 1, outfitId = "default", revision = "v1"): PetActivityCarrier => ({
    id, petId: "cat", outfitId, revision, failureRevision: revision,
    activities: outfitId === "pajamas" ? [activities[1]!] : activities,
    availabilityReason: () => busy,
    play: (activity, generation) => played.push({ id: activity.id, generation, windowId: id }),
    stop: (_activity, generation) => stopped.push(generation),
    variation: () => { variations += 1; },
  });
  service.register(carrier());
  return {
    service, played, stopped, failed, playing, carrier,
    at(value: number) { now = value; service.tick(); },
    /** Ticks every second, as an uninterrupted pet would experience it. */
    quietFor(ms: number) {
      for (let passed = 0; passed < ms; passed += 1_000) {
        now += 1_000;
        service.tick();
      }
    },
    interrupt() { service.cancel(1); },
    liveliness(value: PetLiveliness) { liveliness = value; },
    busy(value: string | null) { busy = value; },
    get variations() { return variations; },
    result(index: number, outcome: "started" | "completed" | "cancelled" | "failed") {
      const item = played[index]!;
      service.result(item.windowId, item.generation, item.id, outcome);
    },
  };
}

// Turning every trick off keeps the quiet variations going.
{
  const f = fixture([]);
  f.at(0); f.quietFor(14_000); assert.equal(f.variations, 0);
  f.quietFor(1_000); assert.equal(f.variations, 1);
  f.quietFor(105_000); assert.equal(f.variations, 8);
  assert.equal(f.played.length, 0);
}

// Pets without a saved preference run declared tricks automatically by default.
{
  const f = fixture("default");
  f.at(0); f.quietFor(59_000); assert.equal(f.played.length, 0);
  f.quietFor(1_000); assert.equal(f.played[0]?.id, "read");
}

// A pet that is interrupted every half minute still gets to its tricks and variations.
{
  const f = fixture();
  f.at(0);
  for (let round = 0; round < 3; round += 1) {
    f.quietFor(29_000);
    f.interrupt();
  }
  assert.equal(f.played.length, 1);
  assert.ok(f.variations >= 3, `only ${f.variations} variations played`);
}

// Neither starts right after an interruption, even when it was already due.
{
  const f = fixture();
  f.at(0); f.quietFor(59_000);
  const variationsBefore = f.variations;
  f.busy("working"); f.quietFor(120_000);
  assert.equal(f.played.length, 0, "a busy pet does no tricks");
  f.busy(null); f.quietFor(3_000);
  assert.equal(f.variations, variationsBefore);
  f.quietFor(6_000); assert.equal(f.played.length, 0);
  f.quietFor(3_000); assert.equal(f.played.length, 1);
}

// Busy interruption stops a trick without quarantining its asset, and says so.
{
  const f = fixture();
  f.at(0); f.quietFor(60_000); assert.equal(f.played[0]?.id, "read");
  assert.deepEqual(f.playing, [true]);
  f.busy("working"); f.at(60_001);
  assert.equal(f.service.getPlayingActivityId("cat"), null);
  assert.deepEqual(f.failed, []); assert.equal(f.stopped.length, 1);
  assert.deepEqual(f.playing, [true, false]);
}

// A trick that finishes, fails to load, or times out always reports that it ended.
{
  for (const finish of [
    (f: ReturnType<typeof fixture>) => f.result(0, "completed"),
    (f: ReturnType<typeof fixture>) => f.result(0, "failed"),
    (f: ReturnType<typeof fixture>) => f.at(7_001),
    (f: ReturnType<typeof fixture>) => f.service.remove(1),
  ]) {
    const f = fixture();
    f.service.play("cat", "read", 1);
    finish(f);
    assert.deepEqual(f.playing, [true, false]);
  }
}

// Liveliness sets how often a pet acts, and a livelier choice does not wait out the old pace.
{
  const count = (value: PetLiveliness): number => {
    const f = fixture([]);
    f.liveliness(value);
    f.at(0); f.quietFor(600_000);
    return f.variations;
  };
  assert.ok(count("calm") < count("normal"));
  assert.ok(count("normal") < count("lively"));

  const f = fixture();
  f.liveliness("calm"); f.at(0); f.quietFor(1_000);
  f.liveliness("lively"); f.quietFor(60_000);
  assert.equal(f.played.length, 1);
}

// Only a first-frame acknowledgement consumes cooldown; cancellation before it does not.
{
  const f = fixture();
  f.service.play("cat", "read", 1);
  assert.throws(() => f.service.play("cat", "stretch", 1), /already playing/);
  f.service.cancel(1);
  f.result(0, "started");
  f.at(0); f.quietFor(60_000); assert.equal(f.played[1]?.id, "read");
  f.result(1, "started"); f.result(1, "completed");
  f.service.register(f.carrier(1, "pajamas"));
  f.quietFor(61_000); assert.equal(f.played[2]?.id, "stretch");
  f.result(2, "started"); f.result(2, "completed");
  f.service.register(f.carrier());
  f.quietFor(61_000); assert.equal(f.played.length, 3, "both tricks are too recent");
  f.quietFor(60_000); assert.equal(f.played[3]?.id, "read");
}

// Wrong identity and stale generations cannot complete or fail a replacement.
{
  const f = fixture();
  f.service.play("cat", "read", 1);
  const first = f.played[0]!;
  f.service.register(f.carrier()); // HUD-only refresh retains the active reservation.
  assert.equal(f.service.isCurrent(1, first.generation), true);
  f.service.result(1, first.generation, "stretch", "failed");
  assert.deepEqual(f.failed, []);
  f.service.register(f.carrier(1, "pajamas"));
  f.service.play("cat", "stretch", 1);
  f.result(0, "failed");
  assert.equal(f.service.getPlayingActivityId("cat"), "stretch");
  f.result(1, "failed");
  assert.deepEqual(f.failed, ["stretch:pajamas:v1"]);
  assert.throws(() => f.service.play("cat", "stretch", 1), /unavailable/);
  f.service.register(f.carrier(1, "default", "v2"));
  f.service.play("cat", "stretch", 1);
}

// A nonresponsive renderer cannot retain the reservation indefinitely.
{
  const f = fixture();
  f.service.play("cat", "read", 1);
  f.at(7001);
  assert.equal(f.service.getPlayingActivityId("cat"), null);
  assert.deepEqual(f.failed, ["read:default:v1"]);
}

assert.deepEqual(normalizePetActivityPreferences({ cat: ["read", "read", "cat_nap", false, "../bad"], dog: [] }), { cat: ["read", "cat_nap"], dog: [] });

// A semantic claim stops automatic playback without disabling explicit user play.
{
  let now = 0;
  let semantic = true;
  const played: string[] = [];
  const stopped: string[] = [];
  const service = new PetActivityService({
    now: () => now, random: () => 0, enabledIds: () => ["read"], liveliness: () => "normal", onPlayingChanged: () => {}, onFailure: () => {},
  });
  service.register({
    id: 1, petId: "cat", outfitId: "default", revision: "one", failureRevision: "one",
    activities,
    availabilityReason: origin => semantic && origin === "automatic" ? "busy" : null,
    play: (_activity, _generation, origin) => played.push(origin),
    stop: (_activity, _generation, origin) => stopped.push(origin),
  });
  service.tick();
  now = 120_000;
  service.tick();
  assert.deepEqual(played, []);
  service.play("cat", "read", 1);
  service.cancelAutomatic(1);
  assert.deepEqual(played, ["user"]);
  assert.deepEqual(stopped, []);
  service.cancel(1);
  semantic = false;
  service.tick();
  now += 120_000;
  service.tick();
  assert.deepEqual(played, ["user", "automatic"]);
  semantic = true;
  service.cancelAutomatic(1);
  assert.deepEqual(stopped, ["user", "automatic"]);
}
