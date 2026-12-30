import assert from "node:assert/strict";
import test from "node:test";

import {
  findCreatedProject,
  isStudioProjectWorking,
  keepLoadedPictures,
  listStudioAnimations,
} from "../../src/renderer/src/studio/studio-project-state.js";
import { parseStudioProjectSummary } from "../../src/studio/studio-billing-contract.js";

const origin = "https://studio-api.openpets.dev";
const nowMs = 1_800_000_000_000;

function project(overrides: Record<string, unknown> = {}) {
  return parseStudioProjectSummary({
    id: "proj_1",
    name: "Mochi",
    status: "awaiting_approval",
    approvedCandidate: null,
    atlasVersion: 0,
    assetQuery: `exp=${nowMs / 1000 + 6 * 3600}&sig=a`,
    candidates: [{ id: "candidate-0", status: "done", version: 1 }],
    rows: [],
    ...overrides,
  }, origin);
}

test("a pet still counts as working while extra looks are drawn", () => {
  const drawing = project({
    candidates: [
      { id: "candidate-0", status: "done", version: 1 },
      { id: "candidate-1", status: "queued", version: 0 },
    ],
  });
  assert.equal(isStudioProjectWorking(drawing), true);
  assert.equal(isStudioProjectWorking(project()), false);
});

test("an unchanged picture keeps its link, a changed or expiring one gets the new link", () => {
  const before = project();
  const freshLink = `exp=${nowMs / 1000 + 7 * 3600}&sig=b`;
  const beforeUrl = before.candidates[0]?.previewUrl;

  const unchanged = keepLoadedPictures(before, project({ assetQuery: freshLink }), nowMs);
  assert.equal(unchanged.candidates[0]?.previewUrl, beforeUrl);

  const redrawn = project({
    assetQuery: freshLink,
    candidates: [{ id: "candidate-0", status: "done", version: 2 }],
  });
  assert.equal(
    keepLoadedPictures(before, redrawn, nowMs).candidates[0]?.previewUrl,
    redrawn.candidates[0]?.previewUrl,
  );

  const nearlyExpired = nowMs + 6 * 3600 * 1000 - 60_000;
  assert.notEqual(
    keepLoadedPictures(before, project({ assetQuery: freshLink }), nearlyExpired).candidates[0]?.previewUrl,
    beforeUrl,
  );
});

test("a pet created by an unanswered request is found, an older one with the same name is not", () => {
  const older = project({ id: "proj_old" });
  const created = project({ id: "proj_new" });
  const known = new Set([older.id]);
  assert.equal(findCreatedProject([older], known, "Mochi"), null);
  assert.equal(findCreatedProject([created, older], known, "Mochi")?.id, "proj_new");
});

test("both looking directions are one animation and fail together", () => {
  const { rows } = project({
    rows: [
      { id: "idle", status: "done" },
      { id: "look-row-9", status: "done" },
      { id: "look-row-10", status: "failed" },
    ],
  });
  const animations = listStudioAnimations(rows);
  assert.deepEqual(animations.map((animation) => [animation.jobId, animation.status]), [
    ["idle", "done"],
    ["eyes", "failed"],
  ]);
});

test("the left run asks for no paid redo of its own when the right run it copies failed", () => {
  const rowsWith = (right: string) => project({
    rows: [
      { id: "running-right", status: right },
      { id: "running-left", status: "failed" },
    ],
  }).rows;
  const leftRun = (right: string) =>
    listStudioAnimations(rowsWith(right)).find((animation) => animation.jobId === "running-left");
  assert.equal(leftRun("failed")?.follows, "running-right");
  assert.equal(leftRun("done")?.follows, null);
});
