import assert from "node:assert/strict";

import {
  defaultPetAssistantPersonality,
  normalizePetAssistantPersonality,
  resolveCompanionDisplayName,
  serializePetAssistantPersonality,
  validatePetAssistantPersonalityPatch,
} from "../../src/assistant/pet-assistant-personality.js";

// Older or missing state gets neutral defaults without preserving malformed fields.
{
  assert.deepEqual(normalizePetAssistantPersonality(undefined), defaultPetAssistantPersonality);
  assert.deepEqual(normalizePetAssistantPersonality({
    petName: "  Nova  ",
    tone: 42,
    style: "x".repeat(1025),
    ownerAddress: "",
    responseLength: "verbose",
  }), {
    ...defaultPetAssistantPersonality,
    petName: "Nova",
  });
  assert.equal(normalizePetAssistantPersonality({ petName: "Nova" }).petName, "Nova");
  console.log("pet assistant personality: safe defaults and malformed persisted values — PASS");
}

// Renderer patches must be typed, nonempty, and bounded before crossing into app state.
{
  assert.deepEqual(validatePetAssistantPersonalityPatch({
    petName: "Nova",
    tone: "calm",
    style: "Use short, friendly sentences.",
    ownerAddress: "chief",
    responseLength: "concise",
  }), {
    petName: "Nova",
    tone: "calm",
    style: "Use short, friendly sentences.",
    ownerAddress: "chief",
    responseLength: "concise",
  });
  assert.throws(() => validatePetAssistantPersonalityPatch({ petName: "" }), /Invalid pet name/);
  assert.throws(() => validatePetAssistantPersonalityPatch({ style: "x".repeat(1025) }), /Style is too large/);
  assert.throws(() => validatePetAssistantPersonalityPatch({ responseLength: "verbose" }), /Invalid response-length/);
  console.log("pet assistant personality: patch validation and bounds — PASS");
}

// Personality serializes cleanly as deterministic JSON without mutating brackets.
{
  const serialized = serializePetAssistantPersonality({
    ...defaultPetAssistantPersonality,
    style: "Use [concise] notes and [clear] examples.",
  });
  assert.equal(serialized.includes("[concise]"), true);
  assert.equal(serialized.includes("\\u005b"), false);
  assert.deepEqual(Object.keys(JSON.parse(serialized)), ["petName", "tone", "style", "ownerAddress", "responseLength"]);
  assert.equal(JSON.parse(serialized).style, "Use [concise] notes and [clear] examples.");
  console.log("pet assistant personality: deterministic JSON serialization — PASS");
}

// Name resolution: prefer saved personal petName, fallback to asset name, fallback to OpenPets.
{
  assert.equal(resolveCompanionDisplayName("Nova", "Hoodie Cat"), "Nova");
  assert.equal(resolveCompanionDisplayName("  Cosmo  ", "Hoodie Cat"), "Cosmo");
  assert.equal(resolveCompanionDisplayName("", "Hoodie Cat"), "Hoodie Cat");
  assert.equal(resolveCompanionDisplayName("   ", "Hoodie Cat"), "Hoodie Cat");
  assert.equal(resolveCompanionDisplayName(undefined, "Hoodie Cat"), "Hoodie Cat");
  assert.equal(resolveCompanionDisplayName(null, "Hoodie Cat"), "Hoodie Cat");
  assert.equal(resolveCompanionDisplayName(123, "Hoodie Cat"), "Hoodie Cat");
  assert.equal(resolveCompanionDisplayName("", ""), "OpenPets");
  assert.equal(resolveCompanionDisplayName(undefined, undefined), "OpenPets");
  console.log("pet assistant personality: resolveCompanionDisplayName fallback — PASS");
}

console.log("pet-assistant-personality tests passed.");
