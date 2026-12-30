import assert from "node:assert/strict";
import test from "node:test";

import {
  findCreatedProject,
  isDesktopPetOutdated,
  isOnDesktop,
  isStudioProjectWorking,
  keepLoadedPictures,
  listStudioAnimations,
  sharedStudioPetOptions,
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

test("a post can show the user's pets only while others can see them", () => {
  const finished = { status: "ready", atlasVersion: 1 };
  const pets = [
    project({ ...finished, id: "proj_private", sharing: { public: false } }),
    project({ ...finished, id: "proj_public", sharing: { public: true } }),
    project({ ...finished, id: "proj_hidden", sharing: { public: true, hidden: true } }),
  ];
  assert.deepEqual(sharedStudioPetOptions(pets).map((pet) => pet.id), ["proj_public"]);
});

test("a pet on the desktop is only called outdated when its version is known", () => {
  const ready = project({ status: "ready", atlasVersion: 5 });
  const installed = (atlasVersion: number) => ({ atlasVersion, outfitVersions: [] });
  assert.equal(isDesktopPetOutdated(ready, installed(4)), true);
  assert.equal(isDesktopPetOutdated(ready, installed(5)), false);
  assert.equal(isDesktopPetOutdated(ready, undefined), false);
  assert.equal(isDesktopPetOutdated(project({ status: "generating", atlasVersion: 5 }), installed(4)), false);
});

test("a finished, redrawn or deleted outfit makes the pet on the desktop outdated, an unfinished one does not", () => {
  const dressed = (status: string, atlasVersion: number) => project({
    status: "ready",
    atlasVersion: 5,
    wardrobe: { outfits: [{ id: "rain", displayName: "Rainy day", projectId: "proj_rain", status, atlasVersion }] },
  });
  const plain = { atlasVersion: 5, outfitVersions: [] };
  assert.equal(isDesktopPetOutdated(dressed("generating", 0), plain), false);
  assert.equal(isDesktopPetOutdated(dressed("ready", 1), plain), true);

  const withRain = { atlasVersion: 5, outfitVersions: ["proj_rain:1"] };
  assert.equal(isDesktopPetOutdated(dressed("ready", 1), withRain), false);
  assert.equal(isDesktopPetOutdated(dressed("ready", 2), withRain), true);
  assert.equal(isDesktopPetOutdated(project({ status: "ready", atlasVersion: 5 }), withRain), true);
});

test("the official pet does not count as the user's own copy of it being on the desktop", () => {
  const copy = project({
    status: "ready",
    atlasVersion: 1,
    petId: "nightly-fox",
    importedFrom: { source: "gallery", id: "nightly-fox" },
  });
  assert.equal(isOnDesktop(copy, new Set(["nightly-fox"])), false);
  assert.equal(isOnDesktop(copy, new Set(["nightly-fox", copy.id])), true);
});
