import assert from "node:assert/strict";
import test from "node:test";

import type { PetPackage } from "@open-pets/pet-format/package-types";

import { describePetAnimations } from "../../src/pets/pet-animation-catalog.js";

const loop = (clip: string) => ({ play: "loop" as const, loop: clip });
const once = (clip: string) => ({ play: "once" as const, clip });

const motionPet = {
  format: "motion",
  metadata: {
    format: "motion",
    version: 2,
    id: "fixture-cat",
    displayName: "Fixture Cat",
    description: "",
    geometry: { width: 10, height: 10, pixelsPerUnit: 1, footAnchor: { x: 5, y: 10 } },
    clips: Object.fromEntries(["idle", "idle-2", "walk-l", "walk-r", "wave", "coat-wave", "think", "stretch", "carry"].map((id) => [id, { file: `clips/${id}.webp`, frames: 2 }])),
    animations: {
      idle: loop("idle"),
      "idle-2": loop("idle-2"),
      "walk-l": loop("walk-l"),
      "walk-r": loop("walk-r"),
      wave: once("wave"),
      "coat-wave": once("coat-wave"),
      think: loop("think"),
      stretch: once("stretch"),
      carry: loop("carry"),
    },
    bindings: {
      idle: [{ animation: "idle" }, { animation: "idle-2" }],
      movement: { left: "walk-l", right: "walk-r" },
      states: { processing: [{ animation: "think" }] },
      actions: { greet: [{ animation: "wave" }], eat: [{ animation: "wave" }] },
      held: "carry",
      fetch: {
        pickup: "wave",
        carryLeft: "carry",
        carryRight: "carry",
        release: "wave",
        ball: { file: "ball.webp", width: 2, height: 2, pickup: { x: 0, y: 0 }, release: { x: 0, y: 0 } },
      },
    },
    wardrobe: {
      outfits: [{
        id: "coat",
        displayName: "Coat",
        bindings: {
          idle: [{ animation: "idle" }],
          movement: { left: "walk-l", right: "walk-r" },
          actions: { greet: [{ animation: "coat-wave" }] },
        },
      }],
    },
    activities: [{ id: "stretch", displayName: "Stretch", outfitId: "default", animation: "stretch" }],
  },
} as unknown as PetPackage;

function find(petOutfit: string, id: string) {
  return describePetAnimations(motionPet, petOutfit).entries.find((entry) => entry.id === id);
}

test("lists every variant a pet authored, numbered", () => {
  const idle = describePetAnimations(motionPet, "default").entries.filter((entry) => entry.subject.kind === "state" && entry.subject.state === "idle");
  assert.deepEqual(idle.map((entry) => [entry.variant, entry.variantCount]), [[1, 2], [2, 2]]);
  assert.ok(idle.every((entry) => entry.preview?.format === "motion"));
});

test("previews breathing at its natural pace and movement and tricks at the user's speed", () => {
  const followsMotionSpeed = (id: string): boolean | null => {
    const preview = find("default", id)?.preview;
    return preview?.format === "motion" ? preview.followsMotionSpeed : null;
  };
  assert.equal(followsMotionSpeed("state:idle:1"), false);
  assert.equal(followsMotionSpeed("movement:right"), true);
  assert.equal(followsMotionSpeed("trick:stretch"), true);
});

test("reports states and reactions without artwork instead of hiding them", () => {
  assert.equal(find("default", "state:processing")?.preview?.format, "motion");
  assert.equal(find("default", "state:speaking")?.preview, null);
  assert.equal(find("default", "action:celebrate")?.preview, null);
  assert.equal(find("default", "action:error")?.preview, null);
});

test("lists optional care animations only when the outfit declares them", () => {
  assert.equal(find("default", "action:eat")?.preview?.format, "motion");
  assert.equal(find("default", "held")?.preview?.format, "motion");
  assert.equal(find("default", "action:petted"), undefined, "undeclared care actions are not reported as missing");
  assert.equal(find("coat", "held"), undefined);
});

test("previews follow the chosen outfit's bindings", () => {
  const greet = find("coat", "action:greet")?.preview;
  assert.ok(greet?.format === "motion");
  assert.equal(greet.clipId, "coat-wave");
  assert.equal(find("coat", "trick:stretch")?.preview, null, "the trick has no artwork for this outfit");
  assert.equal(find("coat", "fetch"), undefined, "fetch is only offered where the outfit supports it");
});

test("shows every animation of an installed Classic pet, agent reactions included", () => {
  const classicPet = {
    format: "classic",
    metadata: { id: "fixture-pixel", displayName: "Fixture Pixel", description: "", spritesheetPath: "spritesheet.webp" },
  } as unknown as PetPackage;
  const shown = describePetAnimations(classicPet, "default").entries.flatMap((entry) => (
    entry.preview?.format === "classic-sprite" ? [entry.preview.state] : []
  ));
  assert.deepEqual(
    [...shown].sort(),
    ["failed", "happy", "idle", "running", "thinking", "wave", "waiting", "walk-left", "walk-right"].sort(),
  );
});
