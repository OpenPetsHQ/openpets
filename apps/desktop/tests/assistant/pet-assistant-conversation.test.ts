import assert from "node:assert/strict";

import {
  MAX_CONVERSATION_ERROR_CHARS,
  MAX_CONVERSATION_MESSAGE_BYTES,
  MAX_CONVERSATION_ITEMS,
  PetAssistantConversationController,
  PetAssistantConversationProjection,
  validateConversationMessageInput,
  type PetAssistantNormalizedVoiceTranscriptEvent,
} from "../../src/assistant/pet-assistant-conversation.js";
import { PET_ASSISTANT_CONVERSATION_ID } from "../../src/assistant/pet-assistant-archive.js";
import { PetAssistantService } from "../../src/assistant/pet-assistant-service.js";
import { petAssistantToolName } from "../../src/assistant/pet-assistant-tools.js";
import type { PetAssistantCapabilityRuntime, PetAssistantGenerationHandle, PetAssistantTextModelResponse } from "../../src/assistant/pet-assistant-types.js";

const handle = { generation: 1 } as PetAssistantGenerationHandle;
const capability = { pluginId: "focus.buddy", capability: { id: "start", description: "Start focus", inputSchema: { type: "object" } }, handle };

function createService(responses: readonly PetAssistantTextModelResponse[], runtime: PetAssistantCapabilityRuntime = { snapshot: () => ({ capabilities: [] }), execute: async () => ({ ok: true, result: {} }) }): PetAssistantService {
  let index = 0;
  return new PetAssistantService({ generate: () => responses[index++] ?? { type: "text", text: "fallback" } }, runtime);
}

async function flush(): Promise<void> {
  for (let index = 0; index < 20; index += 1) await Promise.resolve();
}

// Typed turns use one stable conversation id and project only display-safe messages.
{
  const service = createService([{ type: "text", text: "Hello from the pet." }]);
  const controller = new PetAssistantConversationController(service, PET_ASSISTANT_CONVERSATION_ID);
  const result = await controller.sendTypedMessage("Hello");
  assert.equal(result.conversationId, PET_ASSISTANT_CONVERSATION_ID);
  assert.deepEqual(controller.getSnapshot().items, [
    { kind: "message", id: "message:turn-1:2", turnId: "turn-1", role: "user", source: "typed", text: "Hello" },
    { kind: "message", id: "message:turn-1:5", turnId: "turn-1", role: "assistant", source: "typed", text: "Hello from the pet." },
  ]);
  assert.equal(controller.getSnapshot().terminal?.status, "completed");
  controller.dispose();
  await service.stop();
}

// Capability activity uses the explicit label when provided and never leaks the structured result.
{
  const labeledCapability = {
    pluginId: "focus.buddy",
    capability: { id: "start", label: "Start focus session", description: "Start a focus session with optional duration.", inputSchema: { type: "object" } },
    handle,
  };
  const service = createService([
    { type: "tool-calls", toolCalls: [{ id: "focus-call", name: petAssistantToolName("focus.buddy", "start"), arguments: { minutes: 25 } }] },
    { type: "text", text: "Focus started." },
  ], {
    snapshot: () => ({ capabilities: [labeledCapability] }),
    execute: async () => ({ ok: true, result: { privatePluginPayload: "not projected" } }),
  });
  const controller = new PetAssistantConversationController(service, PET_ASSISTANT_CONVERSATION_ID);
  await controller.sendTypedMessage("Start focus.");
  const action = controller.getSnapshot().items.find((item) => item.kind === "action");
  assert.deepEqual(action, {
    kind: "action",
    id: "focus-call",
    turnId: "turn-1",
    toolName: petAssistantToolName("focus.buddy", "start"),
    label: "Start focus session",
    status: "completed",
  });
  assert.equal(JSON.stringify(controller.getSnapshot()).includes("privatePluginPayload"), false);
  controller.dispose();
  await service.stop();
}

// Actionable capability failure reasons cross the projection trimmed and bounded, with generic fallback only when empty.
{
  const service = createService([
    { type: "tool-calls", toolCalls: [
      { id: "reason-call", name: petAssistantToolName("focus.buddy", "start"), arguments: {} },
      { id: "empty-reason-call", name: petAssistantToolName("focus.buddy", "start"), arguments: { empty: true } },
    ] },
    { type: "text", text: "Done." },
  ], {
    snapshot: () => ({ capabilities: [capability] }),
    execute: async (_handle, input) => (input as { empty?: boolean }).empty
      ? { ok: false, error: { stage: "provider", code: "failure", message: "   " } }
      : { ok: false, error: { stage: "provider", code: "failure", message: "  Rate limit exceeded; try again in 30s.  " } },
  });
  const controller = new PetAssistantConversationController(service, PET_ASSISTANT_CONVERSATION_ID);
  await controller.sendTypedMessage("Try it.");
  const actions = controller.getSnapshot().items.filter((item) => item.kind === "action");
  assert.equal(actions[0]?.reason, "Rate limit exceeded; try again in 30s.");
  assert.equal(actions[1]?.reason, "Capability result was unavailable.");
  controller.dispose();
  await service.stop();
}

// Failed turns surface trimmed, bounded error reasons and fall back only when empty.
{
  const failingService = new PetAssistantService({ generate: async () => { throw new Error("  API key is invalid or expired.  "); } }, { snapshot: () => ({ capabilities: [] }), execute: async () => ({ ok: true, result: {} }) });
  const controller = new PetAssistantConversationController(failingService, PET_ASSISTANT_CONVERSATION_ID);
  const result = await controller.sendTypedMessage("Fail");
  assert.equal(result.status, "failed");
  assert.equal(result.error, "API key is invalid or expired.");
  assert.equal(controller.getSnapshot().terminal?.status, "failed");
  assert.equal(controller.getSnapshot().terminal?.error, "API key is invalid or expired.");
  controller.dispose();
  await failingService.stop();

  const longErrorService = new PetAssistantService({ generate: async () => { throw new Error("x".repeat(MAX_CONVERSATION_ERROR_CHARS + 100)); } }, { snapshot: () => ({ capabilities: [] }), execute: async () => ({ ok: true, result: {} }) });
  const longController = new PetAssistantConversationController(longErrorService, PET_ASSISTANT_CONVERSATION_ID);
  const longResult = await longController.sendTypedMessage("Fail long");
  assert.equal(longResult.status, "failed");
  assert.equal(longResult.error?.length, MAX_CONVERSATION_ERROR_CHARS);
  assert.ok(longResult.error?.endsWith("..."));
  longController.dispose();
  await longErrorService.stop();

  const projection = new PetAssistantConversationProjection(PET_ASSISTANT_CONVERSATION_ID);
  assert.equal(projection.applyAssistantEvent({
    type: "terminal",
    sequence: 1,
    result: { conversationId: PET_ASSISTANT_CONVERSATION_ID, turnId: "empty-err", status: "failed", error: "   " },
  }), true);
  assert.equal(projection.getSnapshot().terminal?.error, "Pet Assistant turn failed.");
  projection.dispose();
}

// The controller owns the typed-turn AbortController and preserves cancellation semantics.
{
  const service = new PetAssistantService({ generate: () => new Promise<PetAssistantTextModelResponse>(() => undefined) }, { snapshot: () => ({ capabilities: [] }), execute: async () => ({ ok: true, result: {} }) });
  const controller = new PetAssistantConversationController(service, PET_ASSISTANT_CONVERSATION_ID);
  const pending = controller.sendTypedMessage("Cancel me");
  await flush();
  assert.equal(controller.cancelTypedTurn(), true);
  assert.equal((await pending).status, "cancelled");
  assert.equal(controller.getSnapshot().terminal?.status, "cancelled");
  assert.equal(controller.cancelTypedTurn(), false);
  controller.dispose();
  await service.stop();
}

// Canonical and normalized voice ordering reject stale updates and retain one voice message.
{
  const projection = new PetAssistantConversationProjection(PET_ASSISTANT_CONVERSATION_ID);
  const voice = (sequence: number, status: "partial" | "final", text: string): PetAssistantNormalizedVoiceTranscriptEvent => ({
    type: "transcript", sequence, conversationId: PET_ASSISTANT_CONVERSATION_ID, turnId: "voice-turn", entryId: "voice-entry", speaker: "user", status, text,
  });
  assert.equal(projection.applyNormalizedVoiceTranscript(voice(1, "partial", "Set a timer")), true);
  assert.equal(projection.applyNormalizedVoiceTranscript(voice(1, "final", "Set a timer")), false);
  assert.equal(projection.applyNormalizedVoiceTranscript(voice(2, "final", "Set a timer for 25 minutes")), true);
  assert.equal(projection.getSnapshot().items.length, 1);
  const voiceItem = projection.getSnapshot().items[0];
  assert.equal(voiceItem?.kind === "message" ? voiceItem.partial : "not-message", undefined);
  assert.equal(projection.applyAssistantEvent({ type: "activity", sequence: 2, conversationId: PET_ASSISTANT_CONVERSATION_ID, turnId: "voice-turn", activity: "thinking" }), true);
  assert.equal(projection.applyAssistantEvent({ type: "activity", sequence: 1, conversationId: PET_ASSISTANT_CONVERSATION_ID, turnId: "voice-turn", activity: "failed" }), false);
  assert.equal(projection.getSnapshot().lastSequence, 2);
  projection.dispose();
}

// The canonical assistant transcript can arrive before the session adapter's
// normalized voice event; the shared projection must replace it, not duplicate it.
{
  const projection = new PetAssistantConversationProjection(PET_ASSISTANT_CONVERSATION_ID);
  assert.equal(projection.applyAssistantEvent({ type: "transcript", sequence: 1, conversationId: PET_ASSISTANT_CONVERSATION_ID, turnId: "voice-turn", message: { role: "assistant", content: "spoken answer" } }), true);
  assert.equal(projection.applyNormalizedVoiceTranscript({ type: "transcript", sequence: 3, conversationId: PET_ASSISTANT_CONVERSATION_ID, turnId: "voice-turn", entryId: "voice-answer", speaker: "assistant", status: "final", text: "spoken answer" }), true);
  assert.equal(projection.getSnapshot().items.length, 1);
  const item = projection.getSnapshot().items[0];
  assert.equal(item?.kind === "message" ? item.source : "", "voice");
  projection.dispose();
}

// Voice correlation never falls back to matching text from another turn.
{
  const projection = new PetAssistantConversationProjection(PET_ASSISTANT_CONVERSATION_ID);
  assert.equal(projection.applyNormalizedVoiceTranscript({ type: "transcript", sequence: 1, conversationId: PET_ASSISTANT_CONVERSATION_ID, turnId: "voice-turn-a", entryId: "entry-a", speaker: "user", status: "final", text: "same words" }), true);
  assert.equal(projection.applyAssistantEvent({ type: "transcript", sequence: 2, conversationId: PET_ASSISTANT_CONVERSATION_ID, turnId: "canonical-turn-b", message: { role: "user", content: "same words" } }), true);
  assert.equal(projection.getSnapshot().items.length, 2);
  projection.dispose();
}

// The host projection keeps a bounded current-session transcript.
{
  const projection = new PetAssistantConversationProjection(PET_ASSISTANT_CONVERSATION_ID);
  for (let sequence = 1; sequence <= MAX_CONVERSATION_ITEMS + 1; sequence += 1) {
    assert.equal(projection.applyAssistantEvent({ type: "transcript", sequence, conversationId: PET_ASSISTANT_CONVERSATION_ID, turnId: `turn-${sequence}`, message: { role: "user", content: `message-${sequence}` } }), true);
  }
  assert.equal(projection.getSnapshot().items.length, MAX_CONVERSATION_ITEMS);
  const oldest = projection.getSnapshot().items[0];
  assert.equal(oldest?.kind === "message" ? oldest.text : "", "message-2");
  projection.dispose();
}

// Cancelling a turn settles only that turn's outstanding capability actions as indeterminate.
{
  const projection = new PetAssistantConversationProjection(PET_ASSISTANT_CONVERSATION_ID);
  assert.equal(projection.applyAssistantEvent({ type: "lifecycle", sequence: 1, lifecycle: "opening", conversationId: PET_ASSISTANT_CONVERSATION_ID, turnId: "turn-1" }), true);
  assert.equal(projection.applyAssistantEvent({
    type: "transcript",
    sequence: 2,
    conversationId: PET_ASSISTANT_CONVERSATION_ID,
    turnId: "turn-1",
    message: { role: "assistant", toolCalls: [{ id: "call-1", name: "focus_start", arguments: {} }] },
  }), true);
  assert.equal(projection.applyAssistantEvent({ type: "activity", sequence: 3, conversationId: PET_ASSISTANT_CONVERSATION_ID, turnId: "turn-1", activity: "acting", toolName: "focus_start" }), true);
  assert.equal(projection.applyAssistantEvent({
    type: "transcript",
    sequence: 4,
    conversationId: PET_ASSISTANT_CONVERSATION_ID,
    turnId: "turn-2",
    message: { role: "assistant", toolCalls: [{ id: "call-2", name: "reminder_create", arguments: {} }] },
  }), true);
  assert.equal(projection.applyAssistantEvent({ type: "terminal", sequence: 5, result: { conversationId: PET_ASSISTANT_CONVERSATION_ID, turnId: "turn-1", status: "cancelled" } }), true);
  const actions = projection.getSnapshot().items.filter((item) => item.kind === "action");
  assert.equal(projection.getSnapshot().terminal?.status, "cancelled");
  assert.deepEqual(actions, [
    { kind: "action", id: "call-1", turnId: "turn-1", toolName: "focus_start", label: "Capability action", status: "indeterminate", reason: "Capability result was unavailable." },
    { kind: "action", id: "call-2", turnId: "turn-2", toolName: "reminder_create", label: "Capability action", status: "pending" },
  ]);
  assert.equal(actions.some((item) => item.kind === "action" && item.turnId === "turn-1" && (item.status === "pending" || item.status === "running")), false);
  projection.dispose();
}

// Duplicate tool names in one batch transition the exact executing call to running by toolCallId.
{
  const projection = new PetAssistantConversationProjection(PET_ASSISTANT_CONVERSATION_ID);
  assert.equal(projection.applyAssistantEvent({ type: "lifecycle", sequence: 1, lifecycle: "opening", conversationId: PET_ASSISTANT_CONVERSATION_ID, turnId: "turn-dup" }), true);
  assert.equal(projection.applyAssistantEvent({
    type: "transcript",
    sequence: 2,
    conversationId: PET_ASSISTANT_CONVERSATION_ID,
    turnId: "turn-dup",
    message: {
      role: "assistant",
      toolCalls: [
        { id: "call-a", name: "openpets_reminders_create", arguments: { message: "First" }, displayLabel: "Create reminder" },
        { id: "call-b", name: "openpets_reminders_create", arguments: { message: "Second" }, displayLabel: "Create reminder" },
      ],
    },
  }), true);
  assert.equal(projection.applyAssistantEvent({
    type: "activity",
    sequence: 3,
    conversationId: PET_ASSISTANT_CONVERSATION_ID,
    turnId: "turn-dup",
    activity: "acting",
    toolName: "openpets_reminders_create",
    toolCallId: "call-a",
  }), true);
  const actions = projection.getSnapshot().items.filter((item) => item.kind === "action");
  assert.deepEqual(actions.map((item) => ({ id: item.id, status: item.status })), [
    { id: "call-a", status: "running" },
    { id: "call-b", status: "pending" },
  ]);
  projection.dispose();
}

assert.throws(() => validateConversationMessageInput(""), /must not be empty/);
assert.throws(() => validateConversationMessageInput("x".repeat(MAX_CONVERSATION_MESSAGE_BYTES + 1)), /too large/);
console.log("pet-assistant-conversation tests passed.");
