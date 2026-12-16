type Event = { readonly sender: { readonly id: number } };
type Channel =
  | "openpets:ai-setup-snapshot"
  | "openpets:ai-setup-prompt"
  | "openpets:ai-setup-skill"
  | "openpets:ai-setup-clear-activity";
type Handler = (event: Event, ...args: unknown[]) => unknown | Promise<unknown>;

export function installControlCenterAiSetupIpcHandlers(options: {
  registerHandle: (channel: Channel, handler: Handler) => void;
  authorizeSender: (event: Event) => void;
  getAiSetupSnapshot: () => unknown;
  getAiSetupPrompt: () => unknown;
  getAiSetupSkill: () => unknown;
  clearAgentProvisioningActivity: () => void;
}): void {
  options.registerHandle("openpets:ai-setup-snapshot", (event) => {
    options.authorizeSender(event);
    return options.getAiSetupSnapshot();
  });

  options.registerHandle("openpets:ai-setup-prompt", (event) => {
    options.authorizeSender(event);
    return options.getAiSetupPrompt();
  });

  options.registerHandle("openpets:ai-setup-skill", (event) => {
    options.authorizeSender(event);
    return options.getAiSetupSkill();
  });

  options.registerHandle("openpets:ai-setup-clear-activity", (event) => {
    options.authorizeSender(event);
    options.clearAgentProvisioningActivity();
    return options.getAiSetupSnapshot();
  });
}
