import assert from "node:assert/strict";

import { hookSpeechPools, pickHookSpeech, validateHookSpeech } from "./index.js";

assert.equal(pickHookSpeech("thinking", () => 0), "Thinking it through");
assert.equal(pickHookSpeech("success", () => 0.99), "Nice, finished");

for (const [category, messages] of Object.entries(hookSpeechPools)) {
  for (const message of messages) {
    assert.match(message, /^[A-Z]/, `${category} hook speech must start with uppercase: ${message}`);
    assert.equal(validateHookSpeech(message), message);
  }
}

assert.equal(validateHookSpeech("Tests pass, let me know"), "Tests pass, let me know");

for (const unsafe of ["", "   ", "a".repeat(141), "line\nbreak", "bad\0char"]) {
  assert.throws(() => validateHookSpeech(unsafe));
}

console.error("Agent event speech validation passed.");
