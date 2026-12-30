import assert from "node:assert/strict";
import test from "node:test";

import { sendCreatorRequest } from "../../src/creators/creator-request.js";
import { parseCreatorRequest } from "../../src/creators/creator-request-contract.js";

const idea = {
  kind: "creator",
  email: " mochi@example.com ",
  name: "Mochi",
  link: " https://twitch.tv/mochi ",
  idea: "A sleepy orange fox",
};

test("an idea needs a reply address, something to review and the idea itself", () => {
  assert.equal(parseCreatorRequest({ ...idea, email: "mochi" }), null);
  assert.equal(parseCreatorRequest({ ...idea, link: "  " }), null);
  assert.equal(parseCreatorRequest({ ...idea, idea: "" }), null);
  assert.equal(parseCreatorRequest({ ...idea, kind: "admin" }), null);
  assert.equal(parseCreatorRequest(idea)?.email, "mochi@example.com");
});

test("someone with a different proposal can write without a link", () => {
  assert.ok(parseCreatorRequest({ ...idea, kind: "other", link: "" }));
});

test("the website receives the idea under the names its form uses, marked as sent from the app", async () => {
  const request = parseCreatorRequest(idea);
  assert.ok(request);
  let sent: unknown;
  const result = await sendCreatorRequest(request, {
    fetchImpl: async (_url, init) => {
      sent = JSON.parse(String(init?.body));
      return Response.json({ ok: true });
    },
  });

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(sent, {
    kind: "creator",
    email: "mochi@example.com",
    name: "Mochi",
    channel: "https://twitch.tv/mochi",
    description: "A sleepy orange fox",
    source: "desktop",
  });
});
