import type { TypedControlCenterRegisterHandle } from "../ipc/control-center-ipc-contract.js";
import type {
  AgentSetupAction,
  AgentSetupCommandPaths,
  AgentSetupSnapshot,
} from "../integrations/agent-setup.js";

export type ControlCenterAgentSetupIpcDependencies = {
  readonly registerHandle: TypedControlCenterRegisterHandle;
  readonly getAgentSetupSnapshot: (
    selectedPetId?: unknown,
    commandModeInput?: unknown,
  ) => Promise<AgentSetupSnapshot>;
  readonly runAgentSetupAction: (
    action: AgentSetupAction,
    selectedPetId?: unknown,
    commandModeInput?: unknown,
  ) => Promise<AgentSetupSnapshot>;
  readonly updateAgentSetupCommandPaths: (patch: unknown) => AgentSetupCommandPaths;
};

const supportedAgentSetupActions: readonly AgentSetupAction[] = [
  "configure",
  "replace",
  "remove",
  "install-memory",
  "doctor-hooks",
  "install-hooks",
  "uninstall-hooks",
  "enable-interactive-permissions",
  "disable-interactive-permissions",
  "opencode-install",
  "opencode-remove",
  "openclaw-install",
  "openclaw-update",
  "openclaw-remove",
  "zed-install",
  "zed-replace",
  "zed-remove",
  "devin-install",
  "devin-replace",
  "devin-remove",
  "devin-install-hooks",
  "devin-remove-hooks",
  "test-reaction",
];

export function installControlCenterAgentSetupIpcHandlers({
  registerHandle,
  getAgentSetupSnapshot,
  runAgentSetupAction,
  updateAgentSetupCommandPaths,
}: ControlCenterAgentSetupIpcDependencies): void {
  registerHandle("openpets:agent-setup-snapshot", async (_event, selectedPetId: unknown, commandMode: unknown) => {
    return getAgentSetupSnapshot(selectedPetId, commandMode);
  });

  registerHandle("openpets:agent-setup-action", async (_event, action: unknown, selectedPetId: unknown, commandMode: unknown) => {
    if (!isSupportedAgentSetupAction(action)) {
      throw new Error("Invalid agent setup action.");
    }

    return runAgentSetupAction(action, selectedPetId, commandMode);
  });

  registerHandle("openpets:agent-setup-command-paths", (_event, patch: unknown) => {
    return updateAgentSetupCommandPaths(patch);
  });
}

function isSupportedAgentSetupAction(value: unknown): value is AgentSetupAction {
  return typeof value === "string" && supportedAgentSetupActions.includes(value as AgentSetupAction);
}
