import type {
  BrowserWindowConstructorOptions,
  Event,
  HandlerDetails,
  RenderProcessGoneDetails,
  WebPreferences,
  WindowOpenHandlerResponse,
} from "electron";

export type HardenedWebPreferences = Omit<
  WebPreferences,
  "nodeIntegration" | "contextIsolation" | "sandbox" | "webSecurity"
>;

export type HardenedBrowserWindowOptions = Omit<BrowserWindowConstructorOptions, "webPreferences"> & {
  readonly webPreferences?: HardenedWebPreferences;
};

export interface HardenedWebContentsTarget {
  setWindowOpenHandler?: (handler: (details: HandlerDetails) => WindowOpenHandlerResponse) => void;
  on?: (
    event: never,
    listener: (...args: unknown[]) => void,
  ) => unknown;
}

export interface HardenedWindowGuardTarget {
  readonly id?: number;
  setMenu?: (menu: null) => void;
  on?: (event: never, listener: (...args: unknown[]) => void) => unknown;
  readonly webContents?: HardenedWebContentsTarget;
}

export type HardenedWindowPolicy = {
  readonly label: string;
  readonly logScope?: string;
  readonly hideMenu?: boolean;
  readonly allowNavigation?: (url: string) => boolean;
  readonly allowRedirect?: (url: string) => boolean;
  readonly onNavigationBlocked?: (url: string) => void;
  readonly onRedirectBlocked?: (url: string) => void;
  readonly onWindowOpen?: (details: HandlerDetails) => WindowOpenHandlerResponse;
  readonly onRenderProcessGone?: (event: Event, details: RenderProcessGoneDetails) => void;
  readonly onUnresponsive?: () => void;
  readonly onLog?: (level: "warn" | "error", scope: string, message: string, fields: Record<string, unknown>) => void;
};

type RuntimeWebContents = {
  setWindowOpenHandler?: (handler: (details: HandlerDetails) => WindowOpenHandlerResponse) => void;
  on?: (event: string, listener: (...args: unknown[]) => void) => unknown;
};

type RuntimeWindowTarget = {
  readonly id?: number;
  setMenu?: (menu: null) => void;
  on?: (event: string, listener: (...args: unknown[]) => void) => unknown;
  readonly webContents?: RuntimeWebContents;
};

/** Build BrowserWindow options with security-critical webPreferences forcibly locked. */
export function buildHardenedBrowserWindowOptions(
  options: HardenedBrowserWindowOptions,
): BrowserWindowConstructorOptions {
  return {
    ...options,
    webPreferences: {
      ...options.webPreferences,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
  };
}

/** Attach default-deny navigation, redirect, popup, and crash/hang handlers to a window. */
export function applyHardenedWindowGuards(
  window: HardenedWindowGuardTarget,
  policy: HardenedWindowPolicy,
): void {
  const runtimeWindow = window as RuntimeWindowTarget;
  const scope = policy.logScope ?? "ui";

  if (policy.hideMenu && typeof runtimeWindow.setMenu === "function") {
    runtimeWindow.setMenu(null);
  }

  const contents = runtimeWindow.webContents;
  if (typeof contents?.setWindowOpenHandler === "function") {
    contents.setWindowOpenHandler(policy.onWindowOpen ?? (() => ({ action: "deny" })));
  }

  if (typeof contents?.on === "function") {
    contents.on("will-navigate", (rawEvent: unknown, rawUrl: unknown) => {
      const event = rawEvent as Event;
      const url = typeof rawUrl === "string" ? rawUrl : "";
      if (policy.allowNavigation?.(url)) return;
      event.preventDefault();
      policy.onNavigationBlocked?.(url);
    });

    contents.on("will-redirect", (rawEvent: unknown, rawUrl: unknown) => {
      const event = rawEvent as Event;
      const url = typeof rawUrl === "string" ? rawUrl : "";
      if (policy.allowRedirect?.(url)) return;
      event.preventDefault();
      policy.onRedirectBlocked?.(url);
    });

    contents.on("render-process-gone", (rawEvent: unknown, rawDetails: unknown) => {
      const details = (rawDetails ?? {}) as RenderProcessGoneDetails;
      policy.onLog?.("error", scope, "window render-process-gone", {
        label: policy.label,
        ...(typeof runtimeWindow.id === "number" ? { windowId: runtimeWindow.id } : {}),
        reason: details.reason,
        exitCode: details.exitCode,
      });
      policy.onRenderProcessGone?.(rawEvent as Event, details);
    });
  }

  if (typeof runtimeWindow.on === "function") {
    runtimeWindow.on("unresponsive", () => {
      policy.onLog?.("warn", scope, "window unresponsive", {
        label: policy.label,
        ...(typeof runtimeWindow.id === "number" ? { windowId: runtimeWindow.id } : {}),
      });
      policy.onUnresponsive?.();
    });
  }
}

/** Construct a hardened window instance with a caller-supplied constructor and attach guards. */
export function createHardenedWindowWithCtor<W extends HardenedWindowGuardTarget>(
  WindowCtor: new (options: BrowserWindowConstructorOptions) => W,
  options: HardenedBrowserWindowOptions,
  policy: HardenedWindowPolicy,
): W {
  const window = new WindowCtor(buildHardenedBrowserWindowOptions(options));
  applyHardenedWindowGuards(window, policy);
  return window;
}
