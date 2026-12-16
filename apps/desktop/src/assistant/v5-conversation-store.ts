import { join } from "node:path";
import {
  openLocalPetAssistantConversationArchive,
  type PetAssistantConversationArchive,
} from "./pet-assistant-archive.js";

const companionIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function companionConversationId(companionId: string): string {
  if (!companionIdPattern.test(companionId)) {
    throw new Error("Invalid companion identity for conversation archive.");
  }
  return `companion:${companionId}`;
}

export function companionConversationPath(rootPath: string, companionId: string): string {
  companionConversationId(companionId);
  return join(rootPath, "conversations", `${companionId}.json`);
}

export function createV5ConversationStore(options: {
  readonly rootPath: string;
  readonly onDiagnostic?: (message: string, fields?: Record<string, unknown>) => void;
}): {
  readonly getConversationId: (companionId: string) => string;
  readonly getArchive: (conversationId: string) => PetAssistantConversationArchive | undefined;
} {
  const archives = new Map<string, PetAssistantConversationArchive>();
  return {
    getConversationId: companionConversationId,
    getArchive(conversationId) {
      if (!conversationId.startsWith("companion:")) throw new Error("Invalid companion conversation identity.");
      const companionId = conversationId.slice("companion:".length);
      const archivePath = companionConversationPath(options.rootPath, companionId);
      const existing = archives.get(conversationId);
      if (existing) return existing;
      const archive = openLocalPetAssistantConversationArchive({
        archivePath,
        conversationId,
        onDiagnostic: options.onDiagnostic,
      });
      if (archive) archives.set(conversationId, archive);
      return archive;
    },
  };
}
