import type {
  ControlCenterAiSetupSnapshot,
  ControlCenterInvokeResult,
  TypedControlCenterRegisterHandle,
} from "../ipc/control-center-ipc-contract.js";

export function installControlCenterAiSetupIpcHandlers(options: {
  readonly registerHandle: TypedControlCenterRegisterHandle;
  readonly getAiSetupSnapshot: () => Promise<ControlCenterAiSetupSnapshot> | ControlCenterAiSetupSnapshot;
  readonly getAiSetupPrompt: () => Promise<ControlCenterInvokeResult<"openpets:ai-setup-prompt">> | ControlCenterInvokeResult<"openpets:ai-setup-prompt">;
  readonly getAiSetupSkill: () => Promise<ControlCenterInvokeResult<"openpets:ai-setup-skill">> | ControlCenterInvokeResult<"openpets:ai-setup-skill">;
  readonly clearAgentProvisioningActivity: () => void;
}): void {
  options.registerHandle("openpets:ai-setup-snapshot", () => options.getAiSetupSnapshot());
  options.registerHandle("openpets:ai-setup-prompt", () => options.getAiSetupPrompt());
  options.registerHandle("openpets:ai-setup-skill", () => options.getAiSetupSkill());
  options.registerHandle("openpets:ai-setup-clear-activity", () => {
    options.clearAgentProvisioningActivity();
    return options.getAiSetupSnapshot();
  });
}
