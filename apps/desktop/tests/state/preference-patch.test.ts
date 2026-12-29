/**
 * Unit tests for validatePreferencePatch (preference-patch.ts).
 *
 * Covers:
 *   - The waitingAnimationDurationMs preference accepts only 1010 and 2200.
 *   - The appearanceTheme preference accepts system, light, and dark.
 *   - Boolean preference keys: petPoolEnabled, petConfinementEnabled,
 *     petGravityEnabled, petCrossDisplayEnabled, speechBubblesEnabled.
 *   - Each accepts true and false and lands in the returned patch.
 *   - Each throws on a non-boolean value.
 *   - Non-object input throws.
 *   - Unknown keys are silently ignored.
 */
import assert from "node:assert/strict";

import { validatePreferencePatch } from "../../src/state/preference-patch.js";

// ---------------------------------------------------------------------------
// Non-object input → throws
// ---------------------------------------------------------------------------
{
  assert.throws(
    () => validatePreferencePatch(null),
    /Invalid preferences patch/,
    "null should throw",
  );
  assert.throws(
    () => validatePreferencePatch("string"),
    /Invalid preferences patch/,
    "string should throw",
  );
  assert.throws(
    () => validatePreferencePatch(42),
    /Invalid preferences patch/,
    "number should throw",
  );
  console.log("validatePreferencePatch: non-object input throws — PASS");
}

// ---------------------------------------------------------------------------
// Unknown keys → silently ignored, patch is empty
// ---------------------------------------------------------------------------
{
  const patch = validatePreferencePatch({ unknownKey: true, anotherKey: 123 });
  assert.deepEqual(patch, {}, "unknown keys must be silently ignored");
  console.log("validatePreferencePatch: unknown keys ignored — PASS");
}

// ---------------------------------------------------------------------------
// Appearance theme — supports system default plus explicit light/dark modes
// ---------------------------------------------------------------------------
{
  assert.equal(validatePreferencePatch({ appearanceTheme: "system" }).appearanceTheme, "system");
  assert.equal(validatePreferencePatch({ appearanceTheme: "light" }).appearanceTheme, "light");
  assert.equal(validatePreferencePatch({ appearanceTheme: "dark" }).appearanceTheme, "dark");

  for (const value of [undefined, null, "auto", "midnight", true, 1]) {
    assert.throws(
      () => validatePreferencePatch({ appearanceTheme: value }),
      /Invalid appearance theme value\./,
      `appearanceTheme must reject ${String(value)}`,
    );
  }

  console.log("validatePreferencePatch: appearanceTheme validation — PASS");
}

// ---------------------------------------------------------------------------
// Boolean preference keys — each tested for true, false, and non-boolean error
// ---------------------------------------------------------------------------

const booleanKeys = [
  { key: "speechBubblesEnabled", errMsg: "Invalid speech-bubbles-enabled value." },
  { key: "petPoolEnabled", errMsg: "Invalid pet-pool-enabled value." },
  { key: "petConfinementEnabled", errMsg: "Invalid pet-confinement-enabled value." },
  { key: "petGravityEnabled", errMsg: "Invalid pet-gravity-enabled value." },
  { key: "petCrossDisplayEnabled", errMsg: "Invalid pet-cross-display-enabled value." },
  { key: "petFeelingsEnabled", errMsg: "Invalid pet-feelings-enabled value." },
] as const;

for (const { key, errMsg } of booleanKeys) {
  // accepts true
  {
    const patch = validatePreferencePatch({ [key]: true });
    assert.equal(patch[key], true, `${key}: true must land in patch`);
  }

  // accepts false
  {
    const patch = validatePreferencePatch({ [key]: false });
    assert.equal(patch[key], false, `${key}: false must land in patch`);
  }

  // rejects non-boolean
  {
    assert.throws(
      () => validatePreferencePatch({ [key]: "yes" }),
      new RegExp(errMsg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
      `${key}: string must throw '${errMsg}'`,
    );
    assert.throws(
      () => validatePreferencePatch({ [key]: 1 }),
      new RegExp(errMsg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
      `${key}: number must throw '${errMsg}'`,
    );
  }

  console.log(`validatePreferencePatch: ${key} — PASS`);
}

// ---------------------------------------------------------------------------
// petCrossDisplayEnabled explicit round-trip (FIX H1 regression guard)
// ---------------------------------------------------------------------------
{
  const on = validatePreferencePatch({ petCrossDisplayEnabled: true });
  assert.equal(on.petCrossDisplayEnabled, true, "petCrossDisplayEnabled: enable round-trip");

  const off = validatePreferencePatch({ petCrossDisplayEnabled: false });
  assert.equal(off.petCrossDisplayEnabled, false, "petCrossDisplayEnabled: disable round-trip");

  // The key must NOT be dropped — this was the exact bug
  assert.ok("petCrossDisplayEnabled" in on, "petCrossDisplayEnabled must be present in patch (not dropped)");
  assert.ok("petCrossDisplayEnabled" in off, "petCrossDisplayEnabled must be present in patch when false");

  console.log("validatePreferencePatch: petCrossDisplayEnabled round-trip (FIX H1 regression guard) — PASS");
}

// ---------------------------------------------------------------------------
// Multiple keys at once — only provided keys appear in patch
// ---------------------------------------------------------------------------
{
  const patch = validatePreferencePatch({
    petPoolEnabled: true,
    petGravityEnabled: false,
  });
  assert.equal(patch.petPoolEnabled, true, "petPoolEnabled present");
  assert.equal(patch.petGravityEnabled, false, "petGravityEnabled present");
  assert.equal("petConfinementEnabled" in patch, false, "petConfinementEnabled must be absent");
  assert.equal("petCrossDisplayEnabled" in patch, false, "petCrossDisplayEnabled must be absent");
  console.log("validatePreferencePatch: multi-key patch — PASS");
}

// ---------------------------------------------------------------------------
// waitingAnimationDurationMs — only the supported durations are accepted
// ---------------------------------------------------------------------------
{
  assert.equal(validatePreferencePatch({ waitingAnimationDurationMs: 1010 }).waitingAnimationDurationMs, 1010);
  assert.equal(validatePreferencePatch({ waitingAnimationDurationMs: 2200 }).waitingAnimationDurationMs, 2200);

  for (const value of [undefined, null, "2200", true, 0, 1011, Number.NaN]) {
    assert.throws(
      () => validatePreferencePatch({ waitingAnimationDurationMs: value }),
      /Invalid waiting animation duration value\./,
      `waitingAnimationDurationMs must reject ${String(value)}`,
    );
  }

  const patch = validatePreferencePatch({ waitingAnimationDurationMs: 2200, petGravityEnabled: true });
  assert.deepEqual(patch, { waitingAnimationDurationMs: 2200, petGravityEnabled: true }, "duration patches must not alter unrelated values");
  console.log("validatePreferencePatch: waitingAnimationDurationMs validation — PASS");
}

// ---------------------------------------------------------------------------
// hudScale — only listed HUD scale values are accepted
// ---------------------------------------------------------------------------
{
  assert.equal(validatePreferencePatch({ hudScale: 1.4 }).hudScale, 1.4);
  assert.equal(validatePreferencePatch({ hudScale: 2 }).hudScale, 2);
  assert.equal(validatePreferencePatch({ hudScale: 0.85 }).hudScale, 0.85);
  assert.equal(validatePreferencePatch({ hudScale: 1.1 }).hudScale, 1.1);
  assert.equal(validatePreferencePatch({ hudScale: 1.7 }).hudScale, 1.7);

  for (const value of [null, "1", true, 0, 3, Number.NaN]) {
    assert.throws(
      () => validatePreferencePatch({ hudScale: value }),
      /Invalid HUD scale value\./,
      `hudScale must reject ${String(value)}`,
    );
  }
  console.log("validatePreferencePatch: hudScale validation — PASS");
}

// ---------------------------------------------------------------------------
// Assistant buttons & chat shortcut — enums validated, empty chatShortcut clears
// ---------------------------------------------------------------------------
{
  assert.equal(validatePreferencePatch({ chatShortcut: "" }).chatShortcut, "");
  assert.equal(validatePreferencePatch({ chatShortcut: "CommandOrControl+Shift+C" }).chatShortcut, "CommandOrControl+Shift+C");
  assert.throws(() => validatePreferencePatch({ chatShortcut: "notakey" }), /Invalid voice assistant shortcut\./);

  assert.equal(validatePreferencePatch({ petToggleShortcut: "" }).petToggleShortcut, "");
  assert.equal(validatePreferencePatch({ petToggleShortcut: "CommandOrControl+Shift+H" }).petToggleShortcut, "CommandOrControl+Shift+H");
  assert.throws(() => validatePreferencePatch({ petToggleShortcut: "notakey" }), /Invalid voice assistant shortcut\./);

  assert.equal(validatePreferencePatch({ petButtonsPosition: "left" }).petButtonsPosition, "left");
  assert.throws(() => validatePreferencePatch({ petButtonsPosition: "top" }), /Invalid pet buttons position value\./);
  assert.equal(validatePreferencePatch({ petButtonsSize: "large" }).petButtonsSize, "large");
  assert.throws(() => validatePreferencePatch({ petButtonsSize: "huge" }), /Invalid pet buttons size value\./);
  assert.throws(() => validatePreferencePatch({ showChatButton: "yes" }), /Invalid chat button visibility value\./);
  assert.equal(validatePreferencePatch({ showTalkButton: false }).showTalkButton, false);
  console.log("validatePreferencePatch: assistant buttons & chat shortcut — PASS");
}

// ---------------------------------------------------------------------------
// Pet Assistant personality — nested renderer values are validated and bounded
// ---------------------------------------------------------------------------
{
  const patch = validatePreferencePatch({
    personality: {
      petName: "Nova",
      tone: "calm",
      style: "Friendly and concise.",
      ownerAddress: "chief",
      responseLength: "balanced",
    },
  });
  assert.deepEqual(patch.personality, {
    petName: "Nova",
    tone: "calm",
    style: "Friendly and concise.",
    ownerAddress: "chief",
    responseLength: "balanced",
  });
  assert.throws(() => validatePreferencePatch({ personality: { style: "x".repeat(1025) } }), /Style is too large/);
  assert.throws(() => validatePreferencePatch({ personality: { ownerAddress: "" } }), /Invalid owner address/);
  assert.throws(() => validatePreferencePatch({ personality: { responseLength: "verbose" } }), /Invalid response-length/);
  console.log("validatePreferencePatch: personality validation and bounds — PASS");
}

// Talk shortcut preferences accept canonical Electron accelerators; empty clears.
{
  assert.equal(validatePreferencePatch({ voiceAssistantShortcut: "CommandOrControl+Shift+Space" }).voiceAssistantShortcut, "CommandOrControl+Shift+Space");
  assert.equal(validatePreferencePatch({ voiceAssistantShortcut: "" }).voiceAssistantShortcut, "");
  assert.throws(() => validatePreferencePatch({ voiceAssistantShortcut: "Ctrl+Shift+Space" }), /Invalid voice assistant shortcut/);
  assert.throws(() => validatePreferencePatch({ voiceAssistantShortcut: "Space" }), /Invalid voice assistant shortcut/);
  console.log("validatePreferencePatch: Talk shortcut validation — PASS");
}

{
  assert.deepEqual(validatePreferencePatch({ petBounciness: 0.25, petFloorFriction: 1 }), { petBounciness: 0.25, petFloorFriction: 1 });
  assert.throws(() => validatePreferencePatch({ petBounciness: 1.5 }), /Invalid petBounciness/);
  assert.throws(() => validatePreferencePatch({ petFloorFriction: "high" }), /Invalid petFloorFriction/);
  console.log("validatePreferencePatch: physics fractions — PASS");
}

{
  assert.equal(validatePreferencePatch({ bubbleScale: 1.2 }).bubbleScale, 1.2);
  assert.equal(validatePreferencePatch({ bubbleDurationScale: 2.5 }).bubbleDurationScale, 2.5);
  assert.throws(() => validatePreferencePatch({ bubbleScale: 3 }), /Invalid speech bubble scale/);
  assert.throws(() => validatePreferencePatch({ bubbleDurationScale: "long" }), /Invalid speech bubble duration/);
  assert.equal(validatePreferencePatch({ bubbleTheme: "dark" }).bubbleTheme, "dark");
  assert.throws(() => validatePreferencePatch({ bubbleTheme: "blue" }), /Invalid speech bubble theme/);
  const look = { bubbleStyle: "comic", bubbleAccent: "pink", bubbleFont: "plain", bubbleTextScale: 1.15 };
  assert.deepEqual(validatePreferencePatch(look), look);
  assert.throws(() => validatePreferencePatch({ bubbleStyle: "neon" }), /Invalid speech bubble style/);
  assert.throws(() => validatePreferencePatch({ bubbleAccent: "#ff0000" }), /Invalid speech bubble accent/);
  assert.throws(() => validatePreferencePatch({ bubbleFont: "Papyrus" }), /Invalid speech bubble font/);
  assert.throws(() => validatePreferencePatch({ bubbleTextScale: 4 }), /Invalid speech bubble text size/);
  console.log("validatePreferencePatch: speech bubble look, size, duration and theme — PASS");
}

{
  assert.equal(validatePreferencePatch({ motionPlaybackSpeed: 1.5 }).motionPlaybackSpeed, 1.5);
  assert.throws(() => validatePreferencePatch({ motionPlaybackSpeed: 0.5 }), /Invalid Motion playback speed/);
  assert.throws(() => validatePreferencePatch({ motionPlaybackSpeed: "fast" }), /Invalid Motion playback speed/);
  console.log("validatePreferencePatch: Motion playback speed — PASS");
}

{
  assert.equal(validatePreferencePatch({ petLiveliness: "lively" }).petLiveliness, "lively");
  assert.throws(() => validatePreferencePatch({ petLiveliness: "hyper" }), /Invalid pet liveliness/);
  console.log("validatePreferencePatch: pet liveliness — PASS");
}

console.log("\nAll preference-patch tests passed.");
