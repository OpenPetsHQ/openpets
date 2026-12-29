import assert from "node:assert/strict";
import { test } from "node:test";

import { agentNeedSeenMs, agentWorkStaleMs, createAgentAttention } from "../../src/pets/agent-attention-core.js";

test("an interrupted agent that never reports back stops keeping the pet awake", () => {
  let now = 0;
  const attention = createAgentAttention(() => now);
  attention.note("working");
  assert.equal(attention.keepsAwake(), true);
  now += agentWorkStaleMs;
  assert.equal(attention.keepsAwake(), false);
});

test("a question waits for an absent user and ends once a present user had time to see it", () => {
  let now = 0;
  const attention = createAgentAttention(() => now);
  attention.note("waiting");
  now += agentWorkStaleMs * 3;
  attention.noteUserPresence(false);
  assert.equal(attention.needsUser(), true);

  attention.noteUserPresence(true);
  now += agentNeedSeenMs / 2;
  attention.noteUserPresence(false);
  now += agentNeedSeenMs;
  attention.noteUserPresence(true);
  assert.equal(attention.needsUser(), true, "stepping away starts the time over");

  now += agentNeedSeenMs;
  attention.noteUserPresence(true);
  assert.equal(attention.needsUser(), false);
});

test("a question ends when the agent moves on or the user answers, but not on a greeting", () => {
  const attention = createAgentAttention(() => 0);
  attention.note("waiting");
  attention.note("waving");
  assert.equal(attention.needsUser(), true);
  attention.note("running");
  assert.equal(attention.needsUser(), false);

  attention.note("waiting");
  attention.acknowledge();
  assert.equal(attention.needsUser(), false);
});
