import assert from "node:assert/strict";
import test from "node:test";

import { sendTeamAccessRequest } from "../../src/teams/team-access-request.js";
import { parseTeamAccessRequest } from "../../src/teams/team-access-request-contract.js";

const details = {
  email: " lead@acme.example ",
  company: " Acme ",
  teamSize: "11-50",
  hosting: "cloud",
  message: "",
};

test("a team access request needs a real email address and a company", () => {
  assert.equal(parseTeamAccessRequest({ ...details, email: "lead@acme" }), null);
  assert.equal(parseTeamAccessRequest({ ...details, company: "   " }), null);
  assert.equal(parseTeamAccessRequest(null), null);

  const request = parseTeamAccessRequest(details);
  assert.equal(request?.email, "lead@acme.example");
  assert.equal(request?.company, "Acme");
});

test("the website receives the answers under the names its form uses, marked as sent from the app", async () => {
  const request = parseTeamAccessRequest(details);
  assert.ok(request);
  let sent: unknown;
  const result = await sendTeamAccessRequest(request, {
    fetchImpl: async (_url, init) => {
      sent = JSON.parse(String(init?.body));
      return Response.json({ ok: true });
    },
  });

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(sent, {
    email: "lead@acme.example",
    company: "Acme",
    teamSize: "11-50",
    deploy: "cloud",
    message: "",
    source: "desktop",
  });
});

test("a failed request says whether trying again can help", async () => {
  const request = parseTeamAccessRequest(details);
  assert.ok(request);
  const answer = (response: () => Response) => sendTeamAccessRequest(request, { fetchImpl: async () => response() });

  assert.deepEqual(await answer(() => new Response("{}", { status: 400 })), { ok: false, reason: "invalid" });
  assert.deepEqual(await answer(() => new Response("{}", { status: 503 })), { ok: false, reason: "unavailable" });
  assert.deepEqual(
    await answer(() => {
      throw new TypeError("fetch failed");
    }),
    { ok: false, reason: "offline" },
  );
});
