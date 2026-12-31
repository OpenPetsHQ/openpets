import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";

import { bundledOfficialPluginIds } from "../src/plugins/bundled-plugins.js";

type JsonRecord = Record<string, unknown>;

export type PackagingPlatform = "darwin" | "linux" | "win32";
export type PackagingTarget = { readonly platform: PackagingPlatform; readonly arch: "x64" | "arm64" };

export function getRequiredUnpackedRuntimePackageNames(packageJson: { dependencies?: Record<string, string> }): string[] {
  return Object.keys(packageJson.dependencies ?? {})
    .filter((name) => name.startsWith("@open-pets/"))
    .sort();
}

export function getTargetSharpPackageName(target: PackagingTarget): string {
  return `sharp-${target.platform}-${target.arch}`;
}

export function assertWindowsAppUpdateConfig(resourceDir: string): void {
  const updateConfigPath = join(resourceDir, "app-update.yml");
  assertNonEmptyFile(updateConfigPath, "packaged Windows app-update.yml is missing");
  const content = readFileSync(updateConfigPath, "utf8");
  const publishers = parseAppUpdatePublisherNames(content);
  assert.ok(
    publishers.length > 0,
    "packaged Windows resources/app-update.yml must configure at least one non-empty publisherName for Authenticode update verification.",
  );
}

function parseAppUpdatePublisherNames(yamlText: string): string[] {
  const lines = yamlText.split(/\r?\n/u);
  const publishers: string[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const inlineMatch = /^publisherName:\s*(.+?)\s*$/u.exec(line);
    if (inlineMatch) {
      const value = unquoteYamlScalar(inlineMatch[1] ?? "");
      if (value && value !== "null" && value !== "~" && value !== "[]") {
        publishers.push(value);
      }
      continue;
    }

    if (/^publisherName:\s*$/u.test(line)) {
      for (let itemIndex = index + 1; itemIndex < lines.length; itemIndex += 1) {
        const itemLine = lines[itemIndex] ?? "";
        if (itemLine.trim() === "" || /^\s*#/u.test(itemLine)) {
          continue;
        }
        const listMatch = /^\s+-\s+(.+?)\s*$/u.exec(itemLine);
        if (!listMatch) {
          break;
        }
        const value = unquoteYamlScalar(listMatch[1] ?? "");
        if (value && value !== "null" && value !== "~") {
          publishers.push(value);
        }
      }
    }
  }

  return publishers;
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
    || (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function assertTargetSharpNative(appContents: string, target: PackagingTarget): void {
  const packageName = getTargetSharpPackageName(target);
  const nativePath = join(appContents, "node_modules", "@img", packageName, "lib", `${packageName}.node`);
  assertNonEmptyFile(nativePath, `packaged target Sharp native runtime is missing: ${target.platform}/${target.arch} (${packageName})`);
  // Windows ships its libvips DLLs inside the sharp package itself.
  if (target.platform !== "win32") assertTargetLibvips(appContents, target);
}

function assertTargetLibvips(appContents: string, target: PackagingTarget): void {
  const packageName = `sharp-libvips-${target.platform}-${target.arch}`;
  const message = `packaged target Sharp libvips library is missing: ${packageName}`;
  const libDir = join(appContents, "node_modules", "@img", packageName, "lib");
  // The file name carries the libvips version, which changes with every sharp release.
  const library = listFileNames(libDir).find((name) => name.startsWith("libvips-cpp."));
  if (!library) throw new Error(message);
  assertNonEmptyFile(join(libDir, library), message);
}

export function assertBundledOfficialPlugins(resourceDir: string, sourceDir: string): void {
  for (const id of bundledOfficialPluginIds) {
    const sourcePluginDir = join(sourceDir, id);
    const packagedPluginDir = join(resourceDir, "plugins", "official", id);
    const sourceManifest = readManifest(join(sourcePluginDir, "openpets.plugin.json"), `canonical bundled plugin manifest is missing: ${id}`);
    const packagedManifestPath = join(packagedPluginDir, "openpets.plugin.json");
    const packagedManifest = readManifest(packagedManifestPath, `packaged bundled plugin manifest is missing: ${id}`);

    assert.equal(sourceManifest.id, id, `canonical bundled plugin manifest has the wrong id: ${id}`);
    assert.equal(packagedManifest.id, id, `packaged bundled plugin manifest has the wrong id: ${id}`);
    assert.equal(packagedManifest.entry, sourceManifest.entry, `packaged bundled plugin entry drifted from the canonical source: ${id}`);

    if (sourceManifest.entry) {
      assertNonEmptyFile(join(packagedPluginDir, sourceManifest.entry), `packaged bundled plugin entry is missing: ${id}`);
    }

    const sourceAssets = collectDeclaredAssetPaths(sourceManifest.assets);
    const packagedAssets = new Set(collectDeclaredAssetPaths(packagedManifest.assets));
    for (const assetPath of sourceAssets) {
      assert.ok(packagedAssets.has(assetPath), `packaged bundled plugin asset declaration is missing: ${id}/${assetPath}`);
    }
    for (const assetPath of packagedAssets) {
      assertNonEmptyFile(join(packagedPluginDir, assetPath), `packaged bundled plugin asset is missing: ${id}/${assetPath}`);
    }

    const sourceLocales = listLocaleFiles(sourcePluginDir);
    assert.ok(sourceLocales.includes("en.json"), `canonical bundled plugin English locale is missing: ${id}`);
    for (const locale of sourceLocales) {
      const packagedLocale = join(packagedPluginDir, "locales", locale);
      assertNonEmptyFile(packagedLocale, `packaged bundled plugin locale is missing: ${id}/${locale}`);
      parseJson(packagedLocale, `packaged bundled plugin locale is invalid: ${id}/${locale}`);
    }
    for (const locale of listLocaleFiles(packagedPluginDir)) {
      parseJson(join(packagedPluginDir, "locales", locale), `packaged bundled plugin locale is invalid: ${id}/${locale}`);
    }
  }
}

export function assertOpenCodePluginExport(packageDir: string): void {
  const packageJson = parseJson(join(packageDir, "package.json"), "OpenCode plugin package metadata is missing") as JsonRecord;
  assert.equal(packageJson.name, "@open-pets/opencode", "OpenCode package metadata must identify the public package.");
  const entry = createRequire(join(packageDir, "package.json")).resolve("@open-pets/opencode");
  assertRegularNonSymlink(entry, "OpenCode plugin public export is missing");
  const result = spawnSync(process.execPath, [
    "--input-type=module",
    "--eval",
    `const mod = await import(${JSON.stringify(pathToFileURL(entry).href)});
const plugin = mod.default;
if (!plugin || typeof plugin !== "object") {
  console.error("OpenCode package root has no default export");
  process.exit(2);
}
if (plugin.id !== "open-pets-opencode") {
  console.error("unexpected OpenCode plugin id: " + plugin.id);
  process.exit(3);
}
if (typeof plugin.setup !== "function") {
  console.error("OpenCode package root default export has no V2 setup");
  process.exit(4);
}
if ("server" in plugin) {
  console.error("OpenCode package root still exports V1 server");
  process.exit(5);
}`,
  ], { encoding: "utf8" });
  assert.equal(result.status, 0, `OpenCode plugin public export smoke failed: ${result.stderr || result.stdout}`);
}

export function assertUnpackedIntegrationRuntimes(appContents: string, packageNames: readonly string[], sourcePackagesDir?: string): void {
  for (const packageName of packageNames) {
    const packageDir = join(appContents, "node_modules", ...packageName.split("/"));
    assertRegularNonSymlink(packageDir, `packaged ${packageName} runtime directory is missing`);
    const packageJsonPath = join(packageDir, "package.json");
    const packageJson = parseJson(packageJsonPath, `packaged ${packageName} package metadata is missing`) as JsonRecord;
    const runtimePaths = new Set(collectRuntimePaths(packageJson));
    for (const runtimePath of collectPublishedRuntimeFiles(packageDir, packageJson)) runtimePaths.add(runtimePath);
    if (sourcePackagesDir) {
      const sourcePackageDir = join(sourcePackagesDir, packageName.slice("@open-pets/".length));
      const sourcePackageJson = parseJson(join(sourcePackageDir, "package.json"), `canonical ${packageName} package metadata is missing`) as JsonRecord;
      for (const runtimePath of collectRuntimePaths(sourcePackageJson)) runtimePaths.add(runtimePath);
      for (const runtimePath of collectPublishedRuntimeFiles(sourcePackageDir, sourcePackageJson)) runtimePaths.add(runtimePath);
    }
    assert.ok(runtimePaths.size > 0, `packaged ${packageName} does not declare a runtime entry`);
    for (const runtimePath of runtimePaths) {
      assertSafeRelativePath(runtimePath, `${packageName} runtime entry`);
      assertRegularNonSymlink(join(packageDir, runtimePath), `packaged ${packageName} runtime is missing: ${runtimePath}`);
    }
  }
}

function collectPublishedRuntimeFiles(packageDir: string, packageJson: JsonRecord): string[] {
  const paths: string[] = [];
  const publishedFiles = Array.isArray(packageJson.files) ? packageJson.files : ["dist"];
  for (const publishedFile of publishedFiles) {
    if (typeof publishedFile !== "string") continue;
    const absolutePath = join(packageDir, publishedFile);
    collectJavaScriptFiles(absolutePath, packageDir, paths);
  }
  return paths;
}

function collectJavaScriptFiles(path: string, packageDir: string, result: string[]): void {
  let stat;
  try {
    stat = lstatSync(path);
  } catch {
    return;
  }
  if (stat.isSymbolicLink()) return;
  if (stat.isFile()) {
    if (/\.(?:cjs|js|mjs)$/u.test(path)) result.push(path.slice(packageDir.length + 1));
    return;
  }
  if (!stat.isDirectory()) return;
  for (const entry of readdirSync(path)) collectJavaScriptFiles(join(path, entry), packageDir, result);
}

function readManifest(path: string, message: string): JsonRecord & { id?: string; entry?: string; assets?: unknown } {
  assertNonEmptyFile(path, message);
  return parseJson(path, message) as JsonRecord & { id?: string; entry?: string; assets?: unknown };
}

function parseJson(path: string, message: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`${message}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function listLocaleFiles(pluginDir: string): string[] {
  return listFileNames(join(pluginDir, "locales")).filter((name) => name.endsWith(".json")).sort();
}

function listFileNames(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function collectDeclaredAssetPaths(value: unknown, paths: string[] = []): string[] {
  if (typeof value === "string") {
    paths.push(value);
    return paths;
  }
  if (!value || typeof value !== "object") return paths;
  for (const [key, child] of Object.entries(value)) {
    if (key === "path" && typeof child === "string") paths.push(child);
    else collectDeclaredAssetPaths(child, paths);
  }
  return paths;
}

function collectRuntimePaths(packageJson: JsonRecord): string[] {
  const paths = new Set<string>();
  if (typeof packageJson.main === "string") paths.add(packageJson.main);
  collectBinPaths(packageJson.bin, paths);
  collectExportPaths(packageJson.exports, paths);
  return [...paths].filter((path) => !path.endsWith(".d.ts")).sort();
}

function collectBinPaths(value: unknown, paths: Set<string>): void {
  if (typeof value === "string") paths.add(value);
  else if (value && typeof value === "object") {
    for (const child of Object.values(value)) collectBinPaths(child, paths);
  }
}

function collectExportPaths(value: unknown, paths: Set<string>, condition?: string): void {
  if (typeof value === "string") {
    if (condition !== "types") paths.add(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const child of value) collectExportPaths(child, paths, condition);
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) collectExportPaths(child, paths, key === "types" ? "types" : condition);
}

function assertSafeRelativePath(path: string, description: string): void {
  assert.ok(path.length > 0 && !isAbsolute(path) && !path.split(/[\\/]/u).includes(".."), `${description} escapes its package: ${path}`);
}

function assertNonEmptyFile(path: string, message: string): void {
  let stat;
  try {
    stat = lstatSync(path);
  } catch {
    throw new Error(message);
  }
  assert.ok(stat.isFile() && stat.size > 0 && !stat.isSymbolicLink(), message);
}

function assertRegularNonSymlink(path: string, message: string): void {
  let stat;
  try {
    stat = lstatSync(path);
  } catch {
    throw new Error(message);
  }
  assert.ok(!stat.isSymbolicLink() && (stat.isDirectory() || stat.isFile()), message);
}
