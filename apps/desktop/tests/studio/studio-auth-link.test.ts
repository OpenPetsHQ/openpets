import assert from "node:assert/strict";

import { findStudioAuthLink, parseStudioAuthLink } from "../../src/studio/studio-auth-link-protocol.js";

// Non-studio-auth links return null so other deep-link handlers keep routing
assert.equal(parseStudioAuthLink("openpets://install?url=https%3A%2F%2Fexample.com%2Fp.zip"), null);
assert.equal(parseStudioAuthLink("openpets://teams/enroll?intent=abc"), null);
assert.equal(parseStudioAuthLink("not a url"), null);
assert.equal(parseStudioAuthLink(null), null);

// Valid callback link
const validCode = "a1B2c3D4e5F6g7H8i9J0";
const validNonce = "n0n1n2n3n4n5n6n7n8n9";
const parsed = parseStudioAuthLink(`openpets://studio-auth?code=${validCode}&nonce=${validNonce}`);
assert.deepEqual(parsed, {
  ok: true,
  link: { code: validCode, nonce: validNonce },
});

// Malformed studio-auth links return ok: false
const missingNonce = parseStudioAuthLink(`openpets://studio-auth?code=${validCode}`);
assert.equal(missingNonce?.ok, false);

const shortCode = parseStudioAuthLink(`openpets://studio-auth?code=short&nonce=${validNonce}`);
assert.equal(shortCode?.ok, false);

const extraPath = parseStudioAuthLink(`openpets://studio-auth/extra?code=${validCode}&nonce=${validNonce}`);
assert.equal(extraPath?.ok, false);

const withCreds = parseStudioAuthLink(`openpets://u:p@studio-auth?code=${validCode}&nonce=${validNonce}`);
assert.equal(withCreds?.ok, false);

// argv search finds the callback link
const found = findStudioAuthLink([
  "/Applications/OpenPets.app",
  "--flag",
  `openpets://studio-auth?code=${validCode}&nonce=${validNonce}`,
]);
assert.deepEqual(found, {
  ok: true,
  link: { code: validCode, nonce: validNonce },
});

console.log("studio-auth-link tests passed");
