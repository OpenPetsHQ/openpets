import { isUpdateVersion, type UpdateStatus } from "../updates/update-contract.js";
import type { UnifiedUpdateSnapshot } from "../updates/update-coordinator-core.js";

type Event = { readonly sender: { readonly id: number } };
type Channel =
  | "openpets:get-update-status"
  | "openpets:check-for-updates"
  | "openpets:open-update-release-page"
  | "openpets:open-update-release-notes"
  | "openpets:snooze-update"
  | "openpets:skip-update-version"
  | "openpets:get-unified-update-snapshot"
  | "openpets:check-all-updates"
  | "openpets:download-app-update"
  | "openpets:restart-to-install-update"
  | "openpets:apply-pet-updates";
type Handler = (event: Event, ...args: unknown[]) => unknown | Promise<unknown>;

function requireVersion(value: unknown): string {
  if (!isUpdateVersion(value)) {
    throw new Error("Invalid update version.");
  }
  return value;
}

export function installControlCenterUpdatesIpcHandlers(options: {
  registerHandle: (channel: Channel, handler: Handler) => void;
  authorizeSender: (event: Event) => void;
  getStatus: () => UpdateStatus | Promise<UpdateStatus>;
  checkForUpdates: () => Promise<UpdateStatus>;
  openReleasePage: (version?: string) => Promise<void>;
  openReleaseNotes: (version: string) => Promise<void>;
  snoozeUpdate: (version: string) => UpdateStatus;
  skipUpdateVersion: (version: string) => UpdateStatus;
  getUnifiedSnapshot: () => UnifiedUpdateSnapshot;
  checkAllUpdates: () => Promise<UnifiedUpdateSnapshot>;
  downloadAppUpdate: (version: string) => unknown | Promise<unknown>;
  restartToInstallAppUpdate: () => Promise<void>;
  applyAvailablePetUpdates: () => Promise<UnifiedUpdateSnapshot>;
}): void {
  options.registerHandle("openpets:get-update-status", (event) => {
    options.authorizeSender(event);
    return options.getStatus();
  });

  options.registerHandle("openpets:check-for-updates", async (event) => {
    options.authorizeSender(event);
    return options.checkForUpdates();
  });

  options.registerHandle("openpets:open-update-release-page", async (event, version) => {
    options.authorizeSender(event);
    await options.openReleasePage(version === undefined ? undefined : requireVersion(version));
  });

  options.registerHandle("openpets:open-update-release-notes", async (event, version) => {
    options.authorizeSender(event);
    await options.openReleaseNotes(requireVersion(version));
  });

  options.registerHandle("openpets:snooze-update", (event, version) => {
    options.authorizeSender(event);
    return options.snoozeUpdate(requireVersion(version));
  });

  options.registerHandle("openpets:skip-update-version", (event, version) => {
    options.authorizeSender(event);
    return options.skipUpdateVersion(requireVersion(version));
  });

  options.registerHandle("openpets:get-unified-update-snapshot", (event) => {
    options.authorizeSender(event);
    return options.getUnifiedSnapshot();
  });

  options.registerHandle("openpets:check-all-updates", async (event) => {
    options.authorizeSender(event);
    return options.checkAllUpdates();
  });

  options.registerHandle("openpets:download-app-update", (event, version) => {
    options.authorizeSender(event);
    return options.downloadAppUpdate(requireVersion(version));
  });

  options.registerHandle("openpets:restart-to-install-update", async (event) => {
    options.authorizeSender(event);
    await options.restartToInstallAppUpdate();
  });

  options.registerHandle("openpets:apply-pet-updates", async (event) => {
    options.authorizeSender(event);
    return options.applyAvailablePetUpdates();
  });
}
