import type {
  ControlCenterApi,
  ControlCenterManagerCheckInHistoryPage,
  ControlCenterManagerCheckInSnapshot,
  ControlCenterTeamPetEntry,
  ControlCenterTeamPluginEntry,
  ControlCenterTeamsSnapshot,
} from "../../../ipc/control-center-ipc-contract.js";
import type { PetSpriteLayout } from "../pet-preview-state.js";

export type TeamPetEntry = ControlCenterTeamPetEntry;

/** How an installed team pet renders its card preview (Classic sprite or Motion preview). */
export type TeamPetVisual = {
  readonly preview?: string;
  readonly spritesheet?: string;
  readonly previewFormat?: "image" | "atlas";
  readonly previewWidth?: number;
  readonly previewHeight?: number;
  readonly spriteLayout?: PetSpriteLayout;
};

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

export type TeamsReturnTab = "overview" | "pets" | "plugins" | "check-ins";

export type TeamsViewProps = {
  readonly api: TeamsApi;
  readonly initialTab?: TeamsReturnTab;
  readonly tabSeq?: number;
  readonly onNavigate?: (route: TeamsNavigationRoute) => void;
  readonly onOpenPet?: (petId: string) => void;
};

export type PermissionTone = "red" | "orange" | "blue" | "slate";
