import type { ClaudePermissionPromptResult, ClaudePermissionRequest } from "@open-pets/client";

import { getAgentPetBubbleArbiter } from "../pets/agent-pet-controller.js";
import { getDefaultPetBubbleArbiter, isDefaultPetVisible } from "../pets/companion-carriers.js";
import { t } from "../i18n/index.js";
import type { PetBubbleArbiter } from "../pets/plugin-bubble-arbiter.js";
import { ClaudePermissionPromptController } from "../integrations/claude-permission-prompt-controller.js";

const permissionPrompts = new ClaudePermissionPromptController();

export function presentClaudePermissionPrompt(
  request: ClaudePermissionRequest,
  target: { readonly petId: string; readonly kind: "default" | "explicit" },
): Promise<ClaudePermissionPromptResult> {
  const arbiter = getTargetArbiter(target);
  if (!arbiter) return Promise.resolve(null);

  return permissionPrompts.present(request, target.petId, arbiter, {
    allow: t("integrations.claudePermission.allow"),
    deny: t("integrations.claudePermission.deny"),
    review: t("integrations.claudePermission.review"),
    continueInClaude: t("integrations.claudePermission.continueInClaude"),
    sendAnswer: t("integrations.claudePermission.sendAnswer"),
    nextQuestion: t("integrations.claudePermission.nextQuestion"),
    questionProgress: (current, total) => t("integrations.claudePermission.questionProgress", { current, total }),
  });
}

function getTargetArbiter(target: { readonly petId: string; readonly kind: "default" | "explicit" }): PetBubbleArbiter | undefined {
  try {
    if (target.kind === "explicit") return getAgentPetBubbleArbiter(target.petId);
    return isDefaultPetVisible() ? getDefaultPetBubbleArbiter() : undefined;
  } catch {
    return undefined;
  }
}
