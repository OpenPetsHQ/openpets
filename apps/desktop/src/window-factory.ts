import { BrowserWindow } from "electron";

import { error as logError, warn, type LogScope } from "./logger.js";
import {
  createHardenedWindowWithCtor,
  type HardenedBrowserWindowOptions,
  type HardenedWindowPolicy,
} from "./window-factory-core.js";

export type { HardenedBrowserWindowOptions, HardenedWebPreferences, HardenedWindowPolicy } from "./window-factory-core.js";

export type HardenedBrowserWindowPolicy = Omit<HardenedWindowPolicy, "onLog" | "logScope"> & {
  readonly logScope?: LogScope;
};

/** Create a sandboxed, context-isolated BrowserWindow with default-deny navigation guards. */
export function createHardenedBrowserWindow(
  options: HardenedBrowserWindowOptions,
  policy: HardenedBrowserWindowPolicy,
): BrowserWindow {
  return createHardenedWindowWithCtor(BrowserWindow, options, {
    ...policy,
    onLog: (level, scope, message, fields) => {
      const logScope = scope as LogScope;
      if (level === "error") logError(logScope, message, fields);
      else warn(logScope, message, fields);
    },
  });
}
