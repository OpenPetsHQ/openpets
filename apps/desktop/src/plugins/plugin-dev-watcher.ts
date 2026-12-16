import { existsSync, watch, type FSWatcher } from "node:fs";
import { promises as fs } from "node:fs";
import { basename, join } from "node:path";

import { debug, error as logError, info } from "../shared/logger.js";
import { OPENPETS_PLUGIN_MANIFEST_FILENAME } from "./plugin-manifest.js";
import type { PluginService, PluginServiceResult } from "./plugin-service.js";

/**
 * Dev hot reload (§18.3): watch the dev plugin roots/paths recursively, and on
 * save re-snapshot + reload only the changed plugin — preserving enabled state,
 * storage, and approved permissions.
 */

const debounceMs = 350;

const ignoredPathSegments = new Set([".git", "node_modules", ".idea", ".vscode"]);
const ignoredFileNames = new Set([".DS_Store", "Thumbs.db", "README.md", "test.js", "test.mjs"]);

export function shouldIgnoreDevPluginFile(relativePath: string | null | undefined): boolean {
  if (!relativePath) return false;
  const normalized = String(relativePath).replace(/\\/g, "/");
  const segments = normalized.split("/").filter(Boolean);
  for (const segment of segments) {
    if (ignoredPathSegments.has(segment)) return true;
  }
  const fileName = basename(normalized);
  if (ignoredFileNames.has(fileName)) return true;
  if (/\.(?:test|spec)\.[cm]?[jt]s$/i.test(fileName)) return true;
  if (/(?:\.swp|\.swo|\.tmp|~)$/i.test(fileName)) return true;
  return false;
}

export type DevPluginWatcher = {
  readonly addPaths: (paths: readonly string[]) => void;
  readonly removePath: (path: string) => void;
  readonly stop: () => void;
};

export type DevPluginWatcherOptions = {
  readonly onReloaded?: (sourceFolder: string, result: PluginServiceResult) => void;
};

export function startDevPluginWatcher(
  service: PluginService,
  roots: readonly string[],
  paths: readonly string[],
  options: DevPluginWatcherOptions = {},
): DevPluginWatcher {
  const watchers: FSWatcher[] = [];
  const pathWatchers = new Map<string, FSWatcher[]>();
  const pending = new Map<string, NodeJS.Timeout>();

  const scheduleReload = (sourceFolder: string, changedFile?: string | Buffer | null): void => {
    if (changedFile && shouldIgnoreDevPluginFile(String(changedFile))) return;
    const existing = pending.get(sourceFolder);
    if (existing) clearTimeout(existing);
    pending.set(sourceFolder, setTimeout(() => {
      pending.delete(sourceFolder);
      if (!existsSync(join(sourceFolder, OPENPETS_PLUGIN_MANIFEST_FILENAME))) return;
      info("plugin", "dev hot reload", { sourceFolder });
      void service.loadLocalPath(sourceFolder, { autoApprove: true }).then((result) => {
        if (!result.ok) logError("plugin", "dev hot reload failed", new Error(result.error));
        options.onReloaded?.(sourceFolder, result);
      });
    }, debounceMs));
  };

  const closeFolderWatchers = (folder: string): void => {
    const existing = pathWatchers.get(folder);
    if (!existing) return;
    for (const watcher of existing) watcher.close();
    pathWatchers.delete(folder);
  };

  const watchPluginFolderFallback = async (folder: string, bucket: FSWatcher[]): Promise<void> => {
    const queue = [folder];
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (!pathWatchers.has(folder)) return;
      try {
        const watcher = watch(current, { persistent: false }, (_event, fileName) => {
          scheduleReload(folder, fileName);
        });
        watcher.on("error", () => undefined);
        bucket.push(watcher);
      } catch {
        continue;
      }
      try {
        const entries = await fs.readdir(current, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isDirectory() || entry.name.startsWith(".") || ignoredPathSegments.has(entry.name)) continue;
          queue.push(join(current, entry.name));
        }
      } catch (error) {
        debug("plugin", "dev watcher scan skipped missing directory", { error: String(error) });
      }
    }
  };

  const watchPluginFolder = (folder: string): void => {
    if (pathWatchers.has(folder)) return;
    const bucket: FSWatcher[] = [];
    pathWatchers.set(folder, bucket);
    try {
      const watcher = watch(folder, { persistent: false, recursive: true }, (_event, fileName) => {
        scheduleReload(folder, fileName);
      });
      watcher.on("error", () => undefined);
      bucket.push(watcher);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code;
      if (code === "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM") {
        void watchPluginFolderFallback(folder, bucket);
        return;
      }
      pathWatchers.delete(folder);
      debug("plugin", "dev watch failed", { folder, error: error instanceof Error ? error.message : String(error) });
    }
  };

  const addPaths = (nextPaths: readonly string[]): void => {
    for (const path of nextPaths) watchPluginFolder(path);
  };

  const removePath = (path: string): void => {
    closeFolderWatchers(path);
    const timer = pending.get(path);
    if (timer) clearTimeout(timer);
    pending.delete(path);
  };

  addPaths(paths);

  for (const root of roots) {
    void fs.readdir(root, { withFileTypes: true }).then((entries) => {
      for (const entry of entries) {
        if (entry.isDirectory() && !entry.name.startsWith(".")) watchPluginFolder(join(root, entry.name));
      }
    }).catch(() => undefined);
    try {
      // Pick up newly created plugin folders under a watched root.
      const rootWatcher = watch(root, { persistent: false }, (_event, fileName) => {
        if (!fileName) return;
        const candidate = join(root, String(fileName));
        if (existsSync(join(candidate, OPENPETS_PLUGIN_MANIFEST_FILENAME))) {
          watchPluginFolder(candidate);
          scheduleReload(candidate);
        }
      });
      rootWatcher.on("error", () => undefined);
      watchers.push(rootWatcher);
    } catch (error) {
      debug("plugin", "dev root watch failed", { root, error: error instanceof Error ? error.message : String(error) });
    }
  }

  info("plugin", "dev plugin watcher started", { roots: roots.length, paths: paths.length });
  return {
    addPaths,
    removePath,
    stop: () => {
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
      for (const folder of [...pathWatchers.keys()]) closeFolderWatchers(folder);
      for (const watcher of watchers) watcher.close();
    },
  };
}
