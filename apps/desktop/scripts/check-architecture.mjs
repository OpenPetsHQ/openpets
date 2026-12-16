#!/usr/bin/env node
/**
 * AST-based desktop architecture & guardrail checker.
 *
 * Enforces:
 * - Static, dynamic import(), and createRequire cycle ratchets (no new cycles)
 * - Ban on bare require() in ESM modules (with explicit temporary baseline)
 * - Pure-module boundary checks (*-core, *-protocol, *-contract, *-geometry)
 * - Ban on source-text reading (readFileSync/readFile targeting src/) in tests/
 * - Empty catch-block count ratchet in non-renderer src/
 */

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const __dirname = dirname(fileURLToPath(import.meta.url));
const desktopDir = resolve(__dirname, "..");
const srcDir = join(desktopDir, "src");
const testsDir = join(desktopDir, "tests");

// Baseline ratchets — locked at 0 runtime cycles after Phase 1.
const RATCHET = {
  maxStaticSccFiles: 0,
  maxCombinedSccFiles: 0,
  maxCreateRequireCycles: 0,
  maxCreateRequireLocalEdges: 3,
  maxEmptyCatches: 0,
  maxDeadI18nKeys: 0,
  bareRequireAllowlist: new Set(),
  rawBrowserWindowAllowlist: new Set([
    "src/shared/window-factory.ts",
    "src/shared/window-factory-core.ts",
  ]),
  pureModuleRuntimeAllowlist: new Set([
    // Protocol handler misnamed *-protocol.ts; renamed in Phase 4:
    "src/plugins/plugin-asset-protocol.ts",
  ]),
};

const PURE_SUFFIXES = ["-core.ts", "-protocol.ts", "-contract.ts", "-geometry.ts"];
const FORBIDDEN_PURE_MODULES = new Set(["electron", "node:fs", "node:fs/promises", "fs", "fs/promises"]);

const FEATURE_OR_LEAF_DOMAINS = new Set([
  "pets",
  "plugins",
  "assistant",
  "studio",
  "teams",
  "updates",
  "lan",
  "app-launcher",
]);

const RESTRICTED_APP_SHELL_FILES = new Set([
  "src/app/tray.ts",
  "src/app/main.ts",
  "src/app/lifecycle.ts",
  "src/app/bootstrap.ts",
]);

function domainOf(rel) {
  if (!rel.startsWith("src/")) return null;
  const rest = rel.slice("src/".length);
  const slash = rest.indexOf("/");
  if (slash === -1) return null;
  return rest.slice(0, slash);
}

function checkCrossDomainBoundary(rel, targetRel, violations) {
  const fromDomain = domainOf(rel);
  const toDomain = domainOf(targetRel);
  if (!fromDomain || !toDomain) return;

  if (fromDomain === "shared" && toDomain !== "shared") {
    violations.push(`${rel} -> ${targetRel} (shared modules must only depend on shared)`);
  }
  if (fromDomain === "i18n" && toDomain !== "i18n" && toDomain !== "shared") {
    violations.push(`${rel} -> ${targetRel} (i18n modules must only depend on i18n or shared)`);
  }
  if (
    fromDomain === "platform"
    && (FEATURE_OR_LEAF_DOMAINS.has(toDomain)
      || toDomain === "voice"
      || toDomain === "integrations"
      || toDomain === "ipc"
      || toDomain === "control-center"
      || toDomain === "app"
      || toDomain === "providers")
  ) {
    violations.push(`${rel} -> ${targetRel} (platform modules must not depend on upper/feature layers)`);
  }
  if (
    fromDomain === "providers"
    && (toDomain === "assistant"
      || toDomain === "plugins"
      || toDomain === "pets"
      || toDomain === "ipc"
      || toDomain === "control-center"
      || toDomain === "app"
      || toDomain === "teams"
      || toDomain === "studio"
      || toDomain === "updates"
      || toDomain === "integrations"
      || toDomain === "lan"
      || toDomain === "app-launcher")
  ) {
    violations.push(`${rel} -> ${targetRel} (providers must not depend on feature/UI/app layers)`);
  }
  if (fromDomain === "voice" && (toDomain === "plugins" || toDomain === "control-center" || targetRel === "src/app/tray.ts")) {
    violations.push(`${rel} -> ${targetRel} (voice modules must not depend on plugins or shell UI)`);
  }
  if (fromDomain === "integrations" && (toDomain === "pets" || toDomain === "lan" || toDomain === "control-center" || targetRel === "src/app/tray.ts")) {
    violations.push(`${rel} -> ${targetRel} (integrations must not depend on pets, lan, or shell UI)`);
  }
  if (fromDomain === "ipc" && (toDomain === "control-center" || RESTRICTED_APP_SHELL_FILES.has(targetRel))) {
    violations.push(`${rel} -> ${targetRel} (ipc modules must not depend on control-center or app shell)`);
  }
  if (FEATURE_OR_LEAF_DOMAINS.has(fromDomain) && (toDomain === "control-center" || RESTRICTED_APP_SHELL_FILES.has(targetRel))) {
    violations.push(`${rel} -> ${targetRel} (domain modules must not depend on control-center or app shell)`);
  }
  if (rel === "src/app/preferences-coordinator.ts" && (toDomain === "control-center" || targetRel === "src/app/tray.ts")) {
    violations.push(`${rel} -> ${targetRel} (preferences-coordinator must use shell-ui-port instead of shell UI)`);
  }
}

function toPosix(filePath) {
  return filePath.split(sep).join("/");
}

function relFromDesktop(filePath) {
  return toPosix(relative(desktopDir, filePath));
}

function walkTsFiles(dir, { excludeDirs = new Set(), extensions = [".ts"] } = {}) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (excludeDirs.has(fullPath)) continue;
      results.push(...walkTsFiles(fullPath, { excludeDirs, extensions }));
    } else if (
      entry.isFile()
      && extensions.some((ext) => entry.name.endsWith(ext))
      && !entry.name.endsWith(".d.ts")
    ) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function resolveRelativeSource(fromFile, specifier, knownFiles) {
  if (!specifier.startsWith(".")) return null;
  const rawTarget = resolve(dirname(fromFile), specifier);
  const candidates = [];
  if (rawTarget.endsWith(".js") || rawTarget.endsWith(".mjs") || rawTarget.endsWith(".cjs")) {
    candidates.push(rawTarget.replace(/\.(?:js|mjs|cjs)$/, ".ts"));
  }
  candidates.push(rawTarget, `${rawTarget}.ts`, join(rawTarget, "index.ts"));
  for (const candidate of candidates) {
    if (knownFiles.has(candidate)) {
      return candidate;
    }
  }
  return null;
}

function analyzeSourceFile(filePath, knownFiles) {
  const content = readFileSync(filePath, "utf8");
  const sf = ts.createSourceFile(filePath, content, ts.ScriptTarget.ES2022, true);

  const staticTargets = new Set();
  const dynamicTargets = new Set();
  const createRequireTargets = new Set();
  const importedModules = [];
  const createRequireFnNames = new Set();
  const bareRequireLines = [];
  const rawBrowserWindowLines = [];
  const emptyCatchLines = [];

  // Track local `createRequire(...)` bindings first.
  function collectCreateRequireBindings(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      if (isCreateRequireCall(node.initializer)) {
        createRequireFnNames.add(node.name.text);
      }
    }
    ts.forEachChild(node, collectCreateRequireBindings);
  }

  function isCreateRequireCall(expr) {
    if (!ts.isCallExpression(expr)) return false;
    if (ts.isIdentifier(expr.expression) && expr.expression.text === "createRequire") return true;
    if (ts.isPropertyAccessExpression(expr.expression) && expr.expression.name.text === "createRequire") return true;
    return false;
  }

  collectCreateRequireBindings(sf);

  function addStaticEdge(specifier, kind) {
    importedModules.push({ specifier, kind });
    const target = resolveRelativeSource(filePath, specifier, knownFiles);
    if (target) staticTargets.add(target);
  }

  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      const clause = node.importClause;
      const isTypeOnly = Boolean(
        clause?.isTypeOnly
          || (clause?.namedBindings
            && ts.isNamedImports(clause.namedBindings)
            && !clause.name
            && clause.namedBindings.elements.length > 0
            && clause.namedBindings.elements.every((el) => el.isTypeOnly)),
      );
      if (!isTypeOnly) {
        addStaticEdge(node.moduleSpecifier.text, "static");
      }
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
      const isTypeOnly = Boolean(
        node.isTypeOnly
          || (node.exportClause
            && ts.isNamedExports(node.exportClause)
            && node.exportClause.elements.length > 0
            && node.exportClause.elements.every((el) => el.isTypeOnly)),
      );
      if (!isTypeOnly) {
        addStaticEdge(node.moduleSpecifier.text, "reexport");
      }
    } else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments.length >= 1) {
        const arg = node.arguments[0];
        if (ts.isStringLiteralLike(arg)) {
          importedModules.push({ specifier: arg.text, kind: "dynamic" });
          const target = resolveRelativeSource(filePath, arg.text, knownFiles);
          if (target) dynamicTargets.add(target);
        }
      } else if (ts.isIdentifier(node.expression) && node.expression.text === "require") {
        const arg = node.arguments[0];
        if (!createRequireFnNames.has("require")) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          bareRequireLines.push(line + 1);
        } else if (arg && ts.isStringLiteralLike(arg)) {
          importedModules.push({ specifier: arg.text, kind: "createRequire" });
          const target = resolveRelativeSource(filePath, arg.text, knownFiles);
          if (target) createRequireTargets.add(target);
        }
      } else if (
        (ts.isIdentifier(node.expression) && createRequireFnNames.has(node.expression.text))
        || isCreateRequireCall(node.expression)
      ) {
        const arg = node.arguments[0];
        if (arg && ts.isStringLiteralLike(arg)) {
          importedModules.push({ specifier: arg.text, kind: "createRequire" });
          const target = resolveRelativeSource(filePath, arg.text, knownFiles);
          if (target) createRequireTargets.add(target);
        }
      }
    } else if (ts.isNewExpression(node)) {
      const expr = node.expression;
      const isDirectBrowserWindow = ts.isIdentifier(expr) && expr.text === "BrowserWindow";
      const isMemberBrowserWindow = ts.isPropertyAccessExpression(expr) && expr.name.text === "BrowserWindow";
      if (isDirectBrowserWindow || isMemberBrowserWindow) {
        const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
        rawBrowserWindowLines.push(line + 1);
      }
    } else if (ts.isCatchClause(node) && node.block.statements.length === 0) {
      const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
      emptyCatchLines.push(line + 1);
    }

    ts.forEachChild(node, visit);
  }

  visit(sf);

  return {
    file: filePath,
    staticTargets: [...staticTargets],
    dynamicTargets: [...dynamicTargets],
    createRequireTargets: [...createRequireTargets],
    importedModules,
    bareRequireLines,
    rawBrowserWindowLines,
    emptyCatchLines,
  };
}

function tarjanSccs(nodes, adjMap) {
  let index = 0;
  const indices = new Map();
  const lowlink = new Map();
  const onStack = new Set();
  const stack = [];
  const components = [];

  function strongConnect(v) {
    indices.set(v, index);
    lowlink.set(v, index);
    index += 1;
    stack.push(v);
    onStack.add(v);

    for (const w of adjMap.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v), lowlink.get(w)));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v), indices.get(w)));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const component = [];
      let w;
      do {
        w = stack.pop();
        onStack.delete(w);
        component.push(w);
      } while (w !== v);
      if (component.length > 1) {
        components.push(component.sort());
      }
    }
  }

  for (const node of nodes) {
    if (!indices.has(node)) {
      strongConnect(node);
    }
  }
  return components;
}

function checkTestSourceReading(testFiles) {
  const violations = [];
  const fsReadNames = new Set(["readFileSync", "readFile"]);

  for (const filePath of testFiles) {
    const content = readFileSync(filePath, "utf8");
    const sf = ts.createSourceFile(filePath, content, ts.ScriptTarget.ES2022, true);

    function containsSrcRef(node) {
      let matched = false;
      function walk(n) {
        if (matched) return;
        if (ts.isStringLiteralLike(n)) {
          const val = n.text.replace(/\\/g, "/");
          if (val === "src" || val.startsWith("src/") || val.includes("/src/") || val.endsWith("/src")) {
            matched = true;
            return;
          }
        }
        ts.forEachChild(n, walk);
      }
      walk(node);
      return matched;
    }

    function visit(node) {
      if (ts.isCallExpression(node) && node.arguments.length >= 1) {
        const calleeName = ts.isIdentifier(node.expression)
          ? node.expression.text
          : ts.isPropertyAccessExpression(node.expression)
            ? node.expression.name.text
            : null;
        if (calleeName && fsReadNames.has(calleeName) && containsSrcRef(node.arguments[0])) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          violations.push(`${relFromDesktop(filePath)}:${line + 1}`);
        }
      }
      ts.forEachChild(node, visit);
    }

    visit(sf);
  }
  return violations;
}

const I18N_DYNAMIC_KEY_PREFIXES = [
  "cc.feedback.category.",
  "cc.feedback.compose.bodyPlaceholder.",
  "cc.feedback.compose.titlePlaceholder.",
  "cc.feedback.report.reason.",
  "integrations.openclaw.source.",
  "pets.anim.group.",
  "pets.anim.name.",
  "pets.anim.when.",
  "plugins.permission.",
  "settings.providers.adapter.",
  "settings.providers.adapterHint.",
  "settings.providers.role.",
];

function checkI18nDeadKeys() {
  const localesDir = join(srcDir, "i18n", "locales");
  const enPath = join(localesDir, "en.ts");
  const enContent = readFileSync(enPath, "utf8");
  const enSf = ts.createSourceFile(enPath, enContent, ts.ScriptTarget.ES2022, true);
  const enKeys = [];
  const enKeySet = new Set();

  function collectEnKeys(node) {
    if (
      ts.isPropertyAssignment(node)
      && (ts.isStringLiteral(node.name) || ts.isNoSubstitutionTemplateLiteral(node.name))
      && (ts.isStringLiteral(node.initializer) || ts.isNoSubstitutionTemplateLiteral(node.initializer))
    ) {
      if (!enKeySet.has(node.name.text)) {
        enKeySet.add(node.name.text);
        enKeys.push(node.name.text);
      }
    }
    ts.forEachChild(node, collectEnKeys);
  }
  collectEnKeys(enSf);

  const usedLiterals = new Set();
  const allSrcFiles = walkTsFiles(srcDir, {
    excludeDirs: new Set([localesDir]),
    extensions: [".ts", ".tsx"],
  });

  for (const filePath of allSrcFiles) {
    const content = readFileSync(filePath, "utf8");
    const kind = filePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(filePath, content, ts.ScriptTarget.ES2022, false, kind);
    function visit(node) {
      if (ts.isStringLiteralLike(node) && enKeySet.has(node.text)) {
        usedLiterals.add(node.text);
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
  }

  const deadKeys = enKeys.filter(
    (key) => !usedLiterals.has(key) && !I18N_DYNAMIC_KEY_PREFIXES.some((prefix) => key.startsWith(prefix)),
  );
  return { enKeyCount: enKeys.length, deadKeys };
}

function main() {
  const jsonOutput = process.argv.includes("--json");
  const mainFiles = walkTsFiles(srcDir, { excludeDirs: new Set([join(srcDir, "renderer")]) });
  const knownFiles = new Set(mainFiles);
  const analyzed = mainFiles.map((file) => analyzeSourceFile(file, knownFiles));

  const staticAdj = new Map();
  const combinedAdj = new Map();
  const createRequireEdges = [];
  const bareRequireViolations = [];
  const rawBrowserWindowViolations = [];
  const pureModuleViolations = [];
  const boundaryViolations = [];
  const flatSrcTsViolations = [];
  let totalEmptyCatches = 0;

  for (const item of analyzed) {
    const rel = relFromDesktop(item.file);
    if (domainOf(rel) === null) {
      flatSrcTsViolations.push(rel);
    }
    staticAdj.set(item.file, new Set(item.staticTargets));
    const combined = new Set([...item.staticTargets, ...item.dynamicTargets, ...item.createRequireTargets]);
    combinedAdj.set(item.file, combined);

    for (const target of combined) {
      checkCrossDomainBoundary(rel, relFromDesktop(target), boundaryViolations);
    }

    for (const target of item.createRequireTargets) {
      createRequireEdges.push({ from: item.file, to: target });
    }

    if (item.bareRequireLines.length > 0 && !RATCHET.bareRequireAllowlist.has(rel)) {
      bareRequireViolations.push(`${rel}:${item.bareRequireLines.join(",")}`);
    }

    if (item.rawBrowserWindowLines.length > 0 && !RATCHET.rawBrowserWindowAllowlist.has(rel)) {
      rawBrowserWindowViolations.push(`${rel}:${item.rawBrowserWindowLines.join(",")}`);
    }

    totalEmptyCatches += item.emptyCatchLines.length;

    const isPureFile = PURE_SUFFIXES.some((suffix) => rel.endsWith(suffix));
    if (isPureFile && !RATCHET.pureModuleRuntimeAllowlist.has(rel)) {
      for (const imp of item.importedModules) {
        if (FORBIDDEN_PURE_MODULES.has(imp.specifier)) {
          pureModuleViolations.push(`${rel} imports "${imp.specifier}" (${imp.kind})`);
        }
      }
    }
  }

  const staticSccs = tarjanSccs(mainFiles, staticAdj);
  const combinedSccs = tarjanSccs(mainFiles, combinedAdj);

  const combinedSccLookup = new Map();
  for (const comp of combinedSccs) {
    for (const node of comp) combinedSccLookup.set(node, comp);
  }
  const createRequireCycleEdges = createRequireEdges.filter(
    (edge) => combinedSccLookup.get(edge.from) && combinedSccLookup.get(edge.from) === combinedSccLookup.get(edge.to),
  );

  const staticSccFiles = staticSccs.reduce((acc, comp) => acc + comp.length, 0);
  const combinedSccFiles = combinedSccs.reduce((acc, comp) => acc + comp.length, 0);

  const testFiles = walkTsFiles(testsDir);
  const testSrcReadViolations = checkTestSourceReading(testFiles);
  const i18nAudit = checkI18nDeadKeys();

  const report = {
    mainFileCount: mainFiles.length,
    staticSccCount: staticSccs.length,
    staticSccFiles,
    staticSccs: staticSccs.map((comp) => comp.map(relFromDesktop)),
    combinedSccCount: combinedSccs.length,
    combinedSccFiles,
    combinedSccs: combinedSccs.map((comp) => comp.map(relFromDesktop)),
    createRequireCycleCount: createRequireCycleEdges.length,
    createRequireCycleEdges: createRequireCycleEdges.map((e) => `${relFromDesktop(e.from)} -> ${relFromDesktop(e.to)}`),
    createRequireLocalEdgeCount: createRequireEdges.length,
    totalEmptyCatches,
    enI18nKeyCount: i18nAudit.enKeyCount,
    deadI18nKeyCount: i18nAudit.deadKeys.length,
    deadI18nKeys: i18nAudit.deadKeys,
    bareRequireViolations,
    rawBrowserWindowViolations,
    pureModuleViolations,
    boundaryViolations,
    flatSrcTsViolations,
    testSrcReadViolations,
  };

  if (jsonOutput) {
    console.log(JSON.stringify(report, null, 2));
  }

  const failures = [];
  if (staticSccFiles > RATCHET.maxStaticSccFiles) {
    failures.push(`Static runtime SCC files (${staticSccFiles}) exceed ratchet (${RATCHET.maxStaticSccFiles}).`);
  }
  if (combinedSccFiles > RATCHET.maxCombinedSccFiles) {
    failures.push(`Combined runtime SCC files (${combinedSccFiles}) exceed ratchet (${RATCHET.maxCombinedSccFiles}).`);
  }
  if (createRequireCycleEdges.length > RATCHET.maxCreateRequireCycles) {
    failures.push(`createRequire runtime cycle edges (${createRequireCycleEdges.length}) exceed ratchet (${RATCHET.maxCreateRequireCycles}).`);
  }
  if (createRequireEdges.length > RATCHET.maxCreateRequireLocalEdges) {
    failures.push(`createRequire local edges (${createRequireEdges.length}) exceed ratchet (${RATCHET.maxCreateRequireLocalEdges}).`);
  }
  if (totalEmptyCatches > RATCHET.maxEmptyCatches) {
    failures.push(`Empty catch blocks in src/ (${totalEmptyCatches}) exceed ratchet (${RATCHET.maxEmptyCatches}).`);
  }
  if (bareRequireViolations.length > 0) {
    failures.push(`Unexpected bare require() in ESM module(s): ${bareRequireViolations.join(", ")}`);
  }
  if (rawBrowserWindowViolations.length > 0) {
    failures.push(`Raw new BrowserWindow() outside window-factory: ${rawBrowserWindowViolations.join(", ")}`);
  }
  if (pureModuleViolations.length > 0) {
    failures.push(`Pure module boundary violation(s):\n  - ${pureModuleViolations.join("\n  - ")}`);
  }
  if (boundaryViolations.length > 0) {
    failures.push(`Cross-domain boundary violation(s):\n  - ${boundaryViolations.join("\n  - ")}`);
  }
  if (flatSrcTsViolations.length > 0) {
    failures.push(`Flat main .ts file(s) outside domain folders:\n  - ${flatSrcTsViolations.join("\n  - ")}`);
  }
  if (testSrcReadViolations.length > 0) {
    failures.push(`Forbidden test source-text reads on src/:\n  - ${testSrcReadViolations.join("\n  - ")}`);
  }
  if (i18nAudit.deadKeys.length > RATCHET.maxDeadI18nKeys) {
    failures.push(
      `Dead i18n keys in src/i18n/locales/en.ts (${i18nAudit.deadKeys.length}) exceed ratchet (${RATCHET.maxDeadI18nKeys}): ${i18nAudit.deadKeys.slice(0, 10).join(", ")}`,
    );
  }

  if (failures.length > 0) {
    console.error(`Architecture check failed:\n- ${failures.join("\n- ")}`);
    process.exit(1);
  }

  if (!jsonOutput) {
    console.log(
      `Architecture check passed (${mainFiles.length} main files | static SCC: ${staticSccFiles}/${RATCHET.maxStaticSccFiles}, combined SCC: ${combinedSccFiles}/${RATCHET.maxCombinedSccFiles}, createRequire cycles: ${createRequireCycleEdges.length}/${RATCHET.maxCreateRequireCycles}, empty catches: ${totalEmptyCatches}/${RATCHET.maxEmptyCatches}).`,
    );
  }
}

main();
