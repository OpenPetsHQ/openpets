import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

const productionCsp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: https: openpets-codex: openpets-installed: openpets-plugin-asset:; media-src 'self' blob: https:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-src 'none'";
const devCsp = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: http://127.0.0.1:* http://localhost:* openpets-codex: openpets-installed: openpets-plugin-asset:; media-src 'self' blob: https: http://127.0.0.1:* http://localhost:*; font-src 'self'; connect-src 'self' http://127.0.0.1:5173 ws://127.0.0.1:5173; base-uri 'none'; form-action 'none'; frame-src 'none'";

export default defineConfig(({ command }) => ({
  root: "src/renderer",
  base: "./",
  plugins: [
    react(),
    command === "serve" && {
      name: "openpets-dev-csp",
      transformIndexHtml(html: string) {
        return html.replace(productionCsp, devCsp);
      },
    },
  ].filter(Boolean),
  build: {
    outDir: "../../dist/renderer",
    emptyOutDir: true,
    // This page only runs in the bundled Electron 42 (Chromium 148). The default
    // target rewrites light-dark() into a form that breaks the bubble previews.
    cssTarget: "chrome148",
    rolldownOptions: {
      input: {
        index: resolve(__dirname, "src/renderer/index.html"),
      },
      output: {
        codeSplitting: {
          groups: [
            {
              name: "react-vendor",
              test: /\/node_modules\/(?:react|react-dom|scheduler)\//,
            },
            {
              name: "icons-vendor",
              test: /\/node_modules\/@tabler\/icons-react\//,
            },
          ],
        },
      },
    },
  },
}));
