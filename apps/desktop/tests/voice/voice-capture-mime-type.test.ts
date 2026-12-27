import assert from "node:assert/strict";

import { normalizeCapturedAudioMimeType } from "../../src/voice/voice-capture.js";

// Valid RFC 2045 audio MIME types with optional whitespace and quoted parameters are preserved.
for (const valid of [
  "audio/webm",
  "audio/webm;codecs=opus",
  "audio/webm; codecs=opus",
  "audio/ogg; codecs=opus",
  'audio/mp4; codecs="mp4a.40.2"',
  'audio/webm; codecs="opus, vorbis"',
  "audio/wav; rate=16000; channels=1",
  "  audio/ogg; codecs=opus  ",
]) {
  assert.equal(normalizeCapturedAudioMimeType(valid), valid.trim());
}

// Non-audio, malformed, control-character, or oversized values fall back to audio/webm.
for (const invalid of [
  undefined,
  null,
  42,
  "",
  "   ",
  "text/html",
  "video/webm; codecs=vp8",
  'audio/mp4; codecs="unterminated',
  "audio/webm\r\nX-Injected: 1",
  `audio/${"a".repeat(300)}`,
]) {
  assert.equal(normalizeCapturedAudioMimeType(invalid), "audio/webm");
}

console.log("Voice capture MIME type normalization passed.");
