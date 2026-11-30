export type PetAssistantArchivedMessage = {
  readonly id: string;
  readonly conversationId: "openpets-control-center-current";
  readonly turnId: string;
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly createdAt: number;
};

export type ConversationArchiveSectionApi = {
  getConversationHistory(): Promise<readonly PetAssistantArchivedMessage[]>;
  deleteConversationHistoryMessage(id: string): Promise<{ deleted: boolean }>;
  clearConversationHistory(): Promise<{ cleared: true }>;
};

export type ConversationArchiveSectionProps = {
  /** The primary pet whose chats these are; labels its messages. */
  readonly petName?: string | null;
  readonly busy?: string;
  readonly setMessage?: (msg: string) => void;
  readonly setError?: (err: string) => void;
  readonly api?: ConversationArchiveSectionApi;
};
