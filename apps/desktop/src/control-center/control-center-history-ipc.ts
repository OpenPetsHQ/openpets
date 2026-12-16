import type {
  ControlCenterArchivedMessage,
  TypedControlCenterRegisterHandle,
} from "../ipc/control-center-ipc-contract.js";

export function installControlCenterHistoryIpcHandlers(options: {
  readonly registerHandle: TypedControlCenterRegisterHandle;
  readonly getConversationHistory: () => readonly ControlCenterArchivedMessage[];
  readonly deleteConversationHistoryMessage: (id: unknown) => { readonly deleted: boolean };
  readonly clearConversationHistory: () => { readonly cleared: true };
}): void {
  // Archive management remains a host-owned Control Center capability. It is
  // intentionally not part of the companion chat bridge; Settings can own the
  // presentation in a later phase without giving the pet renderer authority.
  options.registerHandle("openpets:get-conversation-history", () => options.getConversationHistory());

  options.registerHandle("openpets:delete-conversation-history-message", (_event, id: unknown) => {
    return options.deleteConversationHistoryMessage(id);
  });

  options.registerHandle("openpets:clear-conversation-history", () => options.clearConversationHistory());
}
