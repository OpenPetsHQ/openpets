import type {
  ProviderControlCenterSnapshot,
  ProviderRole,
} from "../settings/providers/types.js";

export interface AssistantReadiness {
  /** Typing to the pet works. */
  readonly canChat: boolean;
  /** Nothing is connected yet, so setup starts from choosing a service. */
  readonly nothingConnected: boolean;
  /** What a spoken conversation still needs; empty when talking works. */
  readonly missingForTalk: readonly ProviderRole[];
}

const talkRoles: readonly ProviderRole[] = ["text", "stt", "tts"];

/**
 * A live OpenAI connection hears and speaks by itself. Any other model also
 * needs something to hear with and something to speak with.
 */
export function assistantReadiness(
  snapshot: Pick<ProviderControlCenterSnapshot, "profiles" | "statuses">,
): AssistantReadiness {
  const { statuses } = snapshot;
  const talksByItself = statuses.realtime.state === "ready";
  return {
    canChat: statuses.text.state === "ready",
    nothingConnected: snapshot.profiles.length === 0,
    missingForTalk: talksByItself
      ? []
      : talkRoles.filter((role) => statuses[role].state !== "ready"),
  };
}
