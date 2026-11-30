const { existsSync, readdirSync, rmSync } = require("node:fs");
const { basename, join } = require("node:path");

// electron-builder passes its numeric Arch enum to hooks.
const archNames = new Map([
  [1, "x64"],
  [3, "arm64"],
  [4, "universal"],
]);

/**
 * electron-builder afterPack hook. pnpm installs sharp for every release target
 * so any host can cross-build; ship only the binaries this package can load.
 */
async function afterPack(context) {
  if (isUniversalSlice(context)) return;

  const resourcesDir = context.packager.getResourcesDir(context.appOutDir);
  const imgDir = join(resourcesDir, "app.asar.unpacked", "node_modules", "@img");
  const runtimes = getTargetRuntimes(context);

  for (const runtime of runtimes) {
    const packageName = `sharp-${runtime}`;
    if (!existsSync(join(imgDir, packageName))) {
      throw new Error(`Packaged Sharp binary for the build target is missing: ${packageName}`);
    }
  }

  const targetPackages = new Set(runtimes.flatMap((runtime) => [`sharp-${runtime}`, `sharp-libvips-${runtime}`]));
  for (const name of readdirSync(imgDir)) {
    if (!name.startsWith("sharp-") || targetPackages.has(name)) continue;
    rmSync(join(imgDir, name), { recursive: true, force: true });
    console.log(`  • pruned Sharp binary for another target: ${name}`);
  }
}

function getTargetRuntimes(context) {
  const arch = archNames.get(context.arch);
  if (!arch) throw new Error(`Unsupported packaging architecture for Sharp: ${context.arch}`);

  if (arch === "universal") {
    return [`${context.electronPlatformName}-x64`, `${context.electronPlatformName}-arm64`];
  }
  return [`${context.electronPlatformName}-${arch}`];
}

// A universal build packs each CPU into "<out>-<arch>-temp" first, and the merge
// reads every file listed in app.asar from both trees. The hook runs again on the
// merged app, which is where pruning is safe.
function isUniversalSlice(context) {
  return context.electronPlatformName === "darwin" && /-(?:x64|arm64)-temp$/u.test(basename(context.appOutDir));
}

module.exports = { afterPack };
