/**
 * Reads where macOS currently draws the desktop (Finder's desktop-icon
 * windows) on screen. An ordinary Space draws one per display; a fullscreen
 * Space draws none on its display, which makes this positive evidence of a
 * fullscreen app.
 *
 * Uses the CoreGraphics window list through the system's JavaScript for
 * Automation runtime: it needs no Screen Recording or Accessibility
 * permission and sends no Apple events.
 */
import { execFile } from "node:child_process";

import type { WindowBounds } from "./window-tracker.js";

const osascriptTimeoutMs = 2_000;

const listDesktopWindowsScript = `
ObjC.import("CoreGraphics");
const desktopLevel = $.CGWindowLevelForKey($.kCGDesktopIconWindowLevelKey);
const list = ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0));
const lines = [];
for (let index = 0; index < list.count; index += 1) {
  const entry = list.objectAtIndex(index);
  if (entry.objectForKey("kCGWindowLayer").js !== desktopLevel) continue;
  const bounds = entry.objectForKey("kCGWindowBounds");
  lines.push(["X", "Y", "Width", "Height"].map((key) => bounds.objectForKey(key).js).join(","));
}
lines.join("\\n");
`;

function parseDesktopWindowLines(output: string): WindowBounds[] {
  const windows: WindowBounds[] = [];
  for (const line of output.split("\n")) {
    const values = line.trim().split(",").map(Number);
    if (values.length !== 4 || !values.every(Number.isFinite)) continue;
    const [x, y, width, height] = values;
    windows.push({ x, y, width, height });
  }
  return windows;
}

/** Rejects when the window list cannot be read, so callers never mistake failure for "no desktop". */
export function listMacDesktopWindows(): Promise<WindowBounds[]> {
  return new Promise((resolve, reject) => {
    execFile(
      "/usr/bin/osascript",
      ["-l", "JavaScript", "-e", listDesktopWindowsScript],
      { timeout: osascriptTimeoutMs },
      (error, stdout) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(parseDesktopWindowLines(stdout));
      },
    );
  });
}
