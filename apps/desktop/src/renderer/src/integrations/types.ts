import type {
  ControlCenterAgentSetupAction,
  ControlCenterAgentSetupCommandPaths,
  ControlCenterAgentSetupSnapshot,
  ControlCenterApi,
} from "../../../ipc/control-center-ipc-contract.js";

export type AgentSetupAction = ControlCenterAgentSetupAction;
export type AgentSetupPetOption = ControlCenterAgentSetupSnapshot["petOptions"][number];
export type ClaudeCodeStatus = ControlCenterAgentSetupSnapshot["status"];
export type ClaudeHookDoctorResult = ControlCenterAgentSetupSnapshot["hookStatus"];
export type ClaudeOpenPetsMemoryStatus = ControlCenterAgentSetupSnapshot["memoryStatus"];
export type OpenCodeSetupStatus = ControlCenterAgentSetupSnapshot["opencodeStatus"];
export type OpenCodeSetupPreview = ControlCenterAgentSetupSnapshot["opencodePreview"];
export type OpenClawPluginStatus = ControlCenterAgentSetupSnapshot["openclawStatus"];
export type OpenClawSetupState = OpenClawPluginStatus["state"];
export type OpenClawSetupPreview = ControlCenterAgentSetupSnapshot["openclawPreview"];
export type ZedSetupStatus = ControlCenterAgentSetupSnapshot["zedStatus"];
export type ZedSetupPreview = ControlCenterAgentSetupSnapshot["zedPreview"];
export type DevinSetupStatus = ControlCenterAgentSetupSnapshot["devinStatus"];
export type DevinHookTargetSetupStatus = DevinSetupStatus["hooks"]["cli"];
export type DevinSetupPreview = ControlCenterAgentSetupSnapshot["devinPreview"];
export type AgentSetupCommandPaths = ControlCenterAgentSetupCommandPaths;
export type AgentSetupActionResult = NonNullable<ControlCenterAgentSetupSnapshot["lastAction"]>;
export type AgentSetupSnapshot = ControlCenterAgentSetupSnapshot;

export type IntegrationsApi = Pick<
  ControlCenterApi,
  "getIntegrationsState" | "runIntegrationAction" | "updateIntegrationCommandPaths"
>;

export type IntegrationStatusTone = "green" | "yellow" | "red" | "blue" | "slate" | "orange";

export type PathFieldProps = {
  readonly label: string;
  readonly value: string;
  readonly placeholder: string;
  readonly onSave: (value: string) => void;
  readonly disabled?: boolean;
};

export type IntegrationIconProps = {
  readonly id: string;
};
