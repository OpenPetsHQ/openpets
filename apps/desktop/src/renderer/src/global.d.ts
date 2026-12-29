import type { ControlCenterApi } from "../../ipc/control-center-ipc-contract.js";

declare global {
  interface Window {
    openPetsControlCenter: ControlCenterApi;
  }

  // Chromium has this; TypeScript's DOM types do not list it yet.
  interface SVGImageElement {
    decode(): Promise<void>;
  }
}

export {};
