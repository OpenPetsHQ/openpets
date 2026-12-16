import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { PluginBreathingSessionDescriptor } from "../../src/shared/plugin-session-descriptor.js";

const tempDir = mkdtempSync(join(tmpdir(), "openpets-session-info-test-"));
const electronMock = `data:text/javascript,${encodeURIComponent(`
  export const app = { getPath: () => ${JSON.stringify(tempDir)} };
  export const dialog = { showOpenDialog: async () => ({ canceled: true, filePaths: [] }), showMessageBox: async () => ({ response: 0 }) };
  export const shell = { openExternal: async () => undefined, openPath: async () => "" };
  export class BrowserWindow {}
  export default { app, dialog, shell, BrowserWindow };
`)}`;

register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === "electron") return { url: ${JSON.stringify(electronMock)}, shortCircuit: true };
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);

const { buildInfoWindowHtml } = await import("../../src/pets/pet-session-info-window.js");

try {
  const logoPath = join(tempDir, "logo.svg");
  writeFileSync(
    logoPath,
    '<svg viewBox="0 0 24 24" onload="alert(1)"><script>alert(2)</script><circle cx="12" cy="12" r="8"/></svg>',
    "utf8",
  );

  const descriptor: PluginBreathingSessionDescriptor = {
    kind: "breathing",
    title: 'Calm & <script>alert("title")</script>',
    subtitle: "Gentle pace",
    patterns: [
      {
        id: "box",
        name: "Box <4-4-4-4>",
        hint: "Balanced",
        cycles: 4,
        phases: [
          { kind: "in", seconds: 4 },
          { kind: "hold", seconds: 4 },
          { kind: "out", seconds: 4 },
        ],
      },
    ],
    patternId: "box",
    autoStart: false,
    countdownSeconds: 3,
    info: {
      intro: "Intro <img src=x onerror=alert(1)>",
      logoSvgPath: logoPath,
      sections: [
        {
          heading: "Techniques",
          cards: [
            {
              title: "Selected Pattern",
              body: "Steady breathing <tag>",
              highlighted: true,
              url: "https://example.com/study",
            },
            {
              title: "Plain Card",
              body: "Regular option",
              highlighted: false,
            },
          ],
        },
      ],
      citations: [
        {
          label: "Study <Citation>",
          url: "https://example.com/ref",
        },
      ],
    },
  };

  const html = await buildInfoWindowHtml(descriptor, {});
  assert.equal(
    html.includes('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src file: data:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'; frame-src \'none\'">'),
    true,
    "info window must include default-deny CSP",
  );
  assert.equal(html.includes('<div class="card is-highlighted" aria-current="true">'), true, "highlighted card uses well-formed class and aria-current attributes");
  assert.equal(html.includes('<div class="card">'), true, "unhighlighted card omits highlight attributes");
  assert.equal(html.includes('onload="alert(1)"'), false, "custom SVG logo must have event handlers stripped");
  assert.equal(/<script\b/i.test(html), false, "info window must not contain script tags");
  assert.equal(html.includes("&lt;script&gt;alert(&quot;title&quot;)&lt;/script&gt;"), true, "descriptor title must be HTML-escaped");
  assert.equal(html.includes("Study &lt;Citation&gt;"), true, "citation labels must be HTML-escaped");
  assert.equal(html.includes('<circle cx="12" cy="12" r="8"/>'), true, "safe SVG logo content is retained");

  console.log("pet-session-info-window tests passed.");
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
