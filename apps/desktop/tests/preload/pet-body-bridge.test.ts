import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

type IpcListener = (event: unknown, payload: unknown) => void;

const desktopRoot = process.env.OPENPETS_DESKTOP_ROOT ?? join(import.meta.dirname, "..", "..", "..");
const preloadPath = join(desktopRoot, "dist", "preloads", "pet-preload.cjs");
const preloadSource = readFileSync(preloadPath, "utf8");

const listeners = new Map<string, IpcListener[]>();
const sent: Array<{ readonly channel: string; readonly payload: unknown }> = [];
const dataset: Record<string, string | undefined> = {};

const fakeStageElement = {
  classList: { contains: () => false },
  style: { setProperty() {}, removeProperty() {} },
  textContent: null as string | null,
  getAttribute: () => null,
  setAttribute() {},
  hasAttribute: () => false,
  matches: (selector: string) => selector === ".sprite",
  closest: () => fakeStageElement,
  querySelector: (selector: string) => (selector.includes("data-motion-body") ? null : fakeStageElement),
  replaceWith() {},
};

const fakeDocument = {
  readyState: "loading" as "loading" | "complete",
  documentElement: {
    lang: "en",
    dataset,
    style: { setProperty() {}, removeProperty() {} },
  },
  head: {
    querySelector: () => null,
    prepend() {},
  },
  body: {
    firstChild: null,
    insertBefore() {},
  },
  querySelector: () => fakeStageElement,
  createElement: () => ({ textContent: null, setAttribute() {} }),
  importNode: (node: unknown) => node,
  addEventListener() {},
};

const fakeWindow = {
  matchMedia: () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }),
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis),
  addEventListener() {},
};

const fakeElectron = {
  ipcRenderer: {
    on(channel: string, listener: IpcListener) {
      listeners.set(channel, [...(listeners.get(channel) ?? []), listener]);
    },
    send(channel: string, payload?: unknown) {
      sent.push({ channel, payload });
    },
    invoke: async () => new Uint8Array(),
  },
};

class FakeDOMParser {
  parseFromString() {
    return {
      documentElement: { lang: "en", dataset: {} },
      head: { querySelectorAll: () => [{ textContent: '.sprite { background-image: url("openpets-installed://test/spritesheet.webp"); }' }] },
      querySelector: () => fakeStageElement,
    };
  }
}

class FakeCSSStyleSheet {
  cssRules: Array<{ selectorText: string; style: { backgroundImage: string } }> = [];
  replaceSync() {
    this.cssRules = [{ selectorText: ".sprite", style: { backgroundImage: 'url("openpets-installed://test/spritesheet.webp")' } }];
  }
}

class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(_value: string) {
    queueMicrotask(() => this.onload?.());
  }
}

const sandbox: Record<string, unknown> = {
  console,
  performance,
  URL,
  Uint8Array,
  TextEncoder,
  TextDecoder,
  queueMicrotask,
  setTimeout,
  clearTimeout,
  document: fakeDocument,
  window: fakeWindow,
  DOMParser: FakeDOMParser,
  CSSStyleSheet: FakeCSSStyleSheet,
  Image: FakeImage,
  module: { exports: {} },
  exports: {},
  require: (id: string) => {
    if (id === "electron") return fakeElectron;
    throw new Error(`Unexpected preload require: ${id}`);
  },
};
sandbox.globalThis = sandbox;

vm.runInNewContext(preloadSource, sandbox, { filename: preloadPath });
fakeDocument.readyState = "complete";

const emit = (channel: string, payload: unknown): void => {
  for (const listener of listeners.get(channel) ?? []) {
    listener({}, payload);
  }
};

// Reaction states from main are accepted without a duplicated preload allowlist.
emit("openpets:pet-reaction-state", "celebrating");
assert.equal(dataset.reactionState, "celebrating");
emit("openpets:pet-reaction-state", "");
assert.equal(dataset.reactionState, "celebrating");

// Gaze payloads accept additive fields alongside `index` while still rejecting invalid indices.
emit("openpets:pet-gaze", { index: 5, source: "cursor" });
assert.equal(dataset.codexGazeIndex, "5");
emit("openpets:pet-gaze", { index: null, extra: true });
assert.equal(dataset.codexGazeIndex, "neutral");
emit("openpets:pet-gaze", { index: 99 });
assert.equal(dataset.codexGazeIndex, "neutral");

// Content state applies without unused `bodyHtml` and with additive reaction states.
emit("openpets:pet-content-state", {
  documentHtml: '<html><body><div class="stage"></div></body></html>',
  contentCommitToken: "commit-1",
  reactionState: "custom-state",
});
await new Promise((resolve) => setTimeout(resolve, 10));
assert.equal(dataset.reactionState, "custom-state");
assert.equal(
  sent.some((entry) => entry.channel === "openpets:pet-content-committed" && (entry.payload as { token?: string })?.token === "commit-1"),
  true,
);

console.log("Pet body bridge preload behavior passed.");
