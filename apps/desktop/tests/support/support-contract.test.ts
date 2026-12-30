import assert from "node:assert/strict";
import { test } from "node:test";

import {
  describeSupportDetails,
  needsSupportDetails,
  parseSupportBody,
  splitSupportDetails,
  supportTextLimit,
  withSupportDetails,
  type SupportMessage,
} from "../../src/support/support-contract.js";

const appLabel = "OpenPets 5.0.0 · macOS 27.2";
const unknown = { topic: null, pet: null, page: null, appLabel };

function fromUser(body: string): SupportMessage {
  return { id: 1, author: "user", body, createdAt: 0 };
}

test("the details sent along read back apart from what the user wrote", () => {
  const text = "The tail is missing.\n\n[see the second frame]";
  const details = describeSupportDetails({
    ...unknown,
    topic: "pet",
    pet: { id: "proj_1", name: "Boba\n[the 2nd]" },
    page: "Studio",
  });
  const read = splitSupportDetails(withSupportDetails(text, details));

  assert.equal(read.text, text);
  assert.match(read.details ?? "", /Boba the 2nd \(proj_1\).*Studio.*OpenPets 5\.0\.0/);
  assert.deepEqual(splitSupportDetails(text), { text, details: null });
});

test("the longest message still fits Studio's limit with the longest details", () => {
  const details = describeSupportDetails({
    ...unknown,
    topic: "pet",
    pet: { id: "p".repeat(128), name: "n".repeat(500) },
    page: "x".repeat(200),
  });

  assert.ok(parseSupportBody(withSupportDetails("a".repeat(supportTextLimit), details)));
});

test("a running conversation repeats the details only for a new topic or app version", () => {
  const thread = [fromUser(withSupportDetails("Hello", describeSupportDetails(unknown)))];

  assert.equal(needsSupportDetails(unknown, []), true);
  assert.equal(needsSupportDetails(unknown, thread), false);
  assert.equal(needsSupportDetails({ ...unknown, topic: "credits" }, thread), true);
  assert.equal(needsSupportDetails({ ...unknown, appLabel: "OpenPets 5.1.0 · macOS 27.2" }, thread), true);
});
