import type { ControlCenterApi, ControlCenterArchivedMessage } from "../../../../ipc/control-center-ipc-contract.js";

export type PetAssistantArchivedMessage = ControlCenterArchivedMessage;

export type ConversationArchiveSectionApi = Pick<
  ControlCenterApi,
  "getConversationHistory" | "deleteConversationHistoryMessage" | "clearConversationHistory"
>;

export type ConversationArchiveSectionProps = {
  /** The primary pet whose chats these are; labels its messages. */
  readonly petName?: string | null;
  readonly busy?: string;
  readonly setMessage?: (msg: string) => void;
  readonly setError?: (err: string) => void;
  readonly api?: ConversationArchiveSectionApi;
};
