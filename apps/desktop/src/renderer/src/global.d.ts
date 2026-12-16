import type { ControlCenterApi } from "../../ipc/control-center-ipc-contract.js";

declare global {
  interface Window {
    openPetsControlCenter: ControlCenterApi;
  }
}

export {};
