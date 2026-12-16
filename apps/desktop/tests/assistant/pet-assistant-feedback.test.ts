import assert from "node:assert/strict";
import test from "node:test";
import type { CompanionStateHandle } from "@open-pets/plugin-sdk/companion";
import { createHostStateProjection, feedbackForAssistantEvent, feedbackForVoiceActivity, PetAssistantFeedbackReducer } from "../../src/assistant/pet-assistant-feedback.js";

test("voice and typed activities use truthful neutral semantic states", () => {
  assert.deepEqual(["listening", "thinking", "acting", "speaking"].map((activity) =>
    feedbackForVoiceActivity(activity as "listening" | "thinking" | "acting" | "speaking").companionState),
  ["listening", "processing", "processing", "speaking"]);
  assert.equal(feedbackForAssistantEvent({ type: "activity", sequence: 1, conversationId: "cat", turnId: "turn", activity: "responding" })?.companionState, "processing");
});

test("failure emits a finite error action while clearing active state without invented persistent emotions", () => {
  const events: string[] = [];
  const reducer = new PetAssistantFeedbackReducer({
    setActivity: state => events.push(`state:${state}`),
    performAction: action => events.push(`action:${action}`),
    showMessage: message => events.push(`message:${message}`),
  });
  reducer.applyAssistantEvent({ type: "activity", sequence: 1, conversationId: "cat", turnId: "one", activity: "thinking" });
  reducer.applyAssistantEvent({ type: "terminal", sequence: 2, result: { conversationId: "cat", turnId: "one", status: "failed", response: "Unavailable." } });
  reducer.applyAssistantEvent({ type: "terminal", sequence: 3, result: {
    conversationId: "cat", turnId: "two", status: "completed",
    toolOutcomes: [{ id: "a", name: "tool", result: { status: "rejected", reason: "missing", missingInformation: true } }],
  } });
  assert.deepEqual(events, ["state:processing", "state:null", "action:error", "message:Unavailable.", "state:null", "message:I need more information to finish that."]);
});

test("voice final text does not replace active playback state", () => {
  const events: string[] = [];
  const reducer = new PetAssistantFeedbackReducer({
    setActivity: state => events.push(`state:${state}`),
    showMessage: message => events.push(`message:${message}`),
  });
  reducer.applyVoiceEvent({ type: "snapshot", sequence: 1, snapshot: {
    status: "active", activity: "speaking", muted: false, conversationId: "cat", generation: 1,
    turnId: "voice", userTranscript: null, assistantTranscript: null, interruptionCount: 0, error: null,
  } });
  reducer.applyVoiceEvent({ type: "transcript", sequence: 2, turnId: "voice", speaker: "assistant", kind: "final", text: "Hello" });
  assert.deepEqual(events, ["state:speaking", "message:Hello"]);
});

test("late settled voice events cannot clear a newer typed operation", () => {
  const events: string[] = [];
  const reducer = new PetAssistantFeedbackReducer({
    setActivity: state => events.push(`state:${state}`),
    showMessage: message => events.push(`message:${message}`),
  });
  const snapshot = { status: "active" as const, activity: "speaking" as const, muted: false, conversationId: "cat", generation: 1,
    turnId: "voice", userTranscript: null, assistantTranscript: null, interruptionCount: 0, error: null };
  reducer.applyVoiceEvent({ type: "snapshot", sequence: 1, snapshot });
  reducer.applyVoiceEvent({ type: "turn-settled", sequence: 2, turnId: "voice", outcome: "cancelled" });
  reducer.applyAssistantEvent({ type: "activity", sequence: 3, conversationId: "cat", turnId: "new", activity: "acting" });
  reducer.applyVoiceEvent({ type: "snapshot", sequence: 4, snapshot });
  reducer.applyAssistantEvent({ type: "activity", sequence: 5, conversationId: "cat", turnId: "voice", activity: "thinking" });
  assert.deepEqual(events, ["state:speaking", "state:null", "state:processing"]);
});

test("late unsettled voice cancellation cannot clear a newer typed operation", () => {
  const states: string[] = [];
  const reducer = new PetAssistantFeedbackReducer({ setActivity: state => states.push(String(state)), showMessage: () => {} });
  reducer.applyVoiceEvent({ type: "snapshot", sequence: 1, snapshot: {
    status: "active", activity: "speaking", muted: false, conversationId: "cat", generation: 1,
    turnId: "voice", userTranscript: null, assistantTranscript: null, interruptionCount: 0, error: null,
  } });
  reducer.applyAssistantEvent({ type: "activity", sequence: 2, conversationId: "cat", turnId: "new", activity: "thinking" });
  reducer.applyVoiceEvent({ type: "turn-settled", sequence: 3, turnId: "voice", outcome: "cancelled" });
  assert.deepEqual(states, ["speaking", "processing"]);
});

test("late acquisition remains pinned and cannot release a newer presenter", async () => {
  const pending: Array<(handle: CompanionStateHandle) => void> = [];
  const released: string[] = [];
  let selected = "old";
  const calls: string[] = [];
  const projection = createHostStateProjection(() => {
    const captured = selected;
    return { presentation: {
      holdHostState: async (_owner, state) => {
        calls.push(`${captured}:${state}`);
        return new Promise<CompanionStateHandle>(resolve => pending.push(resolve));
      },
    } };
  }, error => { throw error; });
  const handle = (id: string): CompanionStateHandle => ({
    companionId: id, token: id, update: async () => {}, release: async () => { released.push(id); },
  });
  projection.setActivity("processing");
  selected = "new";
  projection.setActivity("speaking");
  pending[1](handle("new"));
  await Promise.resolve(); await Promise.resolve();
  pending[0](handle("old"));
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(calls, ["old:processing", "new:speaking"]);
  assert.deepEqual(released, ["old"]);
  projection.setActivity(null);
  await Promise.resolve();
  assert.deepEqual(released, ["old", "new"]);
});
