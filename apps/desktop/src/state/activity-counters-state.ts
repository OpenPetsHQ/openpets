import { publishPluginAgentActivity } from "../plugins/plugin-events-source.js";
import type { OpenPetsActivityRecord, OpenPetsStateV1 } from "./app-state-types.js";
import { normalizeTimestamp } from "./state-normalization.js";
import { normalizeState } from "./state-persistence.js";
import {
  commitState,
  getAppStateSnapshot,
  getInitializedState,
  getInstalledAvailabilityChecked,
} from "./state-store.js";

/** Increment local activity counters, emit plugin agent-activity telemetry, and defer state flush. */
export function recordOpenPetsActivity(activity: OpenPetsActivityRecord, now: number = Date.now()): OpenPetsStateV1 {
  const state = getInitializedState();
  const companionId = activity.petId
    ? state.companions.companions.find((companion) => companion.petId === activity.petId)?.id
    : state.companions.primaryCompanionId;
  publishPluginAgentActivity({
    kind: activity.kind,
    reaction: activity.reaction,
    petId: companionId,
    surface: activity.surface ?? (activity.petId ? "agent" : "default"),
  });
  const current = state.activity;
  const reaction = activity.reaction;
  const petId = activity.petId;
  const nextState = normalizeState({
    ...state,
    activity: {
      messagesSent: current.messagesSent + (activity.kind === "say" ? 1 : 0),
      reactionsSent: current.reactionsSent + (reaction ? 1 : 0),
      reactionCounts: reaction
        ? { ...current.reactionCounts, [reaction]: (current.reactionCounts[reaction] ?? 0) + 1 }
        : current.reactionCounts,
      perPetActivityCounts: petId
        ? { ...current.perPetActivityCounts, [petId]: (current.perPetActivityCounts[petId] ?? 0) + 1 }
        : current.perPetActivityCounts,
      lastActivityAt: normalizeTimestamp(now) ?? Date.now(),
    },
  }, getInstalledAvailabilityChecked());

  commitState(nextState, { deferWrite: true });
  return getAppStateSnapshot();
}
