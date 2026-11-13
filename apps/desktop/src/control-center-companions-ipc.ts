import { patchCompanion, type CompanionPatch, type CompanionSnapshot } from "./companion-state.js";
import { validatePetAssistantPersonalityPatch } from "./pet-assistant-personality.js";

type Event = { readonly sender: { readonly id: number } };
type Channel = "openpets:get-companions" | "openpets:set-primary-companion" | "openpets:update-companion" | "openpets:set-plugin-presenter";
type Handler = (event: Event, ...args: unknown[]) => CompanionSnapshot | Promise<CompanionSnapshot>;

export function installControlCenterCompanionsIpcHandlers(options: {
  readonly registerHandle: (channel: Channel, handler: Handler) => void;
  readonly authorizeSender: (event: Event) => void;
  readonly getCompanionSnapshot: () => CompanionSnapshot;
  readonly setPrimaryCompanion: (id: string) => Promise<CompanionSnapshot>;
  readonly updateCompanion: (id: string, patch: CompanionPatch) => CompanionSnapshot;
  readonly setPluginPresenter: (pluginId: string, id: string | null) => CompanionSnapshot;
  readonly afterMutation: () => void;
}): void {
  function refresh(snapshot: CompanionSnapshot): CompanionSnapshot {
    options.afterMutation();
    return snapshot;
  }

  options.registerHandle("openpets:get-companions", (event) => {
    options.authorizeSender(event);
    return options.getCompanionSnapshot();
  });
  options.registerHandle("openpets:set-primary-companion", async (event, id) => {
    options.authorizeSender(event);
    return refresh(await options.setPrimaryCompanion(requireId(id)));
  });
  options.registerHandle("openpets:update-companion", (event, id, value) => {
    options.authorizeSender(event);
    const companionId = requireId(id);
    const patch = parsePatch(value);
    // Use the canonical state validator for field values and companion existence.
    patchCompanion(options.getCompanionSnapshot(), companionId, patch);
    return refresh(options.updateCompanion(companionId, patch));
  });
  options.registerHandle("openpets:set-plugin-presenter", (event, pluginId, id) => {
    options.authorizeSender(event);
    return refresh(options.setPluginPresenter(requireId(pluginId), id === null ? null : requireId(id)));
  });
}

function requireId(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.trim() !== value) {
    throw new Error("Invalid id.");
  }
  return value;
}

function requireRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Invalid companion patch.");
  }
  return value as Record<string, unknown>;
}

function rejectUnsupportedFields(value: Record<string, unknown>, supported: readonly string[]): void {
  for (const key of Object.keys(value)) {
    if (!supported.includes(key) || value[key] === undefined) {
      throw new Error("Invalid companion patch field.");
    }
  }
}

function parsePatch(value: unknown): CompanionPatch {
  const record = requireRecord(value);
  rejectUnsupportedFields(record, ["displayName", "visible", "roamingEnabled", "position", "personality"]);
  if ("position" in record && record.position !== null) {
    const position = requireRecord(record.position);
    rejectUnsupportedFields(position, ["x", "y"]);
  }
  if ("personality" in record) {
    const personality = requireRecord(record.personality);
    rejectUnsupportedFields(personality, ["petName", "tone", "style", "ownerAddress", "responseLength"]);
    validatePetAssistantPersonalityPatch(personality);
  }
  return record as CompanionPatch;
}
