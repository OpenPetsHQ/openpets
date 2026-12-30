import assert from "node:assert/strict";
import { test } from "node:test";

import { inviteLink, parseEarnSnapshot, readInviteCode } from "../../src/studio/earn-contract.js";

test("a friend can paste the invite link, a longer version of it, or only the code", () => {
  assert.equal(readInviteCode(inviteLink("abc123xyz")), "abc123xyz");
  assert.equal(readInviteCode(" https://openpets.dev/fr/studio?utm=x&ref=abc123xyz#top "), "abc123xyz");
  assert.equal(readInviteCode("ABC123XYZ"), "abc123xyz");
  assert.equal(readInviteCode("https://openpets.dev/studio"), null);
  assert.equal(readInviteCode("see you there"), null);
});

test("rewards Studio does not pay yet are left out instead of promised", () => {
  const earn = parseEarnSnapshot({
    submissions: [],
    invite: { code: "abc123xyz", credits: 20, joined: 2, rewarded: 1, invited: null },
    hearts: { milestones: [{ hearts: 50, credits: 15 }, { hearts: 10, credits: 5 }], best: 12, shared: 1, earned: 5 },
    remixes: { credits: 3, earned: 0 },
  });

  assert.equal(earn.firstShare, null);
  assert.equal(earn.pluginCredits, null);
  assert.equal(earn.invite.canJoin, false);
  assert.deepEqual(earn.heartMilestones.map((milestone) => milestone.hearts), [10, 50]);
});

test("an invited account is told about its bonus only until it is paid", () => {
  const invitedBy = (invited: unknown) => parseEarnSnapshot({
    invite: { code: "abc123xyz", credits: 20, joined: 0, rewarded: 0, invited },
  }).invite.invitedBy;

  assert.equal(invitedBy(null), "nobody");
  assert.equal(invitedBy({ rewarded: false }), "waiting");
  assert.equal(invitedBy({ rewarded: true }), "paid");
});
