import assert from "node:assert/strict";
import { register } from "./index.js";
import { createTestHarness } from "../../../packages/sdk/dist/testing.js";

const h = createTestHarness(register, {
  config: { provider: "none", preferredLanguage: "es" },
});
h.net.mock("https://api.dictionaryapi.dev/api/v2/entries/en/hello", {
  text: JSON.stringify([{ meanings: [{ partOfSpeech: "noun", definitions: [{ definition: "a greeting" }] }] }]),
});
h.net.mock("https://translate.googleapis.com/translate_a/single", {
  text: JSON.stringify([[["hola"]]]),
});
await h.start();
await h.emit("pet:drop", { text: "Hello" });
await new Promise((resolve) => setTimeout(resolve, 400));
assert.ok(h.calls.bubbles.some(({ spec }) => spec.markdown?.includes("hola")), "drop displays its translation without AI");
await h.stop();
