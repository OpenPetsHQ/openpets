import assert from "node:assert/strict";

import type { MotionUnlockState } from "@open-pets/pet-format/motion-unlocks";

import {
  emptyRuleDraft,
  outfitsAcrossDay,
  ruleDraftFromRule,
  ruleFromDraft,
  type PetWardrobeSnapshot,
  type WardrobeRule,
} from "../../src/renderer/src/pets/wardrobe-state.js";

type DayWardrobe = Pick<PetWardrobeSnapshot, "outfits" | "schedule">;

const outfits: DayWardrobe["outfits"] = [
  { id: "pajamas", displayName: "Pajamas" },
  { id: "suit", displayName: "Suit" },
];
const night: WardrobeRule = { outfit: "pajamas", when: { time: { from: "21:00", to: "07:00" } } };
const office: WardrobeRule = {
  outfit: "suit",
  when: { time: { from: "06:00", to: "17:00" }, days: ["mon", "tue", "wed", "thu", "fri"] },
};

// Local dates: 2026-03-04 is a Wednesday, 2026-03-07 a Saturday.
const wednesday = new Date(2026, 2, 4, 15, 20);
const saturday = new Date(2026, 2, 7, 15, 20);

// The day view shows what the pet really wears: nights wrap around midnight and
// the higher of two overlapping times wins.
assert.deepEqual(outfitsAcrossDay({ outfits, schedule: [night, office] }, wednesday), [
  { outfit: "pajamas", from: 0, to: 7 * 60 },
  { outfit: "suit", from: 7 * 60, to: 17 * 60 },
  { outfit: "default", from: 17 * 60, to: 21 * 60 },
  { outfit: "pajamas", from: 21 * 60, to: 24 * 60 },
]);

// Times for other days and switched-off times do not show.
assert.deepEqual(outfitsAcrossDay({ outfits, schedule: [{ ...night, enabled: false }, office] }, saturday), [
  { outfit: "default", from: 0, to: 24 * 60 },
]);

// A locked outfit cannot be worn yet, so its time shows the default outfit.
const lockedState = { unlocked: false } as MotionUnlockState;
const withLockedPajamas = [{ ...outfits[0], unlockState: lockedState }, outfits[1]];
assert.deepEqual(outfitsAcrossDay({ outfits: withLockedPajamas, schedule: [night] }, wednesday), [
  { outfit: "default", from: 0, to: 24 * 60 },
]);

// Editing a time and saving it unchanged keeps it the same, including "every day".
for (const rule of [night, { ...office, enabled: false as const }]) {
  assert.deepEqual(ruleFromDraft(ruleDraftFromRule(rule)), { ok: true, rule });
}

// "All day, every day, all year" would replace the default outfit for good, so it cannot be saved.
assert.equal(ruleFromDraft({ ...emptyRuleDraft("suit"), useTime: false }).ok, false);

console.log("Outfit schedule view behavior passed.");
