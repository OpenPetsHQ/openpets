import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, watch, type FSWatcher } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { createOpenPetsClient, type OpenPetsPluginDevClient, type OpenPetsPluginLogEntry } from "@open-pets/client";

import { validatePluginFolder } from "./plugin-validate.js";

const ignoredSegments = new Set([".git", "node_modules", ".idea", ".vscode"]);
const ignoredFiles = new Set([".DS_Store", "Thumbs.db", "README.md", "test.js", "test.mjs"]);

export function shouldIgnoreCliWatchPath(fileName: string | null | undefined): boolean {
  if (!fileName) return false;
  const normalized = String(fileName).replace(/\\/g, "/");
  for (const segment of normalized.split("/").filter(Boolean)) {
    if (ignoredSegments.has(segment)) return true;
  }
  const base = basename(normalized);
  if (ignoredFiles.has(base)) return true;
  if (/\.(?:test|spec)\.[cm]?[jt]s$/i.test(base)) return true;
  if (/(?:\.swp|\.swo|\.tmp|~)$/i.test(base)) return true;
  return false;
}

export function formatPluginLogLine(entry: OpenPetsPluginLogEntry): string {
  const date = new Date(entry.timestamp);
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  return `[${hh}:${mm}:${ss}] [${entry.level.toUpperCase()}] [${entry.source}] ${entry.message}`;
}

export interface BundleResult {
  readonly bundled: boolean;
  readonly sourceEntry?: string;
  readonly outputEntry?: string;
}

/**
 * If a plugin keeps TypeScript or multi-file source in `src/index.ts` or
 * `src/index.js` while declaring a built `entry` (e.g. `dist/index.js` or
 * `index.js`), bundle it into a single ESM file with `esbuild` when available.
 */
export async function bundlePluginEntryIfNeeded(targetDir: string): Promise<BundleResult> {
  const dir = resolve(targetDir);
  const manifestPath = join(dir, "openpets.plugin.json");
  if (!existsSync(manifestPath)) return { bundled: false };
  let manifest: Record<string, unknown>;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>;
  } catch {
    return { bundled: false };
  }
  const entry = typeof manifest.entry === "string" ? manifest.entry : undefined;
  if (!entry) return { bundled: false };

  const sourceCandidates = [join(dir, "src", "index.ts"), join(dir, "src", "index.js")];
  const sourceEntry = sourceCandidates.find((candidate) => existsSync(candidate));
  if (!sourceEntry) {
    return { bundled: false };
  }
  const outputEntry = resolveSafeBundleOutputPath(dir, entry);
  if (sourceEntry === outputEntry) {
    return { bundled: false };
  }

  const esbuild = await loadEsbuildFromPluginOrCli(dir);
  if (!esbuild) {
    throw new Error(
      `Found ${sourceEntry}, but esbuild is not installed. Run \`npm i -D esbuild\` in ${dir} or bundle to ${entry} manually.`,
    );
  }
  mkdirSync(dirname(outputEntry), { recursive: true });
  await esbuild.build({
    entryPoints: [sourceEntry],
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    outfile: outputEntry,
    sourcemap: "inline",
  });
  return { bundled: true, sourceEntry, outputEntry };
}

export function resolveSafeBundleOutputPath(pluginDir: string, rawEntry: string): string {
  const normalized = rawEntry.replace(/\\/g, "/").replace(/^\.\//, "");
  if (
    !normalized
    || normalized.startsWith("/")
    || isAbsolute(rawEntry)
    || /[\0-\x1f\x7f]/.test(rawEntry)
    || normalized.split("/").some((segment) => segment === "" || segment === "." || segment === "..")
  ) {
    throw new Error(`Unsafe plugin entry path for bundling: ${rawEntry}`);
  }
  const realDir = realpathSync(pluginDir);
  const candidate = resolve(realDir, normalized);
  const rel = relative(realDir, candidate);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error(`Plugin entry path escapes plugin folder: ${rawEntry}`);
  }
  // Reject any symlink along existing ancestors or target itself — including
  // dangling symlinks — so esbuild cannot write outside pluginDir.
  const parts = rel.split(/[\\/]/).filter(Boolean);
  let cursor = realDir;
  for (const part of parts) {
    cursor = join(cursor, part);
    let entryStat;
    try {
      entryStat = lstatSync(cursor);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
        break;
      }
      throw error;
    }
    if (entryStat.isSymbolicLink()) {
      throw new Error(`Plugin entry path traverses a symlink: ${rawEntry}`);
    }
  }
  return candidate;
}

type EsbuildLike = { build: (options: Record<string, unknown>) => Promise<unknown> };

async function loadEsbuildFromPluginOrCli(pluginDir: string): Promise<EsbuildLike | null> {
  try {
    const pluginRequire = createRequire(join(pluginDir, "package.json"));
    const resolved = pluginRequire.resolve("esbuild");
    const mod = (await import(pathToFileURL(resolved).href)) as unknown as EsbuildLike & { default?: EsbuildLike };
    return typeof mod.build === "function" ? mod : (mod.default && typeof mod.default.build === "function" ? mod.default : null);
  } catch {
    // Fall through to CLI-adjacent esbuild lookup.
  }
  try {
    const mod = (await import("esbuild")) as unknown as EsbuildLike & { default?: EsbuildLike };
    return typeof mod.build === "function" ? mod : (mod.default && typeof mod.default.build === "function" ? mod.default : null);
  } catch {
    return null;
  }
}

export async function runPluginTest(targetDir: string): Promise<number> {
  const dir = resolve(targetDir);
  const bundled = await bundlePluginEntryIfNeeded(dir);
  if (bundled.bundled) {
    process.stdout.write(`Bundled ${bundled.sourceEntry} → ${bundled.outputEntry}\n`);
  }

  const validation = validatePluginFolder(dir, { profile: "local" });
  if (!validation.ok) {
    writeValidationIssues(validation.issues);
    return 1;
  }
  process.stdout.write(`Manifest and assets valid: ${dir}\n`);

  const testFile = join(dir, "test.js");
  if (!existsSync(testFile)) {
    process.stdout.write("No test.js found; manifest validation passed.\n");
    return 0;
  }
  const result = spawnSync(process.execPath, [testFile], { cwd: dir, stdio: "inherit" });
  if (result.error) {
    process.stderr.write(`Failed to run ${testFile}: ${result.error.message}\n`);
    return 1;
  }
  return result.status ?? 1;
}

export async function runPluginList(options: { readonly json?: boolean; readonly client?: OpenPetsPluginDevClient } = {}): Promise<void> {
  const client = options.client ?? createOpenPetsClient();
  const result = await client.listPlugins();
  if (options.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return;
  }
  if (result.plugins.length === 0) {
    process.stdout.write("No plugins installed.\n");
    return;
  }
  for (const plugin of result.plugins) {
    const state = plugin.brokenReason
      ? `broken (${plugin.brokenReason})`
      : plugin.lastReloadError
        ? `reload error (${plugin.lastReloadError})`
        : plugin.enabled
          ? "enabled"
          : "disabled";
    const origin = plugin.localOverride ? "local-override" : plugin.source;
    process.stdout.write(`${plugin.id}  v${plugin.version}  [${origin}]  ${state}\n`);
  }
}

/** Puts an installed plugin's files in a folder the user owns and runs that copy. */
export async function runPluginCopy(
  pluginId: string,
  options: { readonly name?: string; readonly json?: boolean; readonly client?: OpenPetsPluginDevClient } = {},
): Promise<number> {
  const client = options.client ?? createOpenPetsClient();
  const result = await client.copyPlugin(pluginId, { name: options.name });
  if (options.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    process.stdout.write(`Copied ${pluginId} to ${result.folder}\n`);
    process.stdout.write(`OpenPets runs this copy as ${result.pluginId} v${result.version} and reloads it on every save.\n`);
  }
  if (result.brokenReason) {
    process.stderr.write(`The copy is not running: ${result.brokenReason}\n`);
    return 1;
  }
  return 0;
}

export async function runPluginReload(pluginId: string, options: { readonly client?: OpenPetsPluginDevClient } = {}): Promise<void> {
  const client = options.client ?? createOpenPetsClient();
  const result = await client.reloadPlugin(pluginId);
  if (result.brokenReason) {
    process.stderr.write(`Reloaded ${result.pluginId} v${result.version}, but plugin is broken: ${result.brokenReason}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`Reloaded ${result.pluginId} v${result.version} (${result.enabled ? "enabled" : "disabled"})\n`);
}

export async function runPluginUnload(pluginId: string, options: { readonly client?: OpenPetsPluginDevClient } = {}): Promise<void> {
  const client = options.client ?? createOpenPetsClient();
  const result = await client.unloadLocalPlugin(pluginId);
  if (result.restored) {
    process.stdout.write(`Stopped local override for ${result.pluginId} and restored the installed version.\n`);
  } else {
    process.stdout.write(`Unloaded local plugin ${result.pluginId}.\n`);
  }
}

export async function runPluginLogs(
  pluginId: string,
  options: { readonly follow?: boolean; readonly limit?: number; readonly client?: OpenPetsPluginDevClient } = {},
): Promise<void> {
  const client = options.client ?? createOpenPetsClient();
  let lastSeq = 0;
  const poll = async (): Promise<void> => {
    const result = await client.getPluginLogs(pluginId, {
      sinceSeq: lastSeq > 0 ? lastSeq : undefined,
      limit: options.limit ?? 50,
    });
    for (const entry of result.logs) {
      if (entry.seq > lastSeq) lastSeq = entry.seq;
      process.stdout.write(`${formatPluginLogLine(entry)}\n`);
    }
    if (!options.follow && result.logs.length === 0) {
      if (result.lastReloadError) {
        process.stderr.write(`Last reload error: ${result.lastReloadError}\n`);
      } else if (result.brokenReason) {
        process.stderr.write(`Broken reason: ${result.brokenReason}\n`);
      } else {
        process.stdout.write(`No logs recorded for ${pluginId}.\n`);
      }
    }
  };

  await poll();
  if (!options.follow) return;

  await new Promise<void>((resolveDone) => {
    const interval = setInterval(() => {
      void poll().catch((error: unknown) => {
        process.stderr.write(`[openpets] log poll failed: ${error instanceof Error ? error.message : String(error)}\n`);
      });
    }, 750);
    const stop = () => {
      clearInterval(interval);
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      resolveDone();
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  });
}

/**
 * Load a plugin folder into the running app and return. OpenPets watches the
 * folder from then on, so later edits reload without another command.
 */
export async function runPluginLoad(
  targetDir: string,
  options: { readonly client?: OpenPetsPluginDevClient } = {},
): Promise<number> {
  const dir = resolve(targetDir);
  const bundled = await bundlePluginEntryIfNeeded(dir);
  if (bundled.bundled) {
    process.stdout.write(`Bundled ${bundled.sourceEntry} → ${bundled.outputEntry}\n`);
  }
  const validation = validatePluginFolder(dir, { profile: "local" });
  if (!validation.ok) {
    writeValidationIssues(validation.issues);
    return 1;
  }

  const client = options.client ?? createOpenPetsClient();
  const loaded = await client.loadLocalPlugin(dir);
  if (loaded.brokenReason) {
    process.stderr.write(`Loaded ${loaded.pluginId} v${loaded.version}, but it does not run: ${loaded.brokenReason}\n`);
    return 1;
  }
  process.stdout.write(
    `Loaded ${loaded.pluginId} v${loaded.version} (${loaded.enabled ? "enabled" : "disabled"}) from ${dir}\n`
      + "OpenPets reloads it whenever you save a change.\n",
  );
  return 0;
}

function writeValidationIssues(issues: readonly { readonly path: string; readonly message: string }[]): void {
  process.stderr.write(`Plugin validation failed (${issues.length} issue${issues.length === 1 ? "" : "s"}):\n`);
  for (const issue of issues) {
    process.stderr.write(`  ${issue.path}: ${issue.message}\n`);
  }
}

export async function runPluginDev(
  targetDir: string,
  options: { readonly unloadOnExit?: boolean; readonly client?: OpenPetsPluginDevClient } = {},
): Promise<void> {
  const dir = resolve(targetDir);
  const client = options.client ?? createOpenPetsClient();

  const initialBundle = await bundlePluginEntryIfNeeded(dir);
  if (initialBundle.bundled) {
    process.stdout.write(`Bundled ${initialBundle.sourceEntry} → ${initialBundle.outputEntry}\n`);
  }
  const validation = validatePluginFolder(dir, { profile: "local" });
  if (!validation.ok) {
    writeValidationIssues(validation.issues);
    process.exitCode = 1;
    return;
  }

  const loaded = await client.loadLocalPlugin(dir);
  const pluginId = loaded.pluginId;
  process.stdout.write(`Loaded ${pluginId} v${loaded.version} from ${dir}\n`);
  if (loaded.brokenReason) {
    process.stderr.write(`Warning: plugin started broken: ${loaded.brokenReason}\n`);
  }
  process.stdout.write("Watching for changes and streaming logs (Ctrl+C to stop)...\n");

  let lastSeq = 0;
  let reloadTimer: NodeJS.Timeout | undefined;
  let reloading = false;
  let queuedReload = false;
  const outputRel = initialBundle.outputEntry
    ? relative(dir, initialBundle.outputEntry).replace(/\\/g, "/")
    : undefined;

  const triggerReload = async (): Promise<void> => {
    if (reloading) {
      queuedReload = true;
      return;
    }
    reloading = true;
    try {
      const bundle = await bundlePluginEntryIfNeeded(dir);
      if (bundle.bundled) {
        process.stdout.write(`[openpets] bundled → ${bundle.outputEntry}\n`);
      }
      const check = validatePluginFolder(dir, { profile: "local" });
      if (!check.ok) {
        process.stderr.write(`[openpets] validation failed (${check.issues.length} issue${check.issues.length === 1 ? "" : "s"}):\n`);
        for (const issue of check.issues) {
          process.stderr.write(`  ${issue.path}: ${issue.message}\n`);
        }
        return;
      }
      const next = await client.loadLocalPlugin(dir);
      if (next.brokenReason) {
        process.stderr.write(`[openpets] reloaded ${next.pluginId} v${next.version} — broken: ${next.brokenReason}\n`);
      } else {
        process.stdout.write(`[openpets] reloaded ${next.pluginId} v${next.version}\n`);
      }
    } catch (error) {
      process.stderr.write(`[openpets] reload failed: ${error instanceof Error ? error.message : String(error)}\n`);
    } finally {
      reloading = false;
      if (queuedReload) {
        queuedReload = false;
        void triggerReload();
      }
    }
  };

  let watcher: FSWatcher | undefined;
  try {
    watcher = watch(dir, { recursive: true }, (_event, fileName) => {
      const name = fileName ? String(fileName).replace(/\\/g, "/").replace(/^\.\//, "") : "";
      if (shouldIgnoreCliWatchPath(name)) return;
      if (outputRel && name === outputRel && initialBundle.bundled) return;
      if (reloadTimer) clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => {
        reloadTimer = undefined;
        void triggerReload();
      }, 250);
    });
  } catch {
    // Non-recursive fallback on platforms without recursive watch.
    watcher = watch(dir, (_event, fileName) => {
      const name = fileName ? String(fileName) : "";
      if (shouldIgnoreCliWatchPath(name)) return;
      if (reloadTimer) clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => {
        reloadTimer = undefined;
        void triggerReload();
      }, 250);
    });
  }

  const pollLogs = async (): Promise<void> => {
    const result = await client.getPluginLogs(pluginId, { sinceSeq: lastSeq > 0 ? lastSeq : undefined, limit: 50 });
    for (const entry of result.logs) {
      if (entry.seq > lastSeq) lastSeq = entry.seq;
      process.stdout.write(`${formatPluginLogLine(entry)}\n`);
    }
  };
  await pollLogs().catch(() => undefined);

  await new Promise<void>((resolveDone) => {
    const logTimer = setInterval(() => {
      void pollLogs().catch(() => undefined);
    }, 650);
    const stop = () => {
      clearInterval(logTimer);
      if (reloadTimer) clearTimeout(reloadTimer);
      watcher?.close();
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      if (options.unloadOnExit) {
        void client.unloadLocalPlugin(pluginId)
          .then((res) => {
            process.stdout.write(res.restored
              ? `\nStopped local override for ${pluginId}.\n`
              : `\nUnloaded local plugin ${pluginId}.\n`);
          })
          .catch(() => undefined)
          .finally(resolveDone);
        return;
      }
      process.stdout.write(`\nStopped watching ${pluginId} (plugin remains loaded in OpenPets).\n`);
      resolveDone();
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  });
}
