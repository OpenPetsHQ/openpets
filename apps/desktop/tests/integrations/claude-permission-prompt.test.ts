import assert from "node:assert/strict";

import { ClaudePermissionPromptController, type ClaudePermissionPromptArbiter } from "../../src/integrations/claude-permission-prompt-controller.js";

const labels = {
  allow: "Allow", deny: "Deny", review: "Review in Claude", continueInClaude: "Continue in Claude",
  sendAnswer: "Send answer", nextQuestion: "Next", questionProgress: (current: number, total: number) => `${current} of ${total}`,
};
let shownText = "";
let shownOptions: Array<{ value: string; label: string }> = [];
let shownPlaceholder: string | undefined;
let submit: ((values: Record<string, string | number>) => void) | undefined;
const arbiter: ClaudePermissionPromptArbiter = {
  show: (_owner, bubble, callbacks) => {
    shownText = bubble.text ?? "";
    shownOptions = bubble.input?.options ?? [];
    shownPlaceholder = bubble.input?.placeholder;
    submit = callbacks.onSubmit;
    return { id: "prompt", update: async () => {}, dismiss: async () => {}, pin: async () => {}, unpin: async () => {} };
  },
  snapshot: () => ({ current: { token: "prompt" } }),
};
const result = new ClaudePermissionPromptController().present({
  toolName: "AskUserQuestion", summary: "Choose a framework", questions: [{
    id: "question-0", question: "Which framework?", options: [
      { id: "option-0-0", label: "React", description: "Component library" },
      { id: "option-0-1", label: "Vue", description: "Progressive framework" },
    ],
  }],
}, "fixer", arbiter, labels);
assert.match(shownText, /1\. React — Component library/);
assert.match(shownText, /2\. Vue — Progressive framework/);
assert.deepEqual(shownOptions.map((option) => option.value), ["option-0-0", "option-0-1"]);
assert.equal(shownPlaceholder, "—", "each question requires an explicit selection");
assert.ok(submit);
submit({ answer: "option-0-1" });
assert.deepEqual(await result, { answers: { "question-0": "option-0-1" } });

const multiple = new ClaudePermissionPromptController().present({
  toolName: "AskUserQuestion", summary: "Choose", questions: [
    { id: "question-0", question: "First?", options: [{ id: "option-0-0", label: "A" }] },
    { id: "question-1", question: "Second?", options: [{ id: "option-1-0", label: "B" }] },
  ],
}, "fixer", arbiter, labels);
assert.ok(submit);
submit({ answer: "option-0-0" });
submit({ answer: "option-0-0" });
submit({ answer: "option-1-0" });
assert.deepEqual(await multiple, { answers: { "question-0": "option-0-0", "question-1": "option-1-0" } });
