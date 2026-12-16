import { readFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const desktopRoot = resolve(__dirname, "..");

const preloadNames = [
  "pet-preload",
  "control-center-preload",
  "plugin-sdk-preload",
  "panel-preload",
  "pet-fetch-ball-preload",
  "plugin-command-form-preload",
  "voice-realtime-preload",
  "plugin-delivery-preload",
];

const preloadTargets = preloadNames.map((name) => ({
  entry: resolve(desktopRoot, "src", "preload", `${name}.ts`),
  outDir: resolve(desktopRoot, "dist", "preloads"),
  fileName: `${name}.cjs`,
}));

const relativeRequirePattern = /\brequire\(\s*["']\.\.?\//u;

for (const target of preloadTargets) {
  await build({
    configFile: false,
    logLevel: "warn",
    build: {
      outDir: target.outDir,
      emptyOutDir: false,
      lib: {
        entry: target.entry,
        formats: ["cjs"],
        fileName: () => target.fileName,
      },
      rollupOptions: {
        external: ["electron"],
        output: {
          codeSplitting: false,
        },
      },
      sourcemap: false,
      minify: false,
    },
  });

  const outputPath = join(target.outDir, target.fileName);
  const bundledSource = await readFile(outputPath, "utf8");
  const relOut = relative(desktopRoot, outputPath);
  if (bundledSource.trim().length === 0) {
    throw new Error(`Bundled preload ${relOut} must not be empty.`);
  }
  if (relativeRequirePattern.test(bundledSource)) {
    throw new Error(`Bundled preload ${relOut} must be self-contained (found relative require()).`);
  }
}
