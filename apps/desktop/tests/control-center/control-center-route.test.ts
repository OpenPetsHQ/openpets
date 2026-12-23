import assert from "node:assert/strict";

import { normalizeControlCenterRouteTarget, resolveDevControlCenterRoute } from "../../src/control-center/control-center-route.js";

assert.deepEqual(resolveDevControlCenterRoute(undefined, false), null);
assert.deepEqual(resolveDevControlCenterRoute("teams", false), {
  kind: "route",
  route: "teams",
});
assert.deepEqual(resolveDevControlCenterRoute("ai-setup", false), {
  kind: "route",
  route: "ai-setup",
});
assert.deepEqual(resolveDevControlCenterRoute("feed", false), {
  kind: "route",
  route: "feed",
});
assert.deepEqual(resolveDevControlCenterRoute("whats-new", false), {
  kind: "target",
  target: { route: "feed", feedFilter: "updates" },
});
assert.deepEqual(normalizeControlCenterRouteTarget("whats-new"), {
  route: "feed",
  feedFilter: "updates",
});
assert.deepEqual(normalizeControlCenterRouteTarget({ route: "feed", feedFilter: "updates", feedCompose: true }), {
  route: "feed",
  feedFilter: "updates",
  feedCompose: true,
});
assert.deepEqual(normalizeControlCenterRouteTarget({ route: "feed", feedFilter: "all" }), {
  route: "feed",
  feedFilter: "feed",
});
assert.deepEqual(
  normalizeControlCenterRouteTarget({
    route: "feed",
    feedFilter: "challenges",
    challengeSlug: "v5-launch-event",
    creatorUsername: "Mira_Cat",
    preTaggedPetId: "hoodie-cat",
  }),
  {
    route: "feed",
    feedFilter: "challenges",
    challengeSlug: "v5-launch-event",
    creatorUsername: "mira_cat",
    preTaggedPetId: "hoodie-cat",
  },
);
assert.deepEqual(
  normalizeControlCenterRouteTarget({
    route: "feed",
    feedFilter: "pet-vote",
    challengeSlug: "../bad",
    creatorUsername: "bad handle!",
    preTaggedPetId: "bad/id",
  }),
  {
    route: "feed",
    feedFilter: "pet-vote",
  },
);
assert.deepEqual(resolveDevControlCenterRoute("providers", false), {
  kind: "target",
  target: { route: "assistant", assistantTab: "providers" },
});
assert.deepEqual(resolveDevControlCenterRoute("", false), {
  kind: "invalid",
  rawValue: "",
});
assert.deepEqual(resolveDevControlCenterRoute("not-a-route", false), {
  kind: "invalid",
  rawValue: "not-a-route",
});
const unsafeValue = `bad\n${"x".repeat(100)}`;
const unsafeResult = resolveDevControlCenterRoute(unsafeValue, false);
assert.equal(unsafeResult?.kind, "invalid");
if (unsafeResult?.kind === "invalid") {
  assert.equal(unsafeResult.rawValue.length, 80);
  assert.equal(unsafeResult.rawValue.includes("\n"), false);
}
assert.deepEqual(resolveDevControlCenterRoute("teams", true), null);
assert.deepEqual(resolveDevControlCenterRoute("providers", true), null);
assert.deepEqual(resolveDevControlCenterRoute("not-a-route", true), null);

// Studio route normalization preserves safe project IDs & create flag, drops unsafe IDs.
assert.deepEqual(normalizeControlCenterRouteTarget("studio"), { route: "studio" });
assert.deepEqual(
  normalizeControlCenterRouteTarget({ route: "studio", studioProjectId: "proj_abc123", studioCreate: true }),
  { route: "studio", studioProjectId: "proj_abc123", studioCreate: true },
);
assert.deepEqual(
  normalizeControlCenterRouteTarget({ route: "studio", studioProjectId: "../bad/id" }),
  { route: "studio" },
);

console.error("Control Center development route validation passed.");
