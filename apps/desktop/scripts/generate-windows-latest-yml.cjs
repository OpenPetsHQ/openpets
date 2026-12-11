#!/usr/bin/env node
/**
 * Generate an electron-updater `latest.yml` manifest for a SignPath-signed
 * Windows NSIS installer so SHA-512 and byte size match the signed artifact.
 *
 * Usage:
 *   node apps/desktop/scripts/generate-windows-latest-yml.cjs \
 *     --installer signed-release/OpenPets-5.0.0-win-x64-setup.exe \
 *     --version 5.0.0 \
 *     --output signed-release/latest.yml
 */

const { createHash } = require("node:crypto");
const { readFileSync, statSync, writeFileSync } = require("node:fs");
const { basename } = require("node:path");

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === "--installer" || flag === "--version" || flag === "--output") {
      const value = argv[index + 1];
      if (!value) {
        throw new Error(`Missing value for ${flag}`);
      }
      args[flag.slice(2)] = value;
      index += 1;
    }
  }
  if (!args.installer || !args.version || !args.output) {
    throw new Error("Required arguments: --installer <path> --version <semver> --output <path>");
  }
  return args;
}

function generateWindowsLatestYml({ installer, version, releaseDate = new Date().toISOString() }) {
  const normalizedVersion = String(version).trim().replace(/^v/, "");
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(normalizedVersion)) {
    throw new Error(`Invalid release version: ${version}`);
  }
  const bytes = readFileSync(installer);
  const size = statSync(installer).size;
  const sha512 = createHash("sha512").update(bytes).digest("base64");
  const fileName = basename(installer);

  return [
    `version: ${normalizedVersion}`,
    "files:",
    `  - url: ${fileName}`,
    `    sha512: ${sha512}`,
    `    size: ${size}`,
    `path: ${fileName}`,
    `sha512: ${sha512}`,
    `releaseDate: '${releaseDate}'`,
    "",
  ].join("\n");
}

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  const yaml = generateWindowsLatestYml(args);
  writeFileSync(args.output, yaml, "utf8");
  console.log(`Generated ${args.output} for ${basename(args.installer)} (${args.version}).`);
}

module.exports = { generateWindowsLatestYml };
