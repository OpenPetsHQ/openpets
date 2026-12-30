import type { ControlCenterApi, ControlCenterArchivedMessage } from "../../../../ipc/control-center-ipc-contract.js";
import type { PetSpriteLayout } from "../../pet-preview-state.js";

export type PetAssistantArchivedMessage = ControlCenterArchivedMessage;

export type ConversationArchiveSectionApi = Pick<
  ControlCenterApi,
  "getConversationHistory" | "deleteConversationHistoryMessage" | "clearConversationHistory"
>;

export type ArchivePrimaryPetSummary = {
  readonly name: string;
  readonly preview?: string;
  readonly spritesheet?: string;
  readonly previewFormat?: "image" | "atlas";
  readonly previewWidth?: number;
  readonly previewHeight?: number;
  readonly spriteLayout?: PetSpriteLayout;
};

export type ConversationArchiveSectionProps = {
  /** The primary pet whose chats these are; labels its messages. */
  readonly petName?: string | null;
  readonly primaryPet?: ArchivePrimaryPetSummary | null;
  readonly brainReady?: boolean;
  readonly chatShortcut?: string;
  readonly chatButtonShown?: boolean;
  /** Opens the settings where the chat button and shortcut live. */
  readonly onOpenChatSettings?: () => void;
  readonly onSetupBrain?: () => void;
  readonly busy?: string;
  readonly setMessage?: (msg: string) => void;
  readonly setError?: (err: string) => void;
  readonly api?: ConversationArchiveSectionApi;
};
