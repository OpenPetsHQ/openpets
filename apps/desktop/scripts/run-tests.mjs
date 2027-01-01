#!/usr/bin/env node
/**
 * Desktop test runner
 * Runs preload checks, builds and runs behavior tests & contract tests in a
 * bounded parallel pool, then runs remaining dist checks.
 */

import { spawn } from "node:child_process";
import { rm, stat } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { discoverArtifacts, relativePath } from "./test-discovery.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, "..");

const preloadChecks = [
  "dist/preloads/control-center-preload.cjs",
  "dist/preloads/pet-preload.cjs",
  "dist/preloads/plugin-sdk-preload.cjs",
  "dist/preloads/panel-preload.cjs",
  "dist/preloads/voice-realtime-preload.cjs",
  "dist/preloads/pet-fetch-ball-preload.cjs",
  "dist/preloads/plugin-command-form-preload.cjs",
  "dist/preloads/plugin-delivery-preload.cjs",
];

const requiredReusedDistArtifacts = [
  join(rootDir, "dist", "app", "bootstrap.js"),
  ...preloadChecks.map((preload) => join(rootDir, preload)),
  join(rootDir, "dist", "renderer", "index.html"),
];

function parseConcurrency() {
  const raw = process.env.OPENPETS_TEST_CONCURRENCY;
  if (!raw) {
    return Math.min(availableParallelism(), 6);
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(`Invalid OPENPETS_TEST_CONCURRENCY: ${raw}`);
  }
  return parsed;
}

async function assertArtifactsExist(label, artifacts, { requireNonEmpty = false } = {}) {
  const missing = [];
  for (const artifact of artifacts) {
    try {
      const fileStat = await stat(artifact);
      if (!fileStat.isFile() || (requireNonEmpty && fileStat.size === 0)) {
        missing.push(artifact);
      }
    } catch (error) {
      if (error.code === "ENOENT") missing.push(artifact);
      else throw error;
    }
  }
  if (missing.length > 0) {
    const listed = missing.map((artifact) => `  ${relativePath(rootDir, artifact)}`).join("\n");
    throw new Error(`Missing mapped ${label} artifacts:\n${listed}`);
  }
}

function logDiscoveredArtifacts(label, artifacts) {
  console.log(`\nDiscovered ${label}: ${artifacts.length}`);
}

function commandForPlatform(command, args) {
  if (process.platform === "win32" && command === "pnpm") {
    return { command: "cmd.exe", args: ["/d", "/s", "/c", "pnpm.cmd", ...args] };
  }
  return { command, args };
}

function run(command, args = [], options = {}) {
  return new Promise((resolve, reject) => {
    const platformCommand = commandForPlatform(command, args);
    const child = spawn(platformCommand.command, platformCommand.args, {
      stdio: "inherit",
      cwd: rootDir,
      env: { ...process.env, OPENPETS_DESKTOP_ROOT: rootDir },
      ...options,
    });
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`Command failed with exit code ${code}: ${command} ${args.join(" ")}`));
      } else {
        resolve();
      }
    });
    child.on("error", reject);
  });
}

function runNodeScriptBuffered(scriptPath, activeChildren) {
  const startedAt = Date.now();
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [scriptPath], {
      stdio: ["ignore", "pipe", "pipe"],
      cwd: rootDir,
      env: { ...process.env, OPENPETS_DESKTOP_ROOT: rootDir },
    });
    activeChildren.add(child);
    const stdoutChunks = [];
    const stderrChunks = [];
    child.stdout.on("data", (chunk) => stdoutChunks.push(chunk));
    child.stderr.on("data", (chunk) => stderrChunks.push(chunk));
    child.on("error", (error) => {
      activeChildren.delete(child);
      resolve({
        scriptPath,
        ok: false,
        code: null,
        durationMs: Date.now() - startedAt,
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: `${Buffer.concat(stderrChunks).toString("utf8")}\n${error.message}`,
      });
    });
    child.on("close", (code, signal) => {
      activeChildren.delete(child);
      resolve({
        scriptPath,
        ok: code === 0,
        code: code ?? signal ?? "unknown",
        durationMs: Date.now() - startedAt,
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: Buffer.concat(stderrChunks).toString("utf8"),
      });
    });
  });
}

async function runPool(label, scripts, concurrency) {
  if (scripts.length === 0) return;
  const startedAt = Date.now();
  let nextIndex = 0;
  let aborted = false;
  const activeChildren = new Set();
  const failures = [];
  const timings = [];
  let completed = 0;

  async function worker() {
    while (!aborted) {
      const index = nextIndex;
      if (index >= scripts.length) return;
      nextIndex += 1;
      const scriptPath = scripts[index];
      const result = await runNodeScriptBuffered(scriptPath, activeChildren);
      completed += 1;
      const rel = relativePath(rootDir, scriptPath);
      timings.push({ rel, durationMs: result.durationMs });
      if (result.ok) {
        console.log(`  PASS [${completed}/${scripts.length}] ${rel} (${result.durationMs}ms)`);
      } else {
        if (!aborted) {
          aborted = true;
          for (const sibling of activeChildren) {
            try {
              sibling.kill("SIGTERM");
            } catch {
              // best effort sibling termination
            }
          }
        }
        failures.push(result);
        console.error(`  FAIL [${completed}/${scripts.length}] ${rel} (exit ${result.code}, ${result.durationMs}ms)`);
      }
    }
  }

  const workerCount = Math.min(concurrency, scripts.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  if (failures.length > 0) {
    for (const failure of failures) {
      const rel = relativePath(rootDir, failure.scriptPath);
      console.error(`\n--- ${rel} (exit ${failure.code}) ---`);
      if (failure.stdout.trim()) console.error(failure.stdout.trimEnd());
      if (failure.stderr.trim()) console.error(failure.stderr.trimEnd());
    }
    throw new Error(`${label} failed (${failures.length} failing file${failures.length === 1 ? "" : "s"})`);
  }
  const slowest = [...timings].sort((a, b) => b.durationMs - a.durationMs).slice(0, 5);
  console.log(`  Completed ${scripts.length} ${label} in ${((Date.now() - startedAt) / 1000).toFixed(2)}s`);
  if (slowest.length > 0) {
    console.log(`  Slowest ${label}: ${slowest.map((item) => `${item.rel} (${item.durationMs}ms)`).join(", ")}`);
  }
}

async function main() {
  const startedAt = Date.now();
  const reuseDist = process.argv.includes("--reuse-dist");
  const concurrency = parseConcurrency();

  console.log(`\n[preflight] Running desktop tests (concurrency=${concurrency}, reuseDist=${reuseDist})...`);
  await run("node", ["scripts/test-discovery.test.mjs"]);
  await run("node", ["scripts/npm-release-gate.test.mjs"]);

  const { behaviorTests, contractTests, distChecks } = await discoverArtifacts(rootDir);
  if (!reuseDist) {
    await rm(join(rootDir, ".test-dist"), { force: true, recursive: true });
    for (const name of ["tests", "tests-dom"]) await rm(join(rootDir, ".tsbuildinfo", `${name}.tsbuildinfo`), { force: true });
  }
  logDiscoveredArtifacts("behavior tests", behaviorTests);
  logDiscoveredArtifacts("contract tests", contractTests);
  logDiscoveredArtifacts("dist checks", distChecks);

  // 1. Preload syntax checks
  console.log("\n[1/5] Checking preload syntax...");
  if (reuseDist) {
    await assertArtifactsExist(
      "preload",
      preloadChecks.map((preload) => join(rootDir, preload)),
      { requireNonEmpty: true },
    );
  } else {
    await run("pnpm", ["build:preload"]);
  }
  for (const preload of preloadChecks) {
    await run("node", ["--check", preload]);
  }

  // 2. Build tests
  console.log("\n[2/5] Building tests...");
  if (reuseDist) {
    await run("pnpm", ["exec", "tsc", "-p", "tsconfig.tests.json"]);
    await run("pnpm", ["exec", "tsc", "-p", "tsconfig.tests-dom.json"]);
  } else {
    await run("pnpm", ["test:build"]);
  }
  await assertArtifactsExist("behavior test", behaviorTests);
  await assertArtifactsExist("contract test", contractTests);

  // 3. Run behavior tests
  console.log(`\n[3/5] Running ${behaviorTests.length} behavior tests...`);
  await runPool("behavior tests", behaviorTests, concurrency);

  // 4. Run contract tests
  console.log(`\n[4/5] Running ${contractTests.length} contract tests...`);
  await runPool("contract tests", contractTests, concurrency);

  // 5. Run remaining packaging & conformance checks
  console.log("\n[5/5] Running desktop checks...");
  if (reuseDist) {
    await assertArtifactsExist("reused app dist", requiredReusedDistArtifacts, { requireNonEmpty: true });
  } else {
    // Rebuild the full app (main + renderer), not just main: `pnpm release:desktop`
    // packages dist/ right after `check`, and v4.0.0 shipped without dist/renderer.
    await rm(join(rootDir, "dist"), { force: true, recursive: true });
    await rm(join(rootDir, ".tsbuildinfo", "main.tsbuildinfo"), { force: true });
    await rm(join(rootDir, ".checks-dist"), { force: true, recursive: true });
    await rm(join(rootDir, ".tsbuildinfo", "checks.tsbuildinfo"), { force: true });
    await run("pnpm", ["build"]);
    await run("pnpm", ["build:checks"]);
  }
  await assertArtifactsExist("desktop check", distChecks);
  for (const check of distChecks) {
    console.log(`- ${relativePath(rootDir, check)}`);
    await run("node", [check]);
  }

  console.log(`\n✓ All tests passed in ${((Date.now() - startedAt) / 1000).toFixed(2)}s!`);
}

main().catch((err) => {
  console.error("\n✗ Test suite failed:", err.message);
  process.exit(1);
});
