import assert from "node:assert/strict";

import {
  findStudioBillingLink,
  parseStudioBillingLink,
} from "../../src/studio/studio-billing-link-protocol.js";

// Non-billing URLs return null so other deep-link handlers keep routing.
assert.equal(parseStudioBillingLink("openpets://studio-auth?code=abcdefghijklmnop&nonce=1234567890abcdef"), null);
assert.equal(parseStudioBillingLink("openpets://install?url=https://zip.openpets.dev/a.zip"), null);
assert.equal(parseStudioBillingLink("https://openpets.dev/studio/desktop-billing"), null);
assert.equal(parseStudioBillingLink("not-a-url"), null);
assert.equal(parseStudioBillingLink(42), null);

// Valid success and cancelled links parse cleanly.
assert.deepEqual(
  parseStudioBillingLink("openpets://studio-billing?status=success&session_id=cs_test_a1B2c3D4e5F6"),
  { ok: true, link: { status: "success", sessionId: "cs_test_a1B2c3D4e5F6" } },
);
assert.deepEqual(
  parseStudioBillingLink("openpets://studio-billing?status=cancelled"),
  { ok: true, link: { status: "cancelled" } },
);

// Malformed, oversized, or hostile billing links are rejected.
assert.equal(parseStudioBillingLink("openpets://studio-billing?status=success&session_id=bad")?.ok, false);
assert.equal(parseStudioBillingLink("openpets://studio-billing?status=unknown")?.ok, false);
assert.equal(parseStudioBillingLink("openpets://studio-billing/extra?status=cancelled")?.ok, false);
assert.equal(parseStudioBillingLink("openpets://user:pass@studio-billing?status=cancelled")?.ok, false);
assert.equal(parseStudioBillingLink("openpets://studio-billing:1234?status=cancelled")?.ok, false);
assert.equal(
  parseStudioBillingLink(`openpets://studio-billing?status=success&session_id=cs_${"a".repeat(1050)}`)?.ok,
  false,
);

assert.deepEqual(
  findStudioBillingLink(["--flag", "openpets://studio-billing?status=cancelled"]),
  { ok: true, link: { status: "cancelled" } },
);
assert.equal(findStudioBillingLink(["--flag", "openpets://studio-auth?code=abc"]), null);

console.log("studio-billing-link-protocol tests passed");
