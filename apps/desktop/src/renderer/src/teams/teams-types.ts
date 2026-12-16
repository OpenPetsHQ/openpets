import type {
  ControlCenterApi,
  ControlCenterManagerCheckInHistoryPage,
  ControlCenterManagerCheckInSnapshot,
  ControlCenterTeamPetEntry,
  ControlCenterTeamPluginEntry,
  ControlCenterTeamsSnapshot,
} from "../../../ipc/control-center-ipc-contract.js";
export type TeamPetEntry = ControlCenterTeamPetEntry;

/** How an installed plugin presents itself: its translated name and icon. */
export type TeamPluginPresentation = {
  readonly name?: string;
  readonly iconDataUrl?: string;
};

export type TeamPluginEntry = ControlCenterTeamPluginEntry;

export type TeamsSnapshot = ControlCenterTeamsSnapshot;

export const managerCheckInFeelingCodes = [
  "good",
  "steady",
  "stretched",
  "struggling",
  "need_support",
] as const;

export type ManagerCheckInFeelingCode = (typeof managerCheckInFeelingCodes)[number];

export type ManagerCheckInSchedule = ControlCenterManagerCheckInSnapshot["schedules"][number];
export type ManagerCheckInRecurrence = ManagerCheckInSchedule["recurrence"];
export type ManagerCheckInSubmission = ControlCenterManagerCheckInSnapshot["submissions"][number];
export type ManagerCheckInScheduleSnapshot = ManagerCheckInSubmission["scheduleSnapshot"];
export type ManagerCheckInSnapshot = ControlCenterManagerCheckInSnapshot;
export type ManagerCheckInHistoryPage = ControlCenterManagerCheckInHistoryPage;

export type TeamsApi = Pick<
  ControlCenterApi,
  | "getTeamsSnapshot"
  | "getPetsState"
  | "getPluginsSnapshot"
  | "submitTeamsEnrollment"
  | "syncTeamsNow"
  | "leaveTeams"
  | "openOrganizationsPage"
  | "approveTeamPluginPermissions"
  | "setTeamPluginEnabled"
  | "onRouteChange"
  | "getManagerCheckInsSnapshot"
  | "syncManagerCheckIns"
  | "getManagerCheckInsHistory"
  | "setManagerCheckInDevicePaused"
  | "onManagerCheckInsRefresh"
>;

export type TeamsNavigationRoute =
  | "pets"
  | "settings"
  | "plugins"
  | "integrations"
  | "teams";

export type TeamsViewProps = {
  readonly api: TeamsApi;
  readonly onNavigate?: (route: TeamsNavigationRoute) => void;
};

export type PermissionTone = "red" | "orange" | "blue" | "slate";
