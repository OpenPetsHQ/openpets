import { app, ipcMain } from "electron";
import { join } from "node:path";
import { createFetchBallDocument } from "./pet-fetch-ball-document.js";
import { createPetWindowDocumentStorage } from "./pet-window-document-storage.js";
import { createHardenedBrowserWindow } from "../shared/window-factory.js";
import { setWindowPosition } from "../platform/window-position.js";
import type { FetchBall, FetchPoint } from "./pet-fetch-session.js";

const padding = 12;

/** Own the ball window, its narrowly authorized input and its temporary document. */
export async function createFetchBallWindow(options: {
  imageUrl: string;
  size: { width: number; height: number };
  beginDrag(): void;
  endDrag(): void;
  cancelDrag(): void;
  onLost(): void;
  signal: AbortSignal;
}): Promise<FetchBall> {
  const width = Math.max(1, Math.round(options.size.width));
  const height = Math.max(1, Math.round(options.size.height));
  const storage = createPetWindowDocumentStorage(app.getPath("userData"));
  const preload = join(app.getAppPath(), "dist", "preloads", "pet-fetch-ball-preload.cjs");
  const window = createHardenedBrowserWindow({
    width: width + padding * 2,
    height: height + padding * 2,
    show: false,
    frame: false,
    transparent: true,
    focusable: false,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: { preload },
  }, {
    label: "pet-fetch-ball",
    logScope: "pet.window",
  });
  let disposed = false;
  const contents = window.webContents;
  const handlers = [
    ["openpets:fetch-ball-begin", options.beginDrag],
    ["openpets:fetch-ball-end", options.endDrag],
    ["openpets:fetch-ball-cancel", options.cancelDrag],
  ] as const;
  const listeners = handlers.map(([channel, callback]) => {
    const listener = (event: Electron.IpcMainEvent) => {
      if (!disposed && event.sender === contents) callback();
    };
    ipcMain.on(channel, listener);
    return { channel, listener };
  });
  const lost = () => {
    if (disposed) return;
    dispose();
    options.onLost();
  };
  window.on("closed", lost);
  contents.on("render-process-gone", lost);
  contents.on("did-start-navigation", onNavigation);
  let loaded = false;
  function onNavigation(): void { if (loaded) lost(); }
  function dispose(): void {
    if (disposed) return;
    disposed = true;
    for (const { channel, listener } of listeners) ipcMain.removeListener(channel, listener);
    window.off("closed", lost);
    contents.off("render-process-gone", lost);
    contents.off("did-start-navigation", onNavigation);
    options.signal.removeEventListener("abort", dispose);
    if (!window.isDestroyed()) window.destroy();
    void storage.dispose().catch((error: unknown) => console.error("Fetch ball document cleanup failed.", error));
  }
  options.signal.addEventListener("abort", dispose, { once: true });
  function move(center: FetchPoint): void {
    if (disposed || window.isDestroyed()) return;
    setWindowPosition(window, center.x - width / 2 - padding, center.y - height / 2 - padding, false);
  }
  try {
    if (options.signal.aborted) throw new Error("Fetch ball initialization was cancelled.");
    const document = createFetchBallDocument({ imageUrl: options.imageUrl, label: "Drag and throw the ball", width, height });
    const path = await storage.write(document);
    if (disposed) throw new Error("Fetch ball window closed during initialization.");
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => finish(new Error("Fetch ball document load timed out.")), 10_000);
      const abort = () => finish(new Error("Fetch ball initialization was cancelled."));
      function finish(error?: Error): void {
        clearTimeout(timeout);
        options.signal.removeEventListener("abort", abort);
        if (error) reject(error); else resolve();
      }
      options.signal.addEventListener("abort", abort, { once: true });
      if (options.signal.aborted) abort();
      else void window.loadFile(path).then(() => finish(), (error: unknown) => finish(error instanceof Error ? error : new Error(String(error))));
    });
    if (disposed) throw new Error("Fetch ball window closed during initialization.");
    loaded = true;
    return {
      show(center) { move(center); if (!disposed && !window.isDestroyed()) window.showInactive(); },
      hide() { if (!disposed && !window.isDestroyed()) window.hide(); },
      move,
      dispose,
    };
  } catch (error) {
    dispose();
    await storage.dispose();
    throw error;
  }
}
