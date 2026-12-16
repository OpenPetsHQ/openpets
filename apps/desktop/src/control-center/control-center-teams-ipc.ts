type Event = { readonly sender: { readonly id: number } };
type Channel =
  | "openpets:teams-snapshot"
  | "openpets:teams-enroll"
  | "openpets:teams-sync"
  | "openpets:teams-approve-plugin-permissions"
  | "openpets:teams-set-plugin-enabled"
  | "openpets:teams-leave"
  | "openpets:manager-check-ins-snapshot"
  | "openpets:manager-check-ins-sync"
  | "openpets:manager-check-ins-history"
  | "openpets:manager-check-ins-set-device-paused"
  | "openpets:open-organizations-page";
type Handler = (event: Event, ...args: unknown[]) => unknown | Promise<unknown>;

export function isValidManagerCheckInHistoryCursor(value: unknown): boolean {
  return value === undefined
    || (typeof value === "string" && /^[A-Za-z0-9_-]{1,256}$/.test(value));
}

export function installControlCenterTeamsIpcHandlers(options: {
  registerHandle: (channel: Channel, handler: Handler) => void;
  authorizeSender: (event: Event) => void;
  getTeamsSnapshot: () => unknown;
  enrollTeam: (displayName: string) => Promise<unknown>;
  syncTeamsNow: () => Promise<unknown>;
  approveTeamPluginPermissions: (id: string, approvalToken: string) => Promise<unknown>;
  setTeamPluginEnabled: (id: string, enabled: boolean) => Promise<unknown>;
  leaveTeam: () => Promise<unknown>;
  getManagerCheckInsSnapshot: () => Promise<unknown> | unknown;
  syncManagerCheckInsNow: () => Promise<unknown>;
  getManagerCheckInsHistory: (cursor: string | undefined) => Promise<unknown>;
  setManagerCheckInsDevicePaused: (paused: boolean) => Promise<unknown>;
  openOrganizationsPage: () => Promise<void>;
}): void {
  options.registerHandle("openpets:teams-snapshot", (event) => {
    options.authorizeSender(event);
    return options.getTeamsSnapshot();
  });

  options.registerHandle("openpets:teams-enroll", async (event, displayName: unknown) => {
    options.authorizeSender(event);
    if (
      typeof displayName !== "string"
      || displayName.length > 120
      || displayName.trim().length === 0
    ) {
      throw new Error("Invalid Teams display name.");
    }
    const result = await options.enrollTeam(displayName.trim());
    await options.syncManagerCheckInsNow().catch(() => undefined);
    return result;
  });

  options.registerHandle("openpets:teams-sync", async (event) => {
    options.authorizeSender(event);
    return options.syncTeamsNow();
  });

  options.registerHandle("openpets:teams-approve-plugin-permissions", async (event, id: unknown, approvalToken: unknown) => {
    options.authorizeSender(event);
    if (
      typeof id !== "string"
      || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id)
      || typeof approvalToken !== "string"
      || !/^[A-Za-z0-9_-]{43}$/.test(approvalToken)
    ) {
      throw new Error("Invalid Team plugin approval request.");
    }
    return options.approveTeamPluginPermissions(id, approvalToken);
  });

  options.registerHandle("openpets:teams-set-plugin-enabled", async (event, id: unknown, enabled: unknown) => {
    options.authorizeSender(event);
    if (
      typeof id !== "string"
      || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id)
      || typeof enabled !== "boolean"
    ) {
      throw new Error("Invalid Team plugin enabled state request.");
    }
    return options.setTeamPluginEnabled(id, enabled);
  });

  options.registerHandle("openpets:teams-leave", async (event) => {
    options.authorizeSender(event);
    return options.leaveTeam();
  });

  options.registerHandle("openpets:manager-check-ins-snapshot", async (event) => {
    options.authorizeSender(event);
    return options.getManagerCheckInsSnapshot();
  });

  options.registerHandle("openpets:manager-check-ins-sync", async (event) => {
    options.authorizeSender(event);
    return options.syncManagerCheckInsNow();
  });

  options.registerHandle("openpets:manager-check-ins-history", async (event, cursor: unknown) => {
    options.authorizeSender(event);
    if (!isValidManagerCheckInHistoryCursor(cursor)) {
      throw new Error("Invalid manager check-in history cursor.");
    }
    return options.getManagerCheckInsHistory(cursor as string | undefined);
  });

  options.registerHandle("openpets:manager-check-ins-set-device-paused", async (event, paused: unknown) => {
    options.authorizeSender(event);
    if (typeof paused !== "boolean") {
      throw new Error("Invalid manager check-in pause request.");
    }
    return options.setManagerCheckInsDevicePaused(paused);
  });

  options.registerHandle("openpets:open-organizations-page", async (event) => {
    options.authorizeSender(event);
    await options.openOrganizationsPage();
  });
}
