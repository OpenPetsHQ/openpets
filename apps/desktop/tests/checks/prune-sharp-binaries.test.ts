import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

type AfterPackContext = {
  readonly appOutDir: string;
  readonly electronPlatformName: string;
  readonly arch: number;
  readonly packager: { getResourcesDir(appOutDir: string): string };
};

const desktopDir = process.env.OPENPETS_DESKTOP_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "../../..");
const { afterPack } = createRequire(import.meta.url)(join(desktopDir, "scripts", "prune-sharp-binaries.cjs")) as {
  afterPack(context: AfterPackContext): Promise<void>;
};

// Values of electron-builder's Arch enum, which is what the hook receives.
const archIds = { ia32: 0, x64: 1, arm64: 3, universal: 4 } as const;

const installedPackages = [
  "colour",
  "sharp-darwin-arm64",
  "sharp-darwin-x64",
  "sharp-libvips-darwin-arm64",
  "sharp-libvips-darwin-x64",
  "sharp-libvips-linux-arm64",
  "sharp-libvips-linux-x64",
  "sharp-libvips-linuxmusl-arm64",
  "sharp-libvips-linuxmusl-x64",
  "sharp-linux-arm64",
  "sharp-linux-x64",
  "sharp-linuxmusl-arm64",
  "sharp-linuxmusl-x64",
  "sharp-win32-arm64",
  "sharp-win32-x64",
];

async function prune(
  t: TestContext,
  platform: string,
  arch: keyof typeof archIds,
  options: { outDirName?: string; packages?: readonly string[] } = {},
): Promise<{ run: Promise<void>; remaining: () => string[] }> {
  const root = mkdtempSync(join(tmpdir(), "openpets-prune-sharp-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const appOutDir = join(root, options.outDirName ?? `${platform}-${arch}`);
  const resourcesDir = join(appOutDir, "resources");
  const imgDir = join(resourcesDir, "app.asar.unpacked", "node_modules", "@img");
  for (const name of options.packages ?? installedPackages) {
    mkdirSync(join(imgDir, name, "lib"), { recursive: true });
    writeFileSync(join(imgDir, name, "lib", "fixture.bin"), "fixture\n");
  }
  const run = afterPack({
    appOutDir,
    electronPlatformName: platform,
    arch: archIds[arch],
    packager: { getResourcesDir: () => resourcesDir },
  });
  return { run, remaining: () => readdirSync(imgDir).sort() };
}

for (const platform of ["darwin", "linux"] as const) {
  for (const arch of ["x64", "arm64"] as const) {
    test(`${platform}/${arch} keeps only its own sharp and libvips binaries`, async (t) => {
      const { run, remaining } = await prune(t, platform, arch);
      await run;
      assert.deepEqual(remaining(), ["colour", `sharp-${platform}-${arch}`, `sharp-libvips-${platform}-${arch}`].sort());
    });
  }
}

for (const arch of ["x64", "arm64"] as const) {
  test(`win32/${arch} keeps only its own sharp binary`, async (t) => {
    const { run, remaining } = await prune(t, "win32", arch);
    await run;
    assert.deepEqual(remaining(), ["colour", `sharp-win32-${arch}`]);
  });
}

test("a universal build keeps both macOS CPUs", async (t) => {
  const { run, remaining } = await prune(t, "darwin", "universal");
  await run;
  assert.deepEqual(remaining(), [
    "colour",
    "sharp-darwin-arm64",
    "sharp-darwin-x64",
    "sharp-libvips-darwin-arm64",
    "sharp-libvips-darwin-x64",
  ]);
});

for (const arch of ["x64", "arm64"] as const) {
  // electron-builder packs each CPU into "<out>-<arch>-temp" and the merge then
  // reads every file listed in app.asar from both trees.
  test(`the ${arch} pass of a universal build is left untouched for the merge`, async (t) => {
    const { run, remaining } = await prune(t, "darwin", arch, { outDirName: `mac-universal-${arch}-temp` });
    await run;
    assert.deepEqual(remaining(), installedPackages);
  });
}

test("a missing target binary fails the build and removes nothing", async (t) => {
  const packages = installedPackages.filter((name) => name !== "sharp-linux-x64");
  const { run, remaining } = await prune(t, "linux", "x64", { packages });
  await assert.rejects(run, /sharp-linux-x64/);
  assert.deepEqual(remaining(), packages);
});

test("a universal build missing one CPU fails the build", async (t) => {
  const packages = installedPackages.filter((name) => name !== "sharp-darwin-x64");
  const { run } = await prune(t, "darwin", "universal", { packages });
  await assert.rejects(run, /sharp-darwin-x64/);
});

test("a package without any sharp binaries fails the build", async (t) => {
  const { run } = await prune(t, "darwin", "arm64", { packages: [] });
  await assert.rejects(run, /sharp-darwin-arm64/);
});

test("an architecture OpenPets does not package fails the build", async (t) => {
  const { run } = await prune(t, "win32", "ia32");
  await assert.rejects(run, /ia32|architecture/i);
});
