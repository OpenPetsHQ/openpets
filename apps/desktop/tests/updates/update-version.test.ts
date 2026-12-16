import assert from "node:assert/strict";

import { compareSemver, createParsedUpdateStatus, isVersionNewer, normalizeVersion, selectBestGitHubRelease } from "../../src/updates/update-version.js";

assert.equal(normalizeVersion("v1.2.3"), "1.2.3");
assert.equal(normalizeVersion("1.2.3"), "1.2.3");
assert.equal(normalizeVersion("v1.2.3-beta.1"), "1.2.3");
assert.equal(normalizeVersion("release"), null);

assert.equal(isVersionNewer("1.0.1", "1.0.0"), true);
assert.equal(isVersionNewer("1.2.0", "1.1.9"), true);
assert.equal(isVersionNewer("2.0.0", "1.99.99"), true);
assert.equal(isVersionNewer("1.0.0", "1.0.0"), false);
assert.equal(isVersionNewer("1.0.0", "1.0.1"), false);
assert.equal(isVersionNewer("bad", "1.0.1"), false);

const repo = "OpenPetsHQ/openpets";
const releasesUrl = `https://github.com/${repo}/releases`;
const available = createParsedUpdateStatus("1.0.0", { tag_name: "v1.0.1", html_url: "https://github.com/OpenPetsHQ/openpets/releases/tag/v1.0.1" }, 123, repo, releasesUrl);
assert.equal(available.state, "available");
assert.equal(available.latestVersion, "1.0.1");

const current = createParsedUpdateStatus("1.0.1", { tag_name: "v1.0.1", html_url: "https://github.com/OpenPetsHQ/openpets/releases/tag/v1.0.1" }, 124, repo, releasesUrl);
assert.equal(current.state, "current");

assert.throws(() => createParsedUpdateStatus("1.0.0", { tag_name: "release" }, 125, repo, releasesUrl));

assert.ok((compareSemver("5.1.0", "5.1.0-beta.2") ?? 0) > 0);
assert.ok((compareSemver("5.1.0-beta.10", "5.1.0-beta.2") ?? 0) > 0);
assert.equal(compareSemver("5.1.0-beta.2", "5.1.0-beta.2"), 0);

const releases = [
  { tag_name: "v5.2.0-beta.1", prerelease: true, draft: true, html_url: "https://github.com/OpenPetsHQ/openpets/releases/tag/v5.2.0-beta.1" },
  { tag_name: "v5.1.0-beta.2", prerelease: true, draft: false, html_url: "https://github.com/OpenPetsHQ/openpets/releases/tag/v5.1.0-beta.2" },
  { tag_name: "v5.0.1", prerelease: false, draft: false, html_url: "https://github.com/OpenPetsHQ/openpets/releases/tag/v5.0.1" },
];
const stablePick = selectBestGitHubRelease(releases, "5.0.0", "stable", 200, repo, releasesUrl);
assert.equal(stablePick.state, "available");
assert.equal(stablePick.latestVersion, "5.0.1");

const betaPick = selectBestGitHubRelease(releases, "5.0.1", "beta", 201, repo, releasesUrl);
assert.equal(betaPick.state, "available");
assert.equal(betaPick.latestVersion, "5.1.0-beta.2");

// Switching from a prerelease Beta to Stable must offer the final matching release (5.1.0 > 5.1.0-beta.2).
const stableFromBeta = createParsedUpdateStatus(
  "5.1.0-beta.2",
  { tag_name: "v5.1.0", html_url: "https://github.com/OpenPetsHQ/openpets/releases/tag/v5.1.0" },
  202,
  repo,
  releasesUrl,
);
assert.equal(stableFromBeta.state, "available");
assert.equal(stableFromBeta.latestVersion, "5.1.0");

console.error("Update checker validation passed.");
