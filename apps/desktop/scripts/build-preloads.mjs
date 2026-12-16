import { readFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const desktopRoot = resolve(__dirname, "..");

const preloadTargets = [
  {
    entry: resolve(desktopRoot, "src", "preload", "pet-preload.ts"),
    outDir: resolve(desktopRoot, "dist", "preloads"),
    fileName: "pet-preload.cjs",
  },
  {
    entry: resolve(desktopRoot, "src", "preload", "control-center-preload.ts"),
    outDir: resolve(desktopRoot, "dist", "preloads"),
    fileName: "control-center-preload.cjs",
  },
];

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
  if (relativeRequirePattern.test(bundledSource)) {
    const relOut = relative(desktopRoot, outputPath);
    throw new Error(`Bundled preload ${relOut} must be self-contained (found relative require()).`);
  }
}
