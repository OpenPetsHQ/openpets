#!/usr/bin/env node
/**
 * Emits a live Markdown table of Desktop Core Restructuring metrics
 * (architecture, file sizes, preloads, catches, sync FS, platform branches, tests)
 * for Phase Review Gates R0–R6.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const __dirname = dirname(fileURLToPath(import.meta.url));
const desktopDir = resolve(__dirname, "..");
const srcDir = join(desktopDir, "src");
const rendererSrcDir = join(srcDir, "renderer", "src");

function walkFiles(dir, { excludeDirs = new Set(), extensions = [".ts", ".tsx", ".cjs", ".mjs"] } = {}) {
  if (!existsSync(dir)) return [];
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (excludeDirs.has(fullPath)) continue;
      results.push(...walkFiles(fullPath, { excludeDirs, extensions }));
    } else if (entry.isFile() && extensions.some((ext) => entry.name.endsWith(ext))) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function countLines(filePath) {
  const content = readFileSync(filePath, "utf8");
  if (content.length === 0) return 0;
  return content.split(/\r?\n/).length;
}

function toPosix(p) {
  return p.split(sep).join("/");
}

function measureMainGodFiles(files, minLines) {
  return files
    .map((f) => ({ rel: toPosix(relative(desktopDir, f)), lines: countLines(f) }))
    .filter((item) => item.lines >= minLines)
    .sort((a, b) => b.lines - a.lines);
}

function countAnyKeywords(files) {
  let total = 0;
  for (const filePath of files) {
    const content = readFileSync(filePath, "utf8");
    const kind = filePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sourceFile = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, false, kind);
    const visit = (node) => {
      if (node.kind === ts.SyntaxKind.AnyKeyword) {
        total += 1;
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  return total;
}

function countRegexMatches(files, regex) {
  let total = 0;
  for (const filePath of files) {
    const content = readFileSync(filePath, "utf8");
    const matches = content.match(regex);
    if (matches) total += matches.length;
  }
  return total;
}

function measureRendererBundle() {
  const assetsDir = join(desktopDir, "dist", "renderer", "assets");
  if (!existsSync(assetsDir)) return "not built";
  const entries = readdirSync(assetsDir);
  const jsFiles = entries.filter((name) => name.endsWith(".js"));
  const cssFiles = entries.filter((name) => name.endsWith(".css"));
  const sumKb = (names) =>
    (names.reduce((acc, name) => acc + statSync(join(assetsDir, name)).size, 0) / 1024).toFixed(1);
  return `${jsFiles.length} JS (${sumKb(jsFiles)} KB), ${cssFiles.length} CSS (${sumKb(cssFiles)} KB)`;
}

function main() {
  const archRaw = execFileSync(process.execPath, [join(__dirname, "check-architecture.mjs"), "--json"], {
    cwd: desktopDir,
    encoding: "utf8",
  });
  const arch = JSON.parse(archRaw);

  const flatMainFiles = readdirSync(srcDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && (entry.name.endsWith(".ts") || entry.name.endsWith(".cjs")))
    .map((entry) => join(srcDir, entry.name));

  const mainDomainFiles = walkFiles(srcDir, {
    excludeDirs: new Set([join(srcDir, "renderer"), join(srcDir, "i18n")]),
    extensions: [".ts", ".cjs"],
  });
  const mainTsFiles = walkFiles(srcDir, {
    excludeDirs: new Set([join(srcDir, "renderer")]),
    extensions: [".ts"],
  });
  const rendererFiles = walkFiles(rendererSrcDir, { extensions: [".ts", ".tsx"] });
  const testFiles = walkFiles(join(desktopDir, "tests"), { extensions: [".test.ts", ".test.cjs"] });
  const contractFiles = walkFiles(join(desktopDir, "contracts"), { extensions: [".contract.ts"] });
  const checkFiles = existsSync(join(desktopDir, "checks"))
    ? walkFiles(join(desktopDir, "checks"), { extensions: [".ts"] })
    : mainTsFiles.filter((f) => /\/check-[^/]+\.ts$/.test(toPosix(f)));

  const rootBuildConfigs = new Set(["postcss.config.cjs", "tailwind.config.cjs"]);
  const preloadCjsCount =
    readdirSync(desktopDir, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".cjs") && !rootBuildConfigs.has(e.name)).length +
    (existsSync(join(desktopDir, "assets", "plugin-delivery-preload.cjs")) ? 1 : 0) +
    walkFiles(join(desktopDir, "pet-session"), { extensions: [".cjs"] }).length +
    walkFiles(srcDir, { excludeDirs: new Set([join(srcDir, "renderer")]), extensions: [".cjs"] }).length;

  const mainLoc = mainDomainFiles.reduce((acc, f) => acc + countLines(f), 0);
  const rendererLoc = rendererFiles.reduce((acc, f) => acc + countLines(f), 0);
  const mainGodFiles = measureMainGodFiles(mainDomainFiles, 1000);
  const rendererGodFiles = measureMainGodFiles(rendererFiles, 800);

  const anyMainCount = countAnyKeywords(mainTsFiles);
  const anyRendererCount = countAnyKeywords(rendererFiles);
  const dynamicImportCount = countRegexMatches(mainTsFiles, /\bimport\s*\(/g);
  const syncFsCount = countRegexMatches(
    mainTsFiles,
    /\b(?:existsSync|readFileSync|writeFileSync|renameSync|unlinkSync|rmSync|mkdirSync|readdirSync|statSync|lstatSync|realpathSync|chmodSync|copyFileSync|appendFileSync|openSync|closeSync|fstatSync|fsyncSync|linkSync|symlinkSync|accessSync)\s*\(/g,
  );
  const platformBranchCount = countRegexMatches(mainTsFiles, /\bprocess\.platform\b/g);

  const rows = [
    ["Flat `src/*.ts` / `*.cjs` files", `${flatMainFiles.length} files`],
    ["Non-renderer main source files & LOC", `${mainDomainFiles.length} files / ${mainLoc.toLocaleString("en-US")} LOC`],
    ["Renderer source files & LOC", `${rendererFiles.length} files / ${rendererLoc.toLocaleString("en-US")} LOC (${measureRendererBundle()})`],
    ["Static runtime SCC files", `${arch.staticSccFiles} (${arch.staticSccCount} component${arch.staticSccCount === 1 ? "" : "s"})`],
    ["Combined runtime SCC files (static + dynamic + `createRequire`)", `${arch.combinedSccFiles} (${arch.combinedSccCount} component${arch.combinedSccCount === 1 ? "" : "s"})`],
    ["`createRequire` local edges / cycle edges", `${arch.createRequireLocalEdgeCount} / ${arch.createRequireCycleCount}`],
    ["Dynamic `import()` calls in non-renderer `src/`", `${dynamicImportCount}`],
    ["Main god files (`>= 1,000` LOC)", `${mainGodFiles.length} (${mainGodFiles.map((g) => `${g.rel}:${g.lines}`).join(", ") || "none"})`],
    ["Renderer god files (`>= 800` LOC)", `${rendererGodFiles.length} (${rendererGodFiles.map((g) => `${g.rel}:${g.lines}`).join(", ") || "none"})`],
    ["Untyped runtime `.cjs` files (preloads + helpers + `pet-session/`)", `${preloadCjsCount}`],
    ["Explicit `: any` / `as any` (main / renderer)", `${anyMainCount} / ${anyRendererCount}`],
    ["AST empty `catch` blocks in non-renderer `src/`", `${arch.totalEmptyCatches}`],
    ["i18n `en.ts` live / dead keys", `${arch.enI18nKeyCount ?? 0} / ${arch.deadI18nKeyCount ?? 0}`],
    ["Sync FS calls in non-renderer `src/`", `${syncFsCount}`],
    ["`process.platform` refs in non-renderer `src/`", `${platformBranchCount}`],
    ["Relocated `checks/*.ts` / `tests/` / `contracts/`", `${checkFiles.length} / ${testFiles.length} / ${contractFiles.length}`],
  ];

  console.log("| Metric | Current Value |");
  console.log("| --- | --- |");
  for (const [label, value] of rows) {
    console.log(`| ${label} | ${value} |`);
  }
}

main();
