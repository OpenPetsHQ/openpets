import { ClaudePermissionPromptController } from "../src/integrations/claude-permission-prompt-controller.js";
import { PetBubbleArbiter } from "../src/pets/plugin-bubble-arbiter.js";
import assert from "node:assert/strict";

import { errorResponse, parseIpcRequest, validateClaudePermissionRequest, validateReaction, validateSayMessage, validateInstallLocalKind, validateInstallLocalPath, validateMediaClickUrl, validateMediaDurationMs, validateMediaPath } from "../src/ipc/local-ipc-protocol.js";

const token = "test-token";
const valid = {
  id: "1",
  version: 1,
  token,
  method: "status",
  params: {},
};

parseIpcRequest(JSON.stringify(valid), token);
parseIpcRequest(JSON.stringify({ ...valid, method: "pets.list" }), token);
parseIpcRequest(JSON.stringify({ ...valid, method: "pets.install-local" }), token);
assert.throws(() => parseIpcRequest(JSON.stringify({ ...valid, token: "bad" }), token));
assert.throws(() => parseIpcRequest(JSON.stringify({ ...valid, version: 2 }), token));
assert.throws(() => parseIpcRequest(JSON.stringify({ ...valid, method: "pet.install" }), token));
parseIpcRequest(JSON.stringify({ ...valid, method: "claude.permissionRequest" }), token);
assert.throws(() => parseIpcRequest("not json", token));

validateReaction("testing");
validateReaction("waving");
assert.throws(() => validateReaction("bad"));

validateSayMessage("Working on it");
assert.equal(validateSayMessage("  Tests pass, let me know  "), "Tests pass, let me know");
assert.equal(validateSayMessage("Updated token handler in /src/auth.ts"), "Updated token handler in /src/auth.ts");
assert.equal(validateSayMessage("Preview at https://example.com"), "Preview at https://example.com");
for (const unsafe of [
  "",
  "   ",
  "a".repeat(141),
  "line one\nline two",
  "line one\rline two",
  "null\0byte",
]) {
  assert.throws(() => validateSayMessage(unsafe));
}

parseIpcRequest(JSON.stringify({ ...valid, method: "pet.showMedia" }), token);
validateMediaPath("/tmp/generation.png");
validateMediaPath("/tmp/generation.WEBP");
for (const badMediaPath of ["", "./relative.png", "/tmp/no-extension", "/tmp/script.js", "/tmp/movie.mp4", "\x00"]) {
  assert.throws(() => validateMediaPath(badMediaPath));
}
assert.equal(validateMediaDurationMs(undefined), undefined);
assert.equal(validateMediaDurationMs(8_000), 8_000);
for (const badDuration of [0, 999, 30_001, Number.NaN, "5000"]) {
  assert.throws(() => validateMediaDurationMs(badDuration));
}

assert.equal(validateMediaClickUrl(undefined), undefined);
validateMediaClickUrl("https://example.com/result?id=1");
validateMediaClickUrl("http://localhost:3000/preview");
validateMediaClickUrl("http://127.0.0.1:8080/status");
validateMediaClickUrl("http://[::1]:5173/app");
validateMediaClickUrl("myapp://focus-something");
for (const badClickUrl of [
  "",
  "not-a-url",
  "http://example.com",
  "http://localhost.evil.com",
  "http://192.168.1.1:3000",
  "file:///C:/secret.txt",
  "javascript:alert(1)",
  "data:text/html,x",
  "https://example.com/with space",
  "shell:startup",
  "search-ms:query=openpets",
]) {
  assert.throws(() => validateMediaClickUrl(badClickUrl));
}

validateInstallLocalPath("/tmp/my-pet.zip");
assert.throws(() => validateInstallLocalPath(""));
assert.throws(() => validateInstallLocalPath("./my-pet"));
assert.throws(() => validateInstallLocalPath("\x00"));
const safeClaudeRequest = {
  toolName: "Bash",
  summary: "Run pnpm test.",
  allowAvailable: true,
  leaseId: "lease-1",
};
assert.deepEqual(validateClaudePermissionRequest(safeClaudeRequest), safeClaudeRequest);
assert.equal(
  validateClaudePermissionRequest({
    toolName: "mcp__chrome-devtools__take_screenshot",
    summary: "Capture https://example.com/docs and /Users/alvin/app",
    allowAvailable: false,
  }).toolName,
  "mcp__chrome-devtools__take_screenshot",
);
assert.equal(
  validateClaudePermissionRequest({
    toolName: "mcp__brave-search__brave_web_search",
    summary: "Search for Bearer token docs",
  }).toolName,
  "mcp__brave-search__brave_web_search",
);
assert.throws(() => validateClaudePermissionRequest({ ...safeClaudeRequest, toolName: "a".repeat(129) }));
assert.throws(() => validateClaudePermissionRequest({ ...safeClaudeRequest, toolName: "   " }));
assert.throws(() => validateClaudePermissionRequest({ ...safeClaudeRequest, summary: "Run\ncommand" }));
assert.throws(() => validateClaudePermissionRequest({ ...safeClaudeRequest, allowAvailable: "yes" }));
assert.throws(() => validateClaudePermissionRequest({
  toolName: "Bash",
  summary: "Run a shell command; review it in Claude Code before allowing.",
  allowAvailable: true,
}));
assert.throws(() => validateClaudePermissionRequest({
  toolName: "mcp__chrome-devtools__take_screenshot",
  summary: "Run pnpm test.",
  allowAvailable: true,
}));
assert.throws(() => validateClaudePermissionRequest({ ...safeClaudeRequest, toolName: "Bash\nAllow" }));
assert.deepEqual(validateClaudePermissionRequest({
  toolName: "AskUserQuestion",
  summary: "Review the full request in Claude Code before allowing.",
  questions: [{
    id: "question-0",
    question: "Which framework? See https://example.com",
    header: "Framework",
    options: [
      { id: "option-0-0", label: "React", description: "Component library" },
      { id: "option-0-1", label: "Vue", description: "Progressive framework" },
    ],
  }],
}).questions?.[0]?.options.map((option) => option.label), ["React", "Vue"]);
assert.throws(() => validateClaudePermissionRequest({
  toolName: "AskUserQuestion",
  summary: "Review the full request in Claude Code before allowing.",
  questions: [{ id: "question-0", question: "Line one\nLine two", options: [{ id: "option-0-0", label: "A" }, { id: "option-0-1", label: "B" }] }],
}));

const promptLabels = {
  allow: "Allow",
  deny: "Deny",
  review: "Review the full request in Claude Code before allowing.",
  continueInClaude: "Answer in Claude Code",
  sendAnswer: "Send answer",
  nextQuestion: "Next question",
  questionProgress: (current: number, total: number) => `Question ${current} of ${total}`,
};
const promptController = new ClaudePermissionPromptController();
const promptArbiter = new PetBubbleArbiter({ present: () => undefined });
const allowPrompt = promptController.present({ toolName: "Bash", summary: "Run pnpm test.", allowAvailable: true }, "pet-allow", promptArbiter, promptLabels);
const allowBubble = promptArbiter.snapshot().current;
if (!allowBubble) throw new Error("Expected Claude permission prompt to be visible.");
assert.ok(allowBubble.bubble.actions?.some((action) => action.id === "allow"));
promptArbiter.handleAction(allowBubble.token, "allow");
assert.equal(await allowPrompt, "allow");

const denyPrompt = promptController.present({ toolName: "Write", summary: "Review the proposed file change in Claude Code before allowing." }, "pet-deny", promptArbiter, promptLabels);
const denyBubble = promptArbiter.snapshot().current;
if (!denyBubble) throw new Error("Expected Claude deny prompt to be visible.");
assert.ok(!denyBubble.bubble.actions?.some((action) => action.id === "allow"));
promptArbiter.handleAction(denyBubble.token, "deny");
assert.equal(await denyPrompt, "deny");

const handoffPrompt = promptController.present({ toolName: "Bash", summary: "Review the full command in Claude Code before allowing.", allowAvailable: false }, "pet-handoff", promptArbiter, promptLabels);
const handoffBubble = promptArbiter.snapshot().current;
if (!handoffBubble) throw new Error("Expected Claude review handoff to be visible.");
assert.ok(handoffBubble.bubble.actions?.some((action) => action.id === "continue-in-claude"));
assert.ok(!handoffBubble.bubble.actions?.some((action) => action.id === "allow"));
promptArbiter.handleAction(handoffBubble.token, "allow");
assert.equal(promptArbiter.snapshot().current?.token, handoffBubble.token, "a hidden Allow action cannot be injected");
promptArbiter.handleAction(handoffBubble.token, "continue-in-claude");
assert.equal(await handoffPrompt, null);

const dismissedPrompt = promptController.present({ toolName: "Bash", summary: "Run a shell command; review it in Claude Code before allowing." }, "pet-dismiss", promptArbiter, promptLabels);
const dismissedBubble = promptArbiter.snapshot().current;
if (!dismissedBubble) throw new Error("Expected Claude prompt to be visible before dismissal.");
promptArbiter.clearPlugin("claude-code-permission:pet-dismiss");
assert.equal(await dismissedPrompt, null);

const questionPrompt = promptController.present({
  toolName: "AskUserQuestion",
  summary: "Review the full request in Claude Code before allowing.",
  questions: [
    { id: "question-0", question: "Which framework?", options: [{ id: "option-0-0", label: "React" }, { id: "option-0-1", label: "Vue" }] },
    { id: "question-1", question: "Which package manager?", options: [{ id: "option-1-0", label: "pnpm" }, { id: "option-1-1", label: "npm" }] },
  ],
}, "pet-questions", promptArbiter, promptLabels);
const firstQuestionBubble = promptArbiter.snapshot().current;
if (!firstQuestionBubble) throw new Error("Expected first Claude question to be visible.");
promptArbiter.handleSubmit(firstQuestionBubble.token, { answer: "option-0-1" });
const secondQuestionBubble = promptArbiter.snapshot().current;
if (!secondQuestionBubble || !secondQuestionBubble.bubble.text?.includes("Which package manager?")) {
  throw new Error("Expected the pet to advance to the next Claude question.");
}
promptArbiter.handleSubmit(secondQuestionBubble.token, { answer: "option-1-0" });
assert.deepEqual(await questionPrompt, { answers: { "question-0": "option-0-1", "question-1": "option-1-0" } });
promptArbiter.dispose();

assert.throws(() => validateInstallLocalPath("a".repeat(2049)));
assert.equal(validateInstallLocalKind("zip"), "zip");
assert.equal(validateInstallLocalKind("folder"), "folder");
assert.throws(() => validateInstallLocalKind("file"));

const response = errorResponse("1", new Error("boom"));
if (response.ok || response.error?.code !== "internal_error") {
  throw new Error("Failed to create structured error response.");
}

console.log("Local IPC protocol validation passed.");
