import type { ClaudePermissionPromptResult, ClaudePermissionRequest } from "@open-pets/client";

import { acknowledgeAgentPetNeed, getAgentPetBubbleArbiter } from "../pets/agent-pet-controller.js";
import { getDefaultPetBubbleArbiter, getPrimaryCompanionCarrier, isDefaultPetVisible } from "../pets/companion-carriers.js";
import { t } from "../i18n/index.js";
import type { PetBubbleArbiter } from "../pets/plugin-bubble-arbiter.js";
import { ClaudePermissionPromptController } from "../integrations/claude-permission-prompt-controller.js";

const permissionPrompts = new ClaudePermissionPromptController();

interface PermissionPromptTarget {
  readonly petId: string;
  readonly kind: "default" | "explicit";
}

export async function presentClaudePermissionPrompt(
  request: ClaudePermissionRequest,
  target: PermissionPromptTarget,
): Promise<ClaudePermissionPromptResult> {
  const arbiter = getTargetArbiter(target);
  if (!arbiter) return null;

  const result = await permissionPrompts.present(request, target.petId, arbiter, {
    allow: t("integrations.claudePermission.allow"),
    deny: t("integrations.claudePermission.deny"),
    review: t("integrations.claudePermission.review"),
    continueInClaude: t("integrations.claudePermission.continueInClaude"),
    sendAnswer: t("integrations.claudePermission.sendAnswer"),
    nextQuestion: t("integrations.claudePermission.nextQuestion"),
    questionProgress: (current, total) => t("integrations.claudePermission.questionProgress", { current, total }),
  });
  // Null means the question went back to Claude, where it still needs an answer.
  if (result !== null) acknowledgeTarget(target);
  return result;
}

function acknowledgeTarget(target: PermissionPromptTarget): void {
  if (target.kind === "explicit") acknowledgeAgentPetNeed(target.petId);
  else getPrimaryCompanionCarrier()?.acknowledgeAgentNeed();
}

function getTargetArbiter(target: PermissionPromptTarget): PetBubbleArbiter | undefined {
  try {
    if (target.kind === "explicit") return getAgentPetBubbleArbiter(target.petId);
    return isDefaultPetVisible() ? getDefaultPetBubbleArbiter() : undefined;
  } catch {
    return undefined;
  }
}
