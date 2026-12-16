import type { CompanionActionId, CompanionState, CompanionStateHandle } from "@open-pets/plugin-sdk/companion";
import type { PresentationOwnerToken } from "../pets/companion-presentation.js";
import { unresolvedCapabilityOutcomes } from "./pet-assistant-tools.js";
import type { PetAssistantEvent } from "./pet-assistant-types.js";
import type { VoiceAssistantSessionEvent } from "../voice/voice-assistant-session-contract.js";

export type PetAssistantFeedbackState = "listening" | "thinking" | "acting" | "speaking" | "missing-information" | "success" | "failure";

export type PetAssistantFeedback = {
  readonly state: PetAssistantFeedbackState;
  readonly companionState?: CompanionState;
  readonly message?: string;
};

export type PetAssistantFeedbackTarget = {
  setActivity(state: CompanionState | null): void;
  showMessage(message: string): void;
  performAction?(actionId: CompanionActionId): void;
  isChatExpanded?(): boolean;
};

export function feedbackForVoiceActivity(activity: "listening" | "thinking" | "acting" | "speaking"): PetAssistantFeedback {
  if (activity === "listening") return { state: "listening", companionState: "listening" };
  if (activity === "acting") return { state: "acting", companionState: "processing" };
  if (activity === "speaking") return { state: "speaking", companionState: "speaking" };
  return { state: "thinking", companionState: "processing" };
}

export function feedbackForAssistantEvent(event: PetAssistantEvent): PetAssistantFeedback | null {
  if (event.type === "activity") {
    if (event.activity === "thinking" || event.activity === "responding") return { state: "thinking", companionState: "processing" };
    if (event.activity === "acting") return { state: "acting", companionState: "processing" };
    if (event.activity === "failed") return null;
    return null;
  }
  if (event.type !== "terminal") return null;
  if (event.result.status === "cancelled") return null;
  if (event.result.status === "failed") return { state: "failure", message: event.result.response?.trim() ? event.result.response : "I couldn't complete that." };
  const unresolved = unresolvedCapabilityOutcomes(event.result.toolOutcomes ?? []);
  if (unresolved.some((outcome) => !(outcome.result.status === "rejected" && outcome.result.missingInformation === true))) {
    return { state: "failure", message: event.result.response?.trim() ? event.result.response : "I couldn't complete that." };
  }
  if (unresolved.length > 0) {
    return { state: "missing-information", message: event.result.response?.trim() ? event.result.response : "I need more information to finish that." };
  }
  const response = event.result.response?.trim();
  return { state: "success", ...(response ? { message: response } : {}) };
}

export function applyPetAssistantFeedback(
  target: PetAssistantFeedbackTarget,
  feedback: PetAssistantFeedback | null,
  options?: { isChatExpanded?: boolean; preserveActivity?: boolean },
): void {
  if (!feedback) return;
  const isChatOpen = options?.isChatExpanded ?? target.isChatExpanded?.() ?? false;
  if (feedback.state === "listening" || feedback.state === "thinking" || feedback.state === "acting" || feedback.state === "speaking") {
    target.setActivity(feedback.companionState ?? null);
    return;
  }
  if (!options?.preserveActivity) target.setActivity(null);
  if (feedback.state === "failure") target.performAction?.("error");
  if (!isChatOpen && feedback.message) target.showMessage(feedback.message);
}

/** Captures the presenter before acquisition and retires late handles by sequence. */
export function createHostStateProjection(
  resolveTarget: () => { readonly presentation: { holdHostState(owner: PresentationOwnerToken, state: CompanionState): Promise<CompanionStateHandle> } } | null,
  onError: (error: unknown) => void,
) {
  let sequence = 0;
  let current: CompanionStateHandle | null = null;
  const owner: PresentationOwnerToken = { pluginId: "openpets.host.conversation", generation: 1 };
  return {
    setActivity(state: CompanionState | null) {
      const generation = ++sequence;
      if (state === null) {
        const previous = current;
        current = null;
        if (previous) void previous.release().catch(onError);
        return;
      }
      try {
        const target = resolveTarget();
        if (!target) {
          const previous = current;
          current = null;
          if (previous) void previous.release().catch(onError);
          return;
        }
        void target.presentation.holdHostState(owner, state).then((handle) => {
          if (generation !== sequence) {
            void handle.release().catch(onError);
            return;
          }
          const previous = current;
          current = handle;
          if (previous) void previous.release().catch(onError);
        }, (error: unknown) => {
          if (generation === sequence) {
            const previous = current;
            current = null;
            if (previous) void previous.release().catch(onError);
          }
          onError(error);
        });
      } catch (error) {
        const previous = current;
        current = null;
        if (previous) void previous.release().catch(onError);
        onError(error);
      }
    },
  };
}

/** One host-owned reducer for typed canonical events and the active voice lane. */
export class PetAssistantFeedbackReducer {
  readonly #target: PetAssistantFeedbackTarget;
  readonly #isChatExpanded?: () => boolean;
  readonly #voiceTurns = new Set<string>();
  readonly #settledVoiceTurns = new Set<string>();
  readonly #voiceFeedbackShown = new Set<string>();
  readonly #pendingVoiceTerminal = new Map<string, PetAssistantFeedback | null>();
  readonly #voiceErrors = new Set<string>();
  readonly #settledTypedTurns = new Set<string>();
  #activeTypedTurn: string | null = null;
  static readonly #maxTrackedVoiceTurns = 64;

  constructor(target: PetAssistantFeedbackTarget, isChatExpanded?: () => boolean) {
    this.#target = target;
    this.#isChatExpanded = isChatExpanded;
  }

  #applyFeedback(feedback: PetAssistantFeedback | null, preserveActivity = false): void {
    const isChatOpen = this.#isChatExpanded?.() ?? this.#target.isChatExpanded?.() ?? false;
    applyPetAssistantFeedback(this.#target, feedback, { isChatExpanded: isChatOpen, preserveActivity });
  }

  applyAssistantEvent(event: PetAssistantEvent): void {
    if (event.type === "activity" && this.#voiceTurns.has(event.turnId)) {
      if (this.#settledVoiceTurns.has(event.turnId) || this.#activeTypedTurn) return;
      if (event.activity === "cancelled") this.#target.setActivity(null);
      else if (event.activity === "failed") this.#voiceErrors.add(event.turnId);
      else this.#applyFeedback(feedbackForAssistantEvent(event));
      return;
    }
    if (event.type === "terminal" && this.#voiceTurns.has(event.result.turnId)) {
      if (this.#settledVoiceTurns.has(event.result.turnId)) return;
      if (this.#voiceFeedbackShown.has(event.result.turnId)) {
        this.#pendingVoiceTerminal.delete(event.result.turnId);
        return;
      }
      this.#pendingVoiceTerminal.set(event.result.turnId, feedbackForAssistantEvent(event));
      return;
    }
    if (event.type === "activity") {
      if (this.#settledTypedTurns.has(event.turnId)) return;
      if (event.activity !== "cancelled" && event.activity !== "failed") this.#activeTypedTurn = event.turnId;
      else if (this.#activeTypedTurn && this.#activeTypedTurn !== event.turnId) return;
    }
    if (event.type === "terminal") {
      if (this.#settledTypedTurns.has(event.result.turnId)) return;
      this.#remember(this.#settledTypedTurns, event.result.turnId);
      if (this.#activeTypedTurn && this.#activeTypedTurn !== event.result.turnId) return;
      this.#activeTypedTurn = null;
    }
    if (event.type === "activity" && event.activity === "cancelled") {
      this.#target.setActivity(null);
      return;
    }
    if (event.type === "terminal" && event.result.status === "cancelled") {
      this.#target.setActivity(null);
      return;
    }
    this.#applyFeedback(feedbackForAssistantEvent(event));
  }

  applyVoiceEvent(event: VoiceAssistantSessionEvent): void {
    if (event.type === "snapshot") {
      const turnId = event.snapshot.turnId;
      if (this.#activeTypedTurn) return;
      if (turnId) {
        this.#remember(this.#voiceTurns, turnId);
        if (this.#settledVoiceTurns.has(turnId)) {
          return;
        }
      }
      if (event.snapshot.activity) this.#applyFeedback(feedbackForVoiceActivity(event.snapshot.activity));
      else this.#target.setActivity(null);
      return;
    }
    if (event.type === "transcript" && event.speaker === "assistant" && event.kind === "final" && !this.#activeTypedTurn && this.#voiceTurns.has(event.turnId) && !this.#settledVoiceTurns.has(event.turnId)) {
      const feedback = this.#pendingVoiceTerminal.get(event.turnId) ?? { state: "success" as const, message: event.text };
      this.#pendingVoiceTerminal.delete(event.turnId);
      this.#remember(this.#voiceFeedbackShown, event.turnId);
      this.#applyFeedback(feedback, true);
      return;
    }
    if (event.type === "turn-settled") {
      if (this.#settledVoiceTurns.has(event.turnId)) return;
      this.#remember(this.#settledVoiceTurns, event.turnId);
      const pending = this.#pendingVoiceTerminal.get(event.turnId);
      this.#pendingVoiceTerminal.delete(event.turnId);
      const hadVoiceError = this.#voiceErrors.delete(event.turnId);
      if (this.#activeTypedTurn) return;
      const failed = event.outcome === "failed" || hadVoiceError;
      if (event.outcome === "cancelled") {
        this.#target.setActivity(null);
      } else if (!this.#voiceFeedbackShown.has(event.turnId)) {
        this.#applyFeedback(failed ? { state: "failure", message: "I couldn't complete that." } : (pending ?? null));
      }
      return;
    }
    if (event.type === "ended" || event.type === "interrupted") {
      if (event.type === "ended") {
        for (const turnId of this.#voiceTurns) this.#remember(this.#settledVoiceTurns, turnId);
        this.#voiceFeedbackShown.clear();
        this.#pendingVoiceTerminal.clear();
        this.#voiceErrors.clear();
      }
      if (event.type === "interrupted" && event.turnId) {
        this.#pendingVoiceTerminal.delete(event.turnId);
        this.#voiceFeedbackShown.delete(event.turnId);
        this.#voiceErrors.delete(event.turnId);
        this.#remember(this.#settledVoiceTurns, event.turnId);
      }
      if (!this.#activeTypedTurn) this.#target.setActivity(null);
      return;
    }
    if (event.type === "error") {
      if (this.#activeTypedTurn) return;
      if (event.turnId && this.#voiceTurns.has(event.turnId)) {
        this.#voiceErrors.add(event.turnId);
        this.#target.setActivity(null);
        return;
      }
      this.#target.setActivity(null);
    }
  }

  clear(): void {
    this.#target.setActivity(null);
    this.#voiceTurns.clear();
    this.#settledVoiceTurns.clear();
    this.#voiceFeedbackShown.clear();
    this.#pendingVoiceTerminal.clear();
    this.#voiceErrors.clear();
    this.#settledTypedTurns.clear();
    this.#activeTypedTurn = null;
  }

  #remember(set: Set<string>, value: string): void {
    set.add(value);
    while (set.size > PetAssistantFeedbackReducer.#maxTrackedVoiceTurns) set.delete(set.values().next().value!);
  }
}
