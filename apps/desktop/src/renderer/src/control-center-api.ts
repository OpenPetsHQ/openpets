import type { ControlCenterApi } from "./main.js";

/**
 * The preload bridge (control-center-preload.cjs) for components that load
 * their own data instead of receiving it from the ControlCenter root.
 */
export function controlCenterApi(): ControlCenterApi {
  return (window as unknown as { openPetsControlCenter: ControlCenterApi }).openPetsControlCenter;
}
