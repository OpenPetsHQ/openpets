import type { ControlCenterPetTab, ControlCenterRoute, ControlCenterRouteTarget } from "../control-center/control-center-route.js";

/**
 * Dependency-light notification port for domain coordinators that need to
 * refresh shell UI (tray menu, Control Center broadcasts, or route navigation)
 * without importing `windows.ts` or `tray.ts` directly.
 */
export interface ShellUiPort {
  readonly refreshTrayMenu: () => void;
  readonly broadcastDashboardRefresh: () => void;
  readonly broadcastPetsRefresh: () => void;
  readonly broadcastCompanionsRefresh: () => void;
  readonly broadcastPluginRecordsRefresh: () => void;
  readonly broadcastProvidersRefresh: () => void;
  readonly openControlCenterWindow: (route?: ControlCenterRoute) => void;
  readonly openControlCenterWindowTarget: (target: ControlCenterRouteTarget) => void;
}

const noopShellUiPort: ShellUiPort = {
  refreshTrayMenu: () => {},
  broadcastDashboardRefresh: () => {},
  broadcastPetsRefresh: () => {},
  broadcastCompanionsRefresh: () => {},
  broadcastPluginRecordsRefresh: () => {},
  broadcastProvidersRefresh: () => {},
  openControlCenterWindow: () => {},
  openControlCenterWindowTarget: () => {},
};

let activeShellUiPort: ShellUiPort = noopShellUiPort;

/**
 * Register the Electron shell UI handlers during startup. Returns a disposer
 * that restores no-op handlers if the registered port is still active.
 */
export function registerShellUiPort(port: Partial<ShellUiPort>): () => void {
  const nextPort: ShellUiPort = {
    refreshTrayMenu: port.refreshTrayMenu ?? noopShellUiPort.refreshTrayMenu,
    broadcastDashboardRefresh: port.broadcastDashboardRefresh ?? noopShellUiPort.broadcastDashboardRefresh,
    broadcastPetsRefresh: port.broadcastPetsRefresh ?? noopShellUiPort.broadcastPetsRefresh,
    broadcastCompanionsRefresh: port.broadcastCompanionsRefresh ?? noopShellUiPort.broadcastCompanionsRefresh,
    broadcastPluginRecordsRefresh: port.broadcastPluginRecordsRefresh ?? noopShellUiPort.broadcastPluginRecordsRefresh,
    broadcastProvidersRefresh: port.broadcastProvidersRefresh ?? noopShellUiPort.broadcastProvidersRefresh,
    openControlCenterWindow: port.openControlCenterWindow ?? noopShellUiPort.openControlCenterWindow,
    openControlCenterWindowTarget: port.openControlCenterWindowTarget ?? noopShellUiPort.openControlCenterWindowTarget,
  };
  activeShellUiPort = nextPort;
  return () => {
    if (activeShellUiPort === nextPort) {
      activeShellUiPort = noopShellUiPort;
    }
  };
}

export function notifyTrayMenuRefresh(): void {
  activeShellUiPort.refreshTrayMenu();
}

export function notifyDashboardRefresh(): void {
  activeShellUiPort.broadcastDashboardRefresh();
}

export function notifyPetsRefresh(): void {
  activeShellUiPort.broadcastPetsRefresh();
}

export function notifyCompanionsRefresh(): void {
  activeShellUiPort.broadcastCompanionsRefresh();
}

export function notifyPluginRecordsRefresh(): void {
  activeShellUiPort.broadcastPluginRecordsRefresh();
}

export function notifyProvidersRefresh(): void {
  activeShellUiPort.broadcastProvidersRefresh();
}

export function requestOpenControlCenterRoute(route?: ControlCenterRoute): void {
  activeShellUiPort.openControlCenterWindow(route);
}

export function requestOpenControlCenterPet(petId: string, petTab?: ControlCenterPetTab): void {
  activeShellUiPort.openControlCenterWindowTarget({ route: "pets", petId, ...(petTab ? { petTab } : {}) });
}

export function requestOpenControlCenterTarget(target: ControlCenterRouteTarget): void {
  activeShellUiPort.openControlCenterWindowTarget(target);
}
