import type { ClaudePermissionQuestion, ClaudePermissionPromptResult, ClaudePermissionRequest } from "@open-pets/client";

import { claudePermissionBubbleOwnerId } from "./claude-permission-prompt-contract.js";
import type { PluginBubbleDescriptor, PluginBubbleDismissReason, PluginBubbleHostHandle } from "../plugins/plugin-sdk-bridge.js";

const promptDurationMs = 40_000;

export interface ClaudePermissionPromptLabels {
  readonly allow: string;
  readonly deny: string;
  readonly review: string;
  readonly continueInClaude: string;
  readonly sendAnswer: string;
  readonly nextQuestion: string;
  questionProgress(current: number, total: number): string;
}

export interface ClaudePermissionPromptArbiter {
  show(
    ownerId: string,
    bubble: PluginBubbleDescriptor,
    callbacks: {
      onAction(actionId: string): void;
      onSubmit(values: Record<string, string | number>): void;
      onDismiss(reason: PluginBubbleDismissReason): void;
    },
  ): PluginBubbleHostHandle;
  snapshot(): { readonly current: { readonly token: string } | null };
}

export class ClaudePermissionPromptController {
  readonly #activePetPrompts = new Set<string>();

  present(
    request: ClaudePermissionRequest,
    petId: string,
    arbiter: ClaudePermissionPromptArbiter,
    labels: ClaudePermissionPromptLabels,
  ): Promise<ClaudePermissionPromptResult> {
    if (this.#activePetPrompts.has(petId)) return Promise.resolve(null);
    this.#activePetPrompts.add(petId);

    return new Promise((resolve) => {
      let handle: PluginBubbleHostHandle | undefined;
      let questionIndex = 0;
      const answers: Record<string, string> = {};
      let settled = false;
      const questions = request.questions;

      const finish = (result: ClaudePermissionPromptResult) => {
        if (settled) return;
        settled = true;
        this.#activePetPrompts.delete(petId);
        resolve(result);
        void handle?.dismiss().catch(() => undefined);
      };

      const callbacks = {
        onAction: (actionId: string) => {
          if (actionId === "allow" && request.allowAvailable === true) finish("allow");
          else if (actionId === "deny") finish("deny");
          else if (actionId === "continue-in-claude") finish(null);
        },
        onSubmit: (values: Record<string, string | number>) => {
          const question = request.questions?.[questionIndex];
          const selectedOptionId = values.answer;
          if (typeof selectedOptionId === "string" && questions?.slice(0, questionIndex).some(
            (previous) => previous.options.some((option) => option.id === selectedOptionId),
          )) return;
          if (!question || typeof selectedOptionId !== "string" || !question.options.some((option) => option.id === selectedOptionId)) {
            finish(null);
            return;
          }

          answers[question.id] = selectedOptionId;
          questionIndex += 1;
          if (questions && questionIndex === questions.length) {
            finish({ answers });
            return;
          }

          const nextQuestion = questions?.[questionIndex];
          if (!questions || !nextQuestion || !handle) {
            finish(null);
            return;
          }
          void handle.update(createQuestionBubble(nextQuestion, questionIndex, questions.length, labels)).catch(() => finish(null));
        },
        onDismiss: () => finish(null),
      };

      const firstQuestion = questions?.[0];
      try {
        handle = arbiter.show(
          claudePermissionBubbleOwnerId(petId),
          firstQuestion
            ? createQuestionBubble(firstQuestion, 0, questions.length, labels)
            : createPermissionBubble(request, labels),
          callbacks,
        );
      } catch {
        finish(null);
        return;
      }

      if (arbiter.snapshot().current?.token !== handle.id) finish(null);
    });
  }
}

function createPermissionBubble(request: ClaudePermissionRequest, labels: ClaudePermissionPromptLabels): PluginBubbleDescriptor {
  return {
    text: `${request.toolName}: ${request.summary}\n${labels.review}`,
    tone: "warning",
    priority: "urgent",
    sticky: true,
    durationMs: promptDurationMs,
    actions: [
      { id: "continue-in-claude", label: labels.continueInClaude, style: "default", dismissesBubble: true },
      { id: "deny", label: labels.deny, style: "danger", dismissesBubble: true },
      ...(request.allowAvailable === true
        ? [{ id: "allow", label: labels.allow, style: "primary" as const, dismissesBubble: true }]
        : []),
    ],
  };
}

function createQuestionBubble(
  question: ClaudePermissionQuestion,
  index: number,
  count: number,
  labels: ClaudePermissionPromptLabels,
): PluginBubbleDescriptor {
  const explainOptions = question.options.some((option) => Boolean(option.description) || option.label.length > 60);
  const optionDetails = explainOptions
    ? question.options.map((option, optionIndex) => `${optionIndex + 1}. ${option.label}${option.description ? ` — ${option.description}` : ""}`).join("\n")
    : "";
  return {
    text: `${question.header ? `${question.header}\n` : ""}${question.question}${optionDetails ? `\n${optionDetails}` : ""}\n${labels.questionProgress(index + 1, count)}`,
    tone: "info",
    priority: "urgent",
    sticky: true,
    durationMs: promptDurationMs,
    input: {
      id: "answer",
      type: "select",
      placeholder: "—",
      options: question.options.map((option, optionIndex) => ({ value: option.id, label: explainOptions ? `${optionIndex + 1}. ${option.label}` : option.label })),
      submitLabel: index + 1 === count ? labels.sendAnswer : labels.nextQuestion,
    },
    actions: [
      { id: "continue-in-claude", label: labels.continueInClaude, style: "default", dismissesBubble: true },
    ],
  };
}
