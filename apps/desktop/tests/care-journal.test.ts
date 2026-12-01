import assert from "node:assert/strict";
import { readCareJournal } from "../src/care-journal.js";
import { companionCareTrait, defaultPetAssistantPersonality } from "../src/pet-assistant-personality.js";

const now = new Date(2026, 10, 30, 12).getTime();
const yesterday = new Date(2026, 10, 29, 12).getTime();
const personality = { ...defaultPetAssistantPersonality, tone: "Warm", style: "A playful foodie. Call me private." };
assert.equal(companionCareTrait(personality), "playful");
assert.equal(companionCareTrait(defaultPetAssistantPersonality), undefined);

assert.equal(readCareJournal({ hearts: 0 }, true, undefined, now).bond, null);
const stored = {
  hearts: 10,
  firstMetAt: yesterday,
  lastInteractionAt: now,
  fallbackTrait: "independent",
  favoriteTreat: "berry",
  favoriteTime: "morning",
  sweetSpot: { x: 0.4, y: 0.5 },
  memories: { "first:feed": yesterday, "heart:10": now, "secret text": now },
  thoughts: "private",
};
const journal = readCareJournal(stored, true, companionCareTrait(personality), yesterday);
assert.ok(journal.bond);
assert.equal(journal.bond.daysTogether, 2, "a clock rollback preserves the latest days together");
assert.equal(journal.bond.trait, "playful", "authored personality takes precedence");
assert.equal(journal.bond.favoriteTime, "morning");
assert.equal(journal.bond.wearsBandana, true);
assert.deepEqual(journal.bond.memories.map(({ id }) => id), ["heart:10", "met", "first:feed"]);
assert.ok(!JSON.stringify(journal).includes("private"), "journal projects only known care data");
const disabled = readCareJournal(stored, false, undefined, now);
assert.deepEqual(disabled.bond?.memories, journal.bond.memories, "disabling care preserves the journal");
assert.equal(disabled.bond?.wearsBandana, false);
assert.equal(disabled.bond?.trait, "independent");
assert.equal(readCareJournal({ ...stored, bandanaHidden: true }, true, undefined, now).bond?.wearsBandana, false);

const malformed = readCareJournal({
  ...stored,
  favoriteTime: "any time",
  sweetSpot: { x: 0.5, y: Infinity },
  memories: { "first:nap": Number.MAX_SAFE_INTEGER },
}, true, undefined, now);
assert.equal(malformed.bond?.favoriteTime, null);
assert.equal(malformed.bond?.sweetSpot, null);
assert.deepEqual(malformed.bond?.memories.map(({ id }) => id), ["met"]);
