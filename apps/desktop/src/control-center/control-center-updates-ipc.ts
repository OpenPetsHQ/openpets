import type { TypedControlCenterRegisterHandle } from "../ipc/control-center-ipc-contract.js";
import { isUpdateVersion, type UpdateStatus } from "../updates/update-contract.js";
import type { UnifiedUpdateSnapshot } from "../updates/update-coordinator-core.js";

function requireVersion(value: unknown): string {
  if (!isUpdateVersion(value)) {
    throw new Error("Invalid update version.");
  }
  return value;
}

export function installControlCenterUpdatesIpcHandlers(options: {
  readonly registerHandle: TypedControlCenterRegisterHandle;
  readonly getStatus: () => UpdateStatus | Promise<UpdateStatus>;
  readonly checkForUpdates: () => Promise<UpdateStatus>;
  readonly openReleasePage: (version?: string) => Promise<void>;
  readonly openReleaseNotes: (version: string) => Promise<void>;
  readonly snoozeUpdate: (version: string) => UpdateStatus;
  readonly skipUpdateVersion: (version: string) => UpdateStatus;
  readonly getUnifiedSnapshot: () => UnifiedUpdateSnapshot;
  readonly checkAllUpdates: () => Promise<UnifiedUpdateSnapshot>;
  readonly downloadAppUpdate: (version: string) => UpdateStatus | Promise<UpdateStatus>;
  readonly restartToInstallAppUpdate: () => Promise<void>;
  readonly applyAvailablePetUpdates: () => Promise<UnifiedUpdateSnapshot>;
}): void {
  options.registerHandle("openpets:get-update-status", () => options.getStatus());
  options.registerHandle("openpets:check-for-updates", () => options.checkForUpdates());

  options.registerHandle("openpets:open-update-release-page", async (_event, version: unknown) => {
    await options.openReleasePage(version === undefined ? undefined : requireVersion(version));
  });

  options.registerHandle("openpets:open-update-release-notes", async (_event, version: unknown) => {
    await options.openReleaseNotes(requireVersion(version));
  });

  options.registerHandle("openpets:snooze-update", (_event, version: unknown) => {
    return options.snoozeUpdate(requireVersion(version));
  });

  options.registerHandle("openpets:skip-update-version", (_event, version: unknown) => {
    return options.skipUpdateVersion(requireVersion(version));
  });

  options.registerHandle("openpets:get-unified-update-snapshot", () => options.getUnifiedSnapshot());
  options.registerHandle("openpets:check-all-updates", () => options.checkAllUpdates());

  options.registerHandle("openpets:download-app-update", (_event, version: unknown) => {
    return options.downloadAppUpdate(requireVersion(version));
  });

  options.registerHandle("openpets:restart-to-install-update", async () => {
    await options.restartToInstallAppUpdate();
  });

  options.registerHandle("openpets:apply-pet-updates", () => options.applyAvailablePetUpdates());
}
