import type {
  ControlCenterManagerCheckInHistoryPage,
  ControlCenterManagerCheckInSnapshot,
  ControlCenterTeamsSnapshot,
  TypedControlCenterRegisterHandle,
} from "../ipc/control-center-ipc-contract.js";
import { isValidManagerCheckInCursor } from "../teams/manager-check-in-contract.js";
import {
  parseTeamAccessRequest,
  type TeamAccessRequest,
} from "../teams/team-access-request-contract.js";
import type { SiteRequestResult } from "../shared/site-request.js";

export function isValidManagerCheckInHistoryCursor(value: unknown): boolean {
  return value === undefined || isValidManagerCheckInCursor(value);
}

export function installControlCenterTeamsIpcHandlers(options: {
  readonly registerHandle: TypedControlCenterRegisterHandle;
  readonly getTeamsSnapshot: () => ControlCenterTeamsSnapshot;
  readonly enrollTeam: (displayName: string) => Promise<ControlCenterTeamsSnapshot>;
  readonly syncTeamsNow: () => Promise<ControlCenterTeamsSnapshot>;
  readonly approveTeamPluginPermissions: (id: string, approvalToken: string) => Promise<ControlCenterTeamsSnapshot>;
  readonly setTeamPluginEnabled: (id: string, enabled: boolean) => Promise<ControlCenterTeamsSnapshot>;
  readonly leaveTeam: () => Promise<ControlCenterTeamsSnapshot>;
  readonly getManagerCheckInsSnapshot: () => Promise<ControlCenterManagerCheckInSnapshot> | ControlCenterManagerCheckInSnapshot;
  readonly syncManagerCheckInsNow: () => Promise<ControlCenterManagerCheckInSnapshot>;
  readonly getManagerCheckInsHistory: (cursor: string | undefined) => Promise<ControlCenterManagerCheckInHistoryPage>;
  readonly setManagerCheckInsDevicePaused: (paused: boolean) => Promise<ControlCenterManagerCheckInSnapshot>;
  readonly requestTeamAccess: (request: TeamAccessRequest) => Promise<SiteRequestResult>;
  readonly openOrganizationsPage: () => Promise<void>;
}): void {
  options.registerHandle("openpets:teams-snapshot", () => options.getTeamsSnapshot());

  options.registerHandle("openpets:teams-enroll", async (_event, displayName: unknown) => {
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

  options.registerHandle("openpets:teams-sync", () => options.syncTeamsNow());

  options.registerHandle("openpets:teams-approve-plugin-permissions", async (_event, id: unknown, approvalToken: unknown) => {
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

  options.registerHandle("openpets:teams-set-plugin-enabled", async (_event, id: unknown, enabled: unknown) => {
    if (
      typeof id !== "string"
      || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id)
      || typeof enabled !== "boolean"
    ) {
      throw new Error("Invalid Team plugin enabled state request.");
    }
    return options.setTeamPluginEnabled(id, enabled);
  });

  options.registerHandle("openpets:teams-leave", () => options.leaveTeam());
  options.registerHandle("openpets:manager-check-ins-snapshot", () => options.getManagerCheckInsSnapshot());
  options.registerHandle("openpets:manager-check-ins-sync", () => options.syncManagerCheckInsNow());

  options.registerHandle("openpets:manager-check-ins-history", async (_event, cursor: unknown) => {
    if (!isValidManagerCheckInHistoryCursor(cursor)) {
      throw new Error("Invalid manager check-in history cursor.");
    }
    return options.getManagerCheckInsHistory(cursor as string | undefined);
  });

  options.registerHandle("openpets:manager-check-ins-set-device-paused", async (_event, paused: unknown) => {
    if (typeof paused !== "boolean") {
      throw new Error("Invalid manager check-in pause request.");
    }
    return options.setManagerCheckInsDevicePaused(paused);
  });

  options.registerHandle("openpets:teams-request-access", async (_event, rawRequest: unknown) => {
    const request = parseTeamAccessRequest(rawRequest);
    if (!request) return { ok: false, reason: "invalid" } as const;
    return options.requestTeamAccess(request);
  });

  options.registerHandle("openpets:open-organizations-page", async () => {
    await options.openOrganizationsPage();
  });
}
