import type { UpdateStatus } from "./update-contract.js";

type Event = { readonly sender: { readonly id: number } };
type Channel =
  | "openpets:get-update-status"
  | "openpets:check-for-updates"
  | "openpets:open-update-release-page"
  | "openpets:open-update-release-notes"
  | "openpets:snooze-update"
  | "openpets:skip-update-version";
type Handler = (event: Event, ...args: unknown[]) => unknown | Promise<unknown>;

export function installControlCenterUpdatesIpcHandlers(options: {
  registerHandle: (channel: Channel, handler: Handler) => void;
  authorizeSender: (event: Event) => void;
  getStatus: () => UpdateStatus | Promise<UpdateStatus>;
  checkForUpdates: () => Promise<UpdateStatus>;
  openReleasePage: () => Promise<void>;
  openReleaseNotes: () => Promise<void>;
  snoozeUpdate: () => UpdateStatus;
  skipUpdateVersion: () => UpdateStatus;
}): void {
  options.registerHandle("openpets:get-update-status", (event) => {
    options.authorizeSender(event);
    return options.getStatus();
  });

  options.registerHandle("openpets:check-for-updates", async (event) => {
    options.authorizeSender(event);
    return options.checkForUpdates();
  });

  options.registerHandle("openpets:open-update-release-page", async (event) => {
    options.authorizeSender(event);
    await options.openReleasePage();
  });

  options.registerHandle("openpets:open-update-release-notes", async (event) => {
    options.authorizeSender(event);
    await options.openReleaseNotes();
  });

  options.registerHandle("openpets:snooze-update", (event) => {
    options.authorizeSender(event);
    return options.snoozeUpdate();
  });

  options.registerHandle("openpets:skip-update-version", (event) => {
    options.authorizeSender(event);
    return options.skipUpdateVersion();
  });
}
