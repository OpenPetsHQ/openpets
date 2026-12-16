type Event = { readonly sender: { readonly id: number } };
type Channel =
  | "openpets:get-conversation-history"
  | "openpets:delete-conversation-history-message"
  | "openpets:clear-conversation-history";
type Handler = (event: Event, ...args: unknown[]) => unknown | Promise<unknown>;

export function installControlCenterHistoryIpcHandlers(options: {
  registerHandle: (channel: Channel, handler: Handler) => void;
  authorizeSender: (event: Event) => void;
  getConversationHistory: () => unknown;
  deleteConversationHistoryMessage: (id: unknown) => { deleted: boolean };
  clearConversationHistory: () => { cleared: true };
}): void {
  // Archive management remains a host-owned Control Center capability. It is
  // intentionally not part of the companion chat bridge; Settings can own the
  // presentation in a later phase without giving the pet renderer authority.
  options.registerHandle("openpets:get-conversation-history", (event) => {
    options.authorizeSender(event);
    return options.getConversationHistory();
  });

  options.registerHandle("openpets:delete-conversation-history-message", (event, id: unknown): { deleted: boolean } => {
    options.authorizeSender(event);
    return options.deleteConversationHistoryMessage(id);
  });

  options.registerHandle("openpets:clear-conversation-history", (event): { cleared: true } => {
    options.authorizeSender(event);
    return options.clearConversationHistory();
  });
}
