import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { tmpdir } from "node:os";
import { discoverArtifacts } from "./test-discovery.mjs";

function assertEqual(actual, expected, label) {
  const actualJson = JSON.stringify(actual);
  const expectedJson = JSON.stringify(expected);
  if (actualJson !== expectedJson) {
    throw new Error(`${label} mismatch:\nexpected ${expectedJson}\nactual ${actualJson}`);
  }
}

async function main() {
  const fixtureRoot = await mkdtemp(join(tmpdir(), "openpets-test-discovery-"));
  try {
    await mkdir(join(fixtureRoot, "tests", "nested"), { recursive: true });
    await mkdir(join(fixtureRoot, "contracts", "nested"), { recursive: true });
    await mkdir(join(fixtureRoot, "checks", "nested"), { recursive: true });
    await mkdir(join(fixtureRoot, ".test-dist", "tests", "nested"), { recursive: true });
    await mkdir(join(fixtureRoot, ".test-dist", "contracts"), { recursive: true });
    await mkdir(join(fixtureRoot, ".checks-dist", "checks"), { recursive: true });

    const files = [
      "tests/zeta.test.ts",
      "tests/nested/alpha.test.ts",
      "tests/ignored.ts",
      "tests/nested/ignored.spec.ts",
      "contracts/zeta.contract.ts",
      "contracts/nested/alpha.contract.ts",
      "contracts/ignored.ts",
      "contracts/nested/ignored.contract.js",
      "checks/check-zed.ts",
      "checks/check-alpha.ts",
      "checks/not-a-check.ts",
      "checks/nested/check-nested.ts",
      ".test-dist/tests/stale.test.js",
      ".test-dist/tests/nested/stale.test.js",
      ".test-dist/contracts/stale.contract.js",
      ".checks-dist/checks/check-stale.js",
    ];
    for (const file of files) await writeFile(join(fixtureRoot, file), "");

    const discovered = await discoverArtifacts(fixtureRoot);
    const toRelative = (paths) => paths.map((path) => relative(fixtureRoot, path).split("\\").join("/"));
    assertEqual(toRelative(discovered.behaviorTests), [
      ".test-dist/tests/nested/alpha.test.js",
      ".test-dist/tests/zeta.test.js",
    ], "behavior artifacts");
    assertEqual(toRelative(discovered.contractTests), [
      ".test-dist/contracts/nested/alpha.contract.js",
      ".test-dist/contracts/zeta.contract.js",
    ], "contract artifacts");
    assertEqual(toRelative(discovered.distChecks), [
      ".checks-dist/checks/check-alpha.js",
      ".checks-dist/checks/check-zed.js",
      ".checks-dist/checks/nested/check-nested.js",
    ], "check artifacts");
    console.log("Test discovery invariants passed.");
  } finally {
    await rm(fixtureRoot, { force: true, recursive: true });
  }
}

main().catch((error) => {
  console.error("Test discovery invariant failed:", error.message);
  process.exit(1);
});
