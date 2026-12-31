#!/usr/bin/env node
/**
 * Generate an electron-updater `latest-mac.yml` manifest from signed macOS
 * release artifacts (`.zip` and optional `.dmg`) so Squirrel.Mac verifies exact
 * post-signing SHA-512 digests and byte sizes.
 *
 * Usage:
 *   node apps/desktop/scripts/generate-mac-latest-yml.cjs \
 *     --version 5.0.0 \
 *     --file apps/desktop/dist-electron/OpenPets-5.0.0-mac-x64.zip \
 *     --file apps/desktop/dist-electron/OpenPets-5.0.0-mac-arm64.zip \
 *     --file apps/desktop/dist-electron/OpenPets-5.0.0-mac-x64.dmg \
 *     --file apps/desktop/dist-electron/OpenPets-5.0.0-mac-arm64.dmg \
 *     --output apps/desktop/dist-electron/latest-mac.yml
 */

const { createHash } = require("node:crypto");
const { readFileSync, statSync, writeFileSync } = require("node:fs");
const { basename } = require("node:path");

function parseArgs(argv) {
  const args = { files: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === "--file" || flag === "--version" || flag === "--output") {
      const value = argv[index + 1];
      if (!value) {
        throw new Error(`Missing value for ${flag}`);
      }
      if (flag === "--file") {
        args.files.push(value);
      } else {
        args[flag.slice(2)] = value;
      }
      index += 1;
    }
  }
  if (!args.version || !args.output || args.files.length === 0) {
    throw new Error("Required arguments: --version <semver> --file <path> [--file <path> ...] --output <path>");
  }
  return args;
}

function generateMacLatestYml({ files, version, releaseDate = new Date().toISOString() }) {
  const normalizedVersion = String(version).trim().replace(/^v/, "");
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(normalizedVersion)) {
    throw new Error(`Invalid release version: ${version}`);
  }
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error("At least one macOS release artifact is required to generate latest-mac.yml.");
  }

  const entries = files.map((filePath) => {
    const bytes = readFileSync(filePath);
    const size = statSync(filePath).size;
    const sha512 = createHash("sha512").update(bytes).digest("base64");
    return {
      url: basename(filePath),
      sha512,
      size,
    };
  });

  // electron-updater's MacUpdater requires at least one .zip entry and checks
  // top-level path/sha512 alongside the per-file entries.
  const primaryZip = entries.find((entry) => entry.url.endsWith(".zip"));
  if (!primaryZip) {
    throw new Error("latest-mac.yml requires at least one signed .zip artifact for Squirrel.Mac updates.");
  }

  const lines = [
    `version: ${normalizedVersion}`,
    "files:",
  ];
  for (const entry of entries) {
    lines.push(`  - url: ${entry.url}`);
    lines.push(`    sha512: ${entry.sha512}`);
    lines.push(`    size: ${entry.size}`);
  }
  lines.push(`path: ${primaryZip.url}`);
  lines.push(`sha512: ${primaryZip.sha512}`);
  lines.push(`releaseDate: '${releaseDate}'`);
  lines.push("");

  return lines.join("\n");
}

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  const yaml = generateMacLatestYml(args);
  writeFileSync(args.output, yaml, "utf8");
  console.log(`Generated ${args.output} for ${args.files.length} macOS artifacts (${args.version}).`);
}

module.exports = { generateMacLatestYml };
