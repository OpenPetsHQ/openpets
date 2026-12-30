import assert from "node:assert/strict";
import test from "node:test";

import {
  findAnimationWarning,
  isVersionInUse,
  listAnimationVersions,
  picksForVersion,
} from "../../src/renderer/src/studio/animation-versions.js";
import { parseStudioProjectSummary } from "../../src/studio/studio-billing-contract.js";

function rowsOf(...rows: readonly Record<string, unknown>[]) {
  return parseStudioProjectSummary({
    id: "proj_1",
    name: "Mochi",
    status: "ready",
    atlasVersion: 1,
    assetQuery: "exp=1&sig=a",
    rows,
  }, "https://studio-api.openpets.dev").rows;
}

const drawn = (id: number, note = "") => ({ id, note, source: "generated" });
const edited = (id: number) => ({ id, note: "", source: "edited" });
const wave = (overrides: Record<string, unknown> = {}) => ({
  id: "waving",
  kind: "row",
  status: "done",
  frames: 4,
  takes: [drawn(1), drawn(3, "bigger smile"), edited(4)],
  picks: [3, 3, 3, 3],
  ...overrides,
});

test("versions are listed newest first, each saying where it came from and whether it is in use", () => {
  const rows = rowsOf(wave());
  const versions = listAnimationVersions(rows);
  assert.deepEqual(versions.map((version) => [version.kind, version.note, isVersionInUse(version, rows)]), [
    ["edited", "", false],
    ["redrawn", "bigger smile", true],
    ["original", "", false],
  ]);
});

test("an animation mixed from several versions uses none of them", () => {
  const rows = rowsOf(wave({ picks: [3, 1, 3, 3] }));
  assert.equal(listAnimationVersions(rows).some((version) => isVersionInUse(version, rows)), false);
});

test("a whole version can be brought back", () => {
  const original = listAnimationVersions(rowsOf(wave())).at(-1)!;
  assert.deepEqual(picksForVersion(original), [{ rowId: "waving", picks: [1, 1, 1, 1] }]);
});

test("looking around only offers versions whose two rows were drawn together", () => {
  const half = (id: string, takes: readonly unknown[]) => ({
    id,
    kind: "row",
    status: "done",
    frames: 2,
    takes,
    picks: [1, 1],
  });
  const paired = rowsOf(
    half("look-row-9", [drawn(1), drawn(2, "wider")]),
    half("look-row-10", [drawn(1), drawn(4, "wider")]),
  );
  const newest = listAnimationVersions(paired)[0]!;
  assert.deepEqual(picksForVersion(newest), [
    { rowId: "look-row-9", picks: [2, 2] },
    { rowId: "look-row-10", picks: [4, 4] },
  ]);

  const unpaired = rowsOf(half("look-row-9", [drawn(1), drawn(2)]), half("look-row-10", [drawn(1)]));
  assert.deepEqual(listAnimationVersions(unpaired), []);
});

test("a warning goes away once the frame it is about was replaced", () => {
  const warnings = [{ code: "small-frame", frame: 2, message: "" }];
  assert.deepEqual(findAnimationWarning(rowsOf(wave({ warnings }))), { code: "small-frame", frame: 2 });
  assert.equal(findAnimationWarning(rowsOf(wave({ warnings, picks: [3, 3, 1, 3] }))), null);
  assert.equal(findAnimationWarning(rowsOf(wave({ warnings, picks: [4, 4, 4, 4] }))), null);
});

test("a failed redo's warnings are not blamed on the version that was kept", () => {
  const rows = rowsOf(wave({ error: "refused; kept the previous frames", warnings: [{ code: "other", frame: null }] }));
  assert.equal(findAnimationWarning(rows), null);
});
