import type { ControlCenterApi } from "../../ipc/control-center-ipc-contract.js";

export type { ControlCenterApi };

/**
 * The preload bridge (`control-center-preload.ts`) for components that load
 * their own data instead of receiving it from the ControlCenter root.
 */
export function controlCenterApi(): ControlCenterApi {
  return window.openPetsControlCenter;
}
