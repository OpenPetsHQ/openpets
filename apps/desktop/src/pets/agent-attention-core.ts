import type { OpenPetsReaction } from "@open-pets/pet-format/reactions";

/**
 * What the coding agents on one pet currently want from the user.
 *
 * Reactions only announce changes, and an interrupted agent never says it
 * stopped, so silence has to end "working" on its own. A question never goes
 * stale: it stays until the agent moves on or the user has seen it.
 */
export type AgentAttentionState = "none" | "working" | "needs-user";

/** One question to the user; everyone who refers to it learns when it was seen. */
interface AgentQuestion {
  seen: boolean;
}

/** What the agents wanted at one moment, to go back to later. */
export interface AgentAttentionMoment {
  readonly state: AgentAttentionState;
  readonly changedAt: number;
  readonly question: Readonly<AgentQuestion> | null;
}

/** An agent that has been silent this long is no longer keeping the pet awake. */
export const agentWorkStaleMs = 10 * 60_000;
/** A user who is at the computer this long has had the chance to see the question. */
export const agentNeedSeenMs = 2 * 60_000;

/** Reactions agents send when a turn is over, whatever the outcome. */
export function isAgentTurnFinished(reaction: OpenPetsReaction): boolean {
  return reaction === "success" || reaction === "error" || reaction === "celebrating";
}

export function createAgentAttention(now: () => number = Date.now) {
  let state: AgentAttentionState = "none";
  let changedAt = 0;
  let userPresentSince: number | null = null;
  let question: AgentQuestion | null = null;

  function setState(next: AgentAttentionState): void {
    state = next;
    changedAt = now();
    userPresentSince = null;
  }

  function markQuestionSeen(): void {
    if (question) question.seen = true;
    question = null;
    setState("none");
  }

  return {
    note(reaction: OpenPetsReaction): void {
      if (reaction === "waiting") {
        // Possibly another agent's question, so seeing this one says nothing about the last.
        question = { seen: false };
        if (state !== "needs-user") setState("needs-user");
        return;
      }
      // A wave is a greeting, not news about the work.
      if (reaction === "waving") return;
      question = null;
      setState(reaction === "idle" || isAgentTurnFinished(reaction) ? "none" : "working");
    },
    /** The user looked: the question no longer needs announcing. */
    acknowledge(): void {
      if (state === "needs-user") markQuestionSeen();
    },
    capture: (): AgentAttentionMoment => ({ state, changedAt, question }),
    /** Goes back to an earlier moment. That is not news, so a question the user has seen since stays seen. */
    restore(moment: AgentAttentionMoment): void {
      const isSeen = moment.question?.seen === true;
      question = isSeen ? null : moment.question;
      state = isSeen ? "none" : moment.state;
      changedAt = moment.changedAt;
      userPresentSince = null;
    },
    /** Called regularly; ends a question the user has been sitting in front of. */
    noteUserPresence(present: boolean): void {
      if (state !== "needs-user" || !present) {
        userPresentSince = null;
        return;
      }
      userPresentSince ??= now();
      if (now() - userPresentSince >= agentNeedSeenMs) markQuestionSeen();
    },
    needsUser: (): boolean => state === "needs-user",
    /** Whether an agent is a reason to stay awake. */
    keepsAwake(): boolean {
      if (state === "needs-user") return true;
      return state === "working" && now() - changedAt < agentWorkStaleMs;
    },
  };
}
