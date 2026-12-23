export type PetWindowTopmostLevel =
  | "normal"
  | "floating"
  | "torn-off-menu"
  | "modal-panel"
  | "main-menu"
  | "status"
  | "pop-up-menu"
  | "screen-saver"
  | "dock";

export interface PetWindowTopmostTarget {
  isDestroyed(): boolean;
  isAlwaysOnTop(): boolean;
  setAlwaysOnTop(flag: boolean, level?: PetWindowTopmostLevel): void;
  setVisibleOnAllWorkspaces(
    visible: boolean,
    options?: { visibleOnFullScreen?: boolean; skipTransformProcessType?: boolean },
  ): void;
}

export interface PetWindowTopmostContext {
  readonly platform: NodeJS.Platform | string;
  readonly layerShell: boolean;
  readonly overlaySuppressed: boolean;
  readonly configureMacWorkspaces?: boolean;
}

export type PetWindowTopmostOutcome = "skipped" | "suppressed" | "delegated" | "applied";

export function applyPetWindowTopmost(
  window: PetWindowTopmostTarget,
  context: PetWindowTopmostContext,
): PetWindowTopmostOutcome {
  if (window.isDestroyed()) return "skipped";

  if (context.configureMacWorkspaces === true && context.platform === "darwin") {
    window.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true,
    });
  }

  if (context.overlaySuppressed) {
    if (!context.layerShell && window.isAlwaysOnTop()) {
      window.setAlwaysOnTop(false);
    }
    return "suppressed";
  }

  if (context.layerShell) return "delegated";

  if ((context.platform === "win32" || context.platform === "darwin") && window.isAlwaysOnTop()) {
    window.setAlwaysOnTop(false);
  }

  window.setAlwaysOnTop(true, context.platform === "linux" ? "screen-saver" : "floating");

  if (context.platform === "linux") {
    window.setVisibleOnAllWorkspaces(true);
  }

  return "applied";
}
