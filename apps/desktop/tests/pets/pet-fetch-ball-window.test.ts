import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = mkdtempSync(join(tmpdir(), "fetch-ball-"));
const globals = globalThis as typeof globalThis & {
  __fetchRoot?: string;
  __fetchIpc?: EventEmitter;
  __fetchWindow?: MockWindow;
};
globals.__fetchRoot = root;
globals.__fetchIpc = new EventEmitter();

class MockWindow extends EventEmitter {
  readonly webContents = new EventEmitter();
  destroyed = false;
  shown = 0;
  position: number[] = [];
  constructor(readonly options: unknown) {
    super();
    globals.__fetchWindow = this;
  }
  isDestroyed() { return this.destroyed; }
  destroy() { this.destroyed = true; this.emit("closed"); }
  setPosition(x: number, y: number) { this.position = [x, y]; }
  showInactive() { this.shown += 1; }
  hide() {}
  async loadFile() {}
}
const electronMock = `data:text/javascript,${encodeURIComponent(`
  export const app = { getPath: () => globalThis.__fetchRoot, getAppPath: () => globalThis.__fetchRoot };
  export const ipcMain = globalThis.__fetchIpc;
  export const BrowserWindow = globalThis.__fetchWindowClass;
  export default { app, ipcMain, BrowserWindow, shell: {} };
`)}`;
(globals as typeof globals & { __fetchWindowClass?: typeof MockWindow }).__fetchWindowClass = MockWindow;
register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === "electron") return { url: ${JSON.stringify(electronMock)}, shortCircuit: true };
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);
const { createFetchBallWindow } = await import("../../src/pets/pet-fetch-ball-window.js");

let begins = 0;
let ends = 0;
let losses = 0;
try {
  const ball = await createFetchBallWindow({
    imageUrl: "file:///ball.webp", size: { width: 20, height: 30 },
    beginDrag: () => { begins += 1; },
    endDrag: () => { ends += 1; },
    cancelDrag: () => {},
    onLost: () => { losses += 1; },
    signal: new AbortController().signal,
  });
  const window = globals.__fetchWindow!;
  globals.__fetchIpc!.emit("openpets:fetch-ball-begin", { sender: {} });
  assert.equal(begins, 0);
  globals.__fetchIpc!.emit("openpets:fetch-ball-begin", { sender: window.webContents });
  globals.__fetchIpc!.emit("openpets:fetch-ball-end", { sender: window.webContents });
  assert.equal(begins, 1);
  assert.equal(ends, 1);
  ball.show({ x: -400, y: 250 });
  assert.deepEqual(window.position, [-422, 223]);
  assert.equal(window.shown, 1);
  ball.move({ x: 21.8, y: 27 });
  assert.equal(Object.is(window.position[0], -0), false);
  assert.equal(window.position[0], 0);
  ball.move({ x: Number.NaN, y: 27 });
  assert.equal(window.position[0], 0);
  window.webContents.emit("render-process-gone");
  assert.equal(losses, 1);
  ball.dispose();
  ball.dispose();
  assert.equal(window.destroyed, true);
  assert.equal(globals.__fetchIpc!.listenerCount("openpets:fetch-ball-begin"), 0);
} finally {
  rmSync(root, { recursive: true, force: true });
}
