import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

import { addOpenPetsHooks, assertInstalledClaudeCliPath, claudeHookEvents, createOpenPetsHookCommand, createOpenPetsHookSettingsPreview, doctorClaudeHooks, findInstalledOpenPetsClaudeCli, getBundledClaudeCliPath, getClaudeInteractivePermissionRequestsEnabled, getLocalClaudeCliPath, installClaudeHooks, openPetsHookMarker, removeOpenPetsHooks, setClaudeInteractivePermissionRequests, uninstallClaudeHooks } from "./hook-settings.js";
import { hookSpeechPools } from "./hook-messages.js";
import { canAllowClaudePermissionRequest, formatClaudePermissionDecision, handleClaudeHookPayload, hasProjectLocalOpenPetsHook, mapClaudeHookEvent, summarizeClaudePermissionRequest, validateHookSpeech } from "./hooks.js";

assert.equal(mapClaudeHookEvent({ hook_event_name: "UserPromptSubmit" })?.reaction, "thinking");
assert.equal(mapClaudeHookEvent({ hook_event_name: "UserPromptSubmit" })?.speechCategory, undefined);
assert.equal(mapClaudeHookEvent({ hook_event_name: "PreToolUse", tool_name: "Write" })?.reaction, "editing");
assert.equal(mapClaudeHookEvent({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "pnpm test" } })?.reaction, "testing");
assert.equal(mapClaudeHookEvent({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "ls" } })?.reaction, undefined);
assert.equal(mapClaudeHookEvent({ hook_event_name: "PreToolUse", tool_name: "Read" })?.reaction, undefined);
assert.equal(mapClaudeHookEvent({ hook_event_name: "PermissionRequest" })?.speechCategory, "permission");
assert.equal(mapClaudeHookEvent({ hook_event_name: "PermissionRequest", tool_name: "Bash" })?.speechCategory, "permission");
assert.equal(mapClaudeHookEvent({ hook_event_name: "PermissionRequest", tool_name: "AskUserQuestion" })?.speechCategory, "question");
assert.equal(mapClaudeHookEvent({ hook_event_name: "PermissionRequest", tool_name: "AskUserQuestion" })?.reaction, "waiting");
assert.equal(mapClaudeHookEvent({ hook_event_name: "Notification" })?.reaction, undefined);
assert.equal(mapClaudeHookEvent({ hook_event_name: "Stop" })?.reaction, "success");
assert.equal(mapClaudeHookEvent({ hook_event_name: "Stop" })?.speechCategory, undefined);
assert.equal(mapClaudeHookEvent({ hook_event_name: "StopFailure" })?.reaction, "error");
assert.equal(mapClaudeHookEvent({ hook_event_name: "Unknown" })?.reaction, undefined);

const defaultHookPreview = createOpenPetsHookSettingsPreview();
const defaultHooks = asRecord(defaultHookPreview.hooks);
assert.deepEqual(defaultHooks.PermissionRequest, [{ hooks: [{ type: "command", command: createOpenPetsHookCommand(), timeout: 3, async: true, asyncRewake: false }] }]);
const interactiveHookPreview = createOpenPetsHookSettingsPreview("published", undefined, "node", undefined, true);
const interactiveHooks = asRecord(interactiveHookPreview.hooks);
assert.deepEqual(interactiveHooks.PermissionRequest, [{ hooks: [{ type: "command", command: `${createOpenPetsHookCommand()} --interactive-permissions`, timeout: 60, async: false, asyncRewake: false }] }]);
assert.deepEqual(interactiveHooks.UserPromptSubmit, defaultHooks.UserPromptSubmit);
assert.equal(getClaudeInteractivePermissionRequestsEnabled(defaultHookPreview), false);
assert.equal(getClaudeInteractivePermissionRequestsEnabled(interactiveHookPreview), true);

const commandSummary = summarizeClaudePermissionRequest("Bash", {
  command: "curl -H 'Authorization: Bearer secret-token-value' https://private.example/path?token=secret-value",
});
assert.match(commandSummary, /run a shell command/i);
assert.doesNotMatch(commandSummary, /secret-token-value|secret-value|private\.example/);
assert.equal(canAllowClaudePermissionRequest("Bash", { command: "pnpm test" }), true);
assert.equal(canAllowClaudePermissionRequest("Bash", { command: "pnpm test --filter desktop" }), false);
assert.equal(canAllowClaudePermissionRequest("Bash", { command: "pnpm test && git push" }), false);
assert.equal(canAllowClaudePermissionRequest("Bash", { command: "pnpm\n test" }), false);
assert.equal(canAllowClaudePermissionRequest("Bash", { command: "pnpm\u2028test" }), false);
assert.equal(canAllowClaudePermissionRequest("Bash", { command: "pnpm test", run_in_background: true }), false);
assert.equal(canAllowClaudePermissionRequest("Bash", { command: "pnpm test", dangerouslyDisableSandbox: true }), false);
assert.equal(canAllowClaudePermissionRequest("Write", { file_path: "safe.txt" }), false);
const writeSummary = summarizeClaudePermissionRequest("Write", { file_path: "C:\\Users\\me\\project\\private.txt", content: "private contents" });
assert.match(writeSummary, /review.*Claude Code/i);
assert.doesNotMatch(writeSummary, /private\.txt|private contents/);
assert.equal(formatClaudePermissionDecision("allow"), `${JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } })}\n`);
assert.equal(formatClaudePermissionDecision("deny"), `${JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny" } } })}\n`);
assert.equal(formatClaudePermissionDecision("allow", { command: "pnpm test" }), `${JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow", updatedInput: { command: "pnpm test" } } } })}\n`);

validateHookSpeech("Thinking it through");
assert.equal(validateHookSpeech("Tests pass, let me know"), "Tests pass, let me know");
for (const [category, messages] of Object.entries(hookSpeechPools) as Array<[string, readonly string[]]>) {
  for (const message of messages) {
    assert.match(message, /^[A-Z]/, `${category} hook speech must start with an uppercase letter: ${message}`);
    validateHookSpeech(message);
  }
}
for (const unsafe of ["", "   ", "a".repeat(141), "line\nbreak", "bad\0char"]) {
  assert.throws(() => validateHookSpeech(unsafe));
}

const calls: Array<{ readonly kind: string; readonly value: string; readonly leaseId?: string; readonly requestedPetId?: string }> = [];
const client = {
  hello: async () => ({}),
  status: async () => ({ ok: true, appRunning: true }),
  listPets: async () => ({ ok: true as const, pets: [], defaultPetId: "builtin" }),
  installPet: async () => { throw new Error("unused"); },
  installLocalPet: async () => { throw new Error("unused"); },
  acquireLease: async (options?: { readonly requestedPetId?: string }) => {
    calls.push({ kind: "lease", value: "acquire", requestedPetId: options?.requestedPetId });
    return { leaseId: "lease-fixer", requestedPetId: options?.requestedPetId, targetKind: "explicit" as const, actualTargetPetId: options?.requestedPetId ?? "builtin", actualTargetPetName: "Fixer", usingDefaultPet: false, expiresAt: Date.now() + 15_000, leaseActive: true };
  },
  heartbeatLease: async () => { throw new Error("unused"); },
  releaseLease: async () => { throw new Error("unused"); },
  react: async (reaction: string, options?: { readonly leaseId?: string }) => { calls.push({ kind: "react", value: reaction, leaseId: options?.leaseId }); },
  say: async (message: string, options?: { readonly leaseId?: string }) => { calls.push({ kind: "say", value: message, leaseId: options?.leaseId }); },
  showMedia: async () => ({ ok: true, shown: true }),
};
const dir = mkdtempSync(join(tmpdir(), "openpets-hooks-"));
try {
const permissionCalls: Array<{ readonly toolName: string; readonly summary: string; readonly allowAvailable?: boolean }> = [];
const permissionClient = {
  ...client,
  requestClaudePermission: async (request: { readonly toolName: string; readonly summary: string; readonly allowAvailable?: boolean }) => {
    permissionCalls.push({ toolName: request.toolName, summary: request.summary, allowAvailable: request.allowAvailable });
    return "allow" as const;
  },
};
const permissionResult = await handleClaudeHookPayload(JSON.stringify({ hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "pnpm test" } }), { client: permissionClient, interactivePermissionRequests: true, throttlePath: join(dir, "permission-throttle.json"), now: () => 100_000, random: () => 0 });
assert.equal(permissionResult?.permissionDecision, "allow");
assert.deepEqual(permissionCalls, [{ toolName: "Bash", summary: "Run pnpm test.", allowAvailable: true }]);
const mcpPermissionCalls: Array<{ readonly toolName: string; readonly summary: string; readonly allowAvailable?: boolean }> = [];
const mcpToolResult = await handleClaudeHookPayload(
  JSON.stringify({ hook_event_name: "PermissionRequest", tool_name: "mcp__chrome-devtools__take_screenshot", tool_input: {} }),
  {
    client: {
      ...permissionClient,
      requestClaudePermission: async (request) => {
        mcpPermissionCalls.push({ toolName: request.toolName, summary: request.summary, allowAvailable: request.allowAvailable });
        return "deny" as const;
      },
    },
    interactivePermissionRequests: true,
    throttlePath: join(dir, "permission-mcp-throttle.json"),
    now: () => 100_000,
    random: () => 0,
  },
);
assert.equal(mcpToolResult?.permissionDecision, "deny");
assert.deepEqual(mcpPermissionCalls, [{
  toolName: "mcp__chrome-devtools__take_screenshot",
  summary: "Review the full request in Claude Code before allowing.",
  allowAvailable: false,
}]);
const hiddenCommandResult = await handleClaudeHookPayload(JSON.stringify({ hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "pnpm test && git push https://private.example" } }), { client: permissionClient, interactivePermissionRequests: true, throttlePath: join(dir, "permission-hidden-command-throttle.json"), now: () => 100_000, random: () => 0 });
assert.equal(hiddenCommandResult?.permissionDecision, undefined, "an incomplete summary cannot approve the hidden command");
assert.deepEqual(permissionCalls.at(-1), {
  toolName: "Bash",
  summary: "Run a shell command; review it in Claude Code before allowing.",
  allowAvailable: false,
});
const noOptInClient = { ...permissionClient, requestClaudePermission: async () => { throw new Error("permission hook must stay disabled by default"); } };
const noOptInResult = await handleClaudeHookPayload(JSON.stringify({ hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "pnpm test" } }), { client: noOptInClient, throttlePath: join(dir, "permission-default-throttle.json"), now: () => 100_000, random: () => 0 });
assert.equal(noOptInResult?.permissionDecision, undefined);
const beforeQuestionPermission = permissionCalls.length;
const questionResult = await handleClaudeHookPayload(JSON.stringify({ hook_event_name: "PermissionRequest", tool_name: "AskUserQuestion", tool_input: { questions: [{ question: "Choose?", options: ["A", "B"] }] } }), { client: permissionClient, interactivePermissionRequests: true, throttlePath: join(dir, "permission-question-throttle.json"), now: () => 100_000, random: () => 0 });
assert.equal(questionResult?.permissionDecision, undefined);
assert.equal(permissionCalls.length, beforeQuestionPermission);
const askUserInput = {
  questions: [{ question: "Which framework?", header: "Framework", options: [{ label: "React", description: "Component library" }, { label: "Vue", description: "Progressive framework" }], multiSelect: false }],
};
const questionAnswerClient = {
  ...permissionClient,
  requestClaudePermission: async (request: { readonly toolName: string; readonly summary: string; readonly questions?: readonly { readonly id: string; readonly question: string }[] }) => {
    assert.equal(request.toolName, "AskUserQuestion");
    assert.equal(request.questions?.[0]?.question, "Which framework?");
    return { answers: { "question-0": "option-0-1" } };
  },
};
const questionAnswer = await handleClaudeHookPayload(JSON.stringify({ hook_event_name: "PermissionRequest", tool_name: "AskUserQuestion", tool_input: askUserInput }), { client: questionAnswerClient, interactivePermissionRequests: true, throttlePath: join(dir, "permission-question-answer-throttle.json"), now: () => 100_000, random: () => 0 });
assert.equal(questionAnswer?.permissionDecision, "allow");
assert.deepEqual(questionAnswer?.updatedInput, { ...askUserInput, answers: { "Which framework?": "Vue" } });
for (const questions of [
  [{ question: "Choose a link", options: [{ label: "https://example.org/a" }, { label: "https://example.org/b" }] }],
  [{ question: "Same question", options: [{ label: "A" }, { label: "B" }] }, { question: "Same question", options: [{ label: "C" }, { label: "D" }] }],
]) {
  let requested = false;
  const result = await handleClaudeHookPayload(JSON.stringify({ hook_event_name: "PermissionRequest", tool_name: "AskUserQuestion", tool_input: { questions } }), {
    client: { ...permissionClient, requestClaudePermission: async () => { requested = true; return null; } },
    interactivePermissionRequests: true,
  });
  assert.equal(requested, false, "ambiguous questions must use Claude's native prompt");
  assert.equal(result?.permissionDecision, undefined);
}
const decliningPermissionClient = { ...permissionClient, requestClaudePermission: async () => "deny" as const };
const denyResult = await handleClaudeHookPayload(JSON.stringify({ hook_event_name: "PermissionRequest", tool_name: "Write", tool_input: { file_path: "private.txt" } }), { client: decliningPermissionClient, interactivePermissionRequests: true, throttlePath: join(dir, "permission-deny-throttle.json"), now: () => 100_000, random: () => 0 });
assert.equal(denyResult?.permissionDecision, "deny");
const fallbackPermissionClient = { ...permissionClient, requestClaudePermission: async () => null };
const fallbackResult = await handleClaudeHookPayload(JSON.stringify({ hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "pnpm test" } }), { client: fallbackPermissionClient, interactivePermissionRequests: true, throttlePath: join(dir, "permission-fallback-throttle.json"), now: () => 100_000, random: () => 0 });
assert.equal(fallbackResult?.permissionDecision, undefined);
const unavailableExplicitPetClient = {
  ...permissionClient,
  acquireLease: async () => { throw new Error("selected pet is not available"); },
  requestClaudePermission: async () => { throw new Error("must not ask the default pet to decide"); },
};
const unavailableExplicitPetResult = await handleClaudeHookPayload(
  JSON.stringify({ hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "pnpm test" } }),
  { client: unavailableExplicitPetClient, configuredPetId: "fixer", interactivePermissionRequests: true, throttlePath: join(dir, "permission-unavailable-pet-throttle.json"), now: () => 100_000, random: () => 0 },
);
assert.equal(unavailableExplicitPetResult?.permissionDecision, undefined, "an unavailable selected pet leaves Claude's native prompt in place");

const leaseEvents: string[] = [];
const leasedClient = {
  ...permissionClient,
  releaseLease: async (id: string) => { leaseEvents.push(`release:${id}`); return { released: true }; },
  heartbeatLease: async (id: string) => { leaseEvents.push(`heartbeat:${id}`); return { leaseId: id, expiresAt: Date.now() + 15_000 }; },
  requestClaudePermission: async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 30));
    return "allow" as const;
  },
};
const permissionPayload = JSON.stringify({ hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "pnpm test" } });
const leaseOptions = { configuredPetId: "fixer", interactivePermissionRequests: true, leaseHeartbeatIntervalMs: 5 };
let fallbackAsked = false;
const fallbackLeaseClient = {
  ...leasedClient,
  acquireLease: async () => ({ leaseId: "fallback", requestedPetId: "fixer", targetKind: "default" as const, actualTargetPetId: "builtin", actualTargetPetName: "Default", usingDefaultPet: true, fallbackReason: "pet_broken", expiresAt: Date.now() + 15_000, leaseActive: true }),
  requestClaudePermission: async () => { fallbackAsked = true; return "allow" as const; },
};
assert.equal((await handleClaudeHookPayload(permissionPayload, { ...leaseOptions, client: fallbackLeaseClient }))?.permissionDecision, undefined);
assert.equal(fallbackAsked, false, "a fallback pet must never be asked");
assert.deepEqual(leaseEvents, ["release:fallback"]);
leaseEvents.length = 0;
assert.equal((await handleClaudeHookPayload(permissionPayload, { ...leaseOptions, client: leasedClient }))?.permissionDecision, "allow");
assert.ok(leaseEvents.some((event) => event === "heartbeat:lease-fixer"));
assert.equal(leaseEvents.at(-1), "release:lease-fixer");
leaseEvents.length = 0;
const lostLeaseClient = {
  ...leasedClient,
  heartbeatLease: async () => { throw new Error("lease expired"); },
  requestClaudePermission: async () => new Promise<never>(() => {}),
};
assert.equal((await handleClaudeHookPayload(permissionPayload, { ...leaseOptions, client: lostLeaseClient }))?.permissionDecision, undefined);
assert.deepEqual(leaseEvents, ["release:lease-fixer"]);

let longQuestionRequested = false;
const longQuestionClient = { ...permissionClient, requestClaudePermission: async () => { longQuestionRequested = true; return null; } };
await handleClaudeHookPayload(JSON.stringify({ hook_event_name: "PermissionRequest", tool_name: "AskUserQuestion", tool_input: {
  questions: [{ question: "Q".repeat(301), options: [{ label: "Yes" }, { label: "No" }] }],
} }), { client: longQuestionClient, interactivePermissionRequests: true });
assert.equal(longQuestionRequested, false, "questions exceeding the display limit must use Claude's native prompt");

let optionalFieldsQuestion: { readonly header?: string; readonly options: readonly { readonly description?: string }[] } | undefined;
const optionalFieldsClient = {
  ...permissionClient,
  requestClaudePermission: async (request: { readonly questions?: readonly { readonly header?: string; readonly options: readonly { readonly description?: string }[] }[] }) => {
    optionalFieldsQuestion = request.questions?.[0];
    return { answers: { "question-0": "option-0-0" } };
  },
};
const blankOptionalResult = await handleClaudeHookPayload(JSON.stringify({
  hook_event_name: "PermissionRequest",
  tool_name: "AskUserQuestion",
  tool_input: {
    questions: [{ question: "Continue?", header: "   ", options: [{ label: "Yes", description: "" }, { label: "No", description: "  " }] }],
  },
}), { client: optionalFieldsClient, interactivePermissionRequests: true });
assert.equal(blankOptionalResult?.permissionDecision, "allow");
assert.equal(optionalFieldsQuestion?.header, undefined, "blank headers should be omitted instead of failing validation");
assert.equal(optionalFieldsQuestion?.options[0]?.description, undefined, "blank option descriptions should be omitted");
assert.equal(optionalFieldsQuestion?.options[1]?.description, undefined, "whitespace-only option descriptions should be omitted");

const interactiveSessionThrottle = join(dir, "interactive-session-throttle.json");
const interactiveSessionCalls: string[] = [];
const interactiveSessionClient = {
  ...permissionClient,
  react: async (reaction: string) => { interactiveSessionCalls.push(reaction); },
  requestClaudePermission: async () => null,
};
await handleClaudeHookPayload(
  JSON.stringify({ hook_event_name: "PermissionRequest", session_id: "sess-interactive", tool_name: "Bash", tool_input: { command: "pnpm test" } }),
  { client: interactiveSessionClient, interactivePermissionRequests: true, throttlePath: interactiveSessionThrottle, now: () => 200_000 },
);
await handleClaudeHookPayload(
  JSON.stringify({ hook_event_name: "Stop", session_id: "sess-sibling" }),
  { client: interactiveSessionClient, throttlePath: interactiveSessionThrottle, now: () => 201_000 },
);
assert.deepEqual(interactiveSessionCalls, [], "interactive PermissionRequest must keep session activity recorded so sibling Stop does not celebrate");

const claudeSettingsPath = join(dir, "claude-settings.json");
writeFileSync(claudeSettingsPath, JSON.stringify({ hooks: { PermissionRequest: [{ hooks: [{ type: "command", command: "echo keep" }] }] }, custom: { keep: true } }), "utf8");
const enabledWrite = setClaudeInteractivePermissionRequests(true, claudeSettingsPath);
assert.equal(enabledWrite.interactivePermissionRequestsEnabled, true);
assert.deepEqual(JSON.parse(readFileSync(claudeSettingsPath, "utf8")).custom, { keep: true });
assert.equal(getClaudeInteractivePermissionRequestsEnabled(JSON.parse(readFileSync(claudeSettingsPath, "utf8"))), true);
const disabledWrite = setClaudeInteractivePermissionRequests(false, claudeSettingsPath);
assert.equal(disabledWrite.interactivePermissionRequestsEnabled, false);
assert.equal(getClaudeInteractivePermissionRequestsEnabled(JSON.parse(readFileSync(claudeSettingsPath, "utf8"))), false);

const cliSettingsPath = join(dir, "cli-settings.json");
const hookCliPath = fileURLToPath(new URL("./cli.js", import.meta.url));
const cliArgs = [hookCliPath, "install-hooks", "--settings", cliSettingsPath, "--prefer-npx"];
assert.equal(spawnSync(process.execPath, [...cliArgs, "--interactive-permissions"], { encoding: "utf8" }).status, 0);
assert.equal(getClaudeInteractivePermissionRequestsEnabled(JSON.parse(readFileSync(cliSettingsPath, "utf8"))), true);
assert.equal(spawnSync(process.execPath, cliArgs, { encoding: "utf8" }).status, 0);
assert.equal(getClaudeInteractivePermissionRequestsEnabled(JSON.parse(readFileSync(cliSettingsPath, "utf8"))), true, "reinstall preserves the opt-in");

calls.length = 0;
await handleClaudeHookPayload(JSON.stringify({ hook_event_name: "UserPromptSubmit", prompt: "never shown" }), { client, configuredPetId: "fixer", throttlePath: join(dir, "throttle.json"), now: () => 100_000, random: () => 0 });
assert.deepEqual(calls[0], { kind: "lease", value: "acquire", requestedPetId: "fixer" });
assert.deepEqual(calls[1], { kind: "react", value: "thinking", leaseId: "lease-fixer" });
await handleClaudeHookPayload(JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "npm test -- --secret" } }), { client, throttlePath: join(dir, "throttle.json"), now: () => 101_000 });
assert.deepEqual(calls[2], { kind: "react", value: "testing", leaseId: undefined });
const beforeSilentBash = calls.length;
await handleClaudeHookPayload(JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "ls" } }), { client, throttlePath: join(dir, "throttle.json"), now: () => 102_000 });
assert.equal(calls.length, beforeSilentBash);
await handleClaudeHookPayload(JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "npm test" } }), { client, throttlePath: join(dir, "throttle.json"), now: () => 102_000 });
assert.equal(calls.length, beforeSilentBash, "duplicate testing reaction should be throttled");
await handleClaudeHookPayload("not json", { client, throttlePath: join(dir, "throttle.json") });
await handleClaudeHookPayload(JSON.stringify({ hook_event_name: "PermissionRequest", tool_name: "AskUserQuestion" }), { client, throttlePath: join(dir, "throttle.json"), now: () => 104_000, random: () => 0 });
assert.deepEqual(calls.at(-1), { kind: "say", value: "Question for you", leaseId: undefined });
const beforeQuestionRepeat = calls.length;
await handleClaudeHookPayload(JSON.stringify({ hook_event_name: "PermissionRequest", tool_name: "AskUserQuestion" }), { client, throttlePath: join(dir, "throttle.json"), now: () => 106_999, random: () => 0 });
assert.equal(calls.length, beforeQuestionRepeat, "question speech repeated inside the 3s cooldown should be throttled");
await handleClaudeHookPayload(JSON.stringify({ hook_event_name: "PermissionRequest", tool_name: "AskUserQuestion" }), { client, throttlePath: join(dir, "throttle.json"), now: () => 107_000, random: () => 0 });
assert.deepEqual(calls.at(-1), { kind: "say", value: "Question for you", leaseId: undefined });

const projectDir = join(dir, "project-with-local-hook");
mkdirSync(join(projectDir, ".claude"), { recursive: true });
writeFileSync(join(projectDir, ".claude", "settings.local.json"), JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [{ type: "command", command: "openpets hook --openpets-managed --project-local --pet fixer" }] }] } }), "utf8");
assert.equal(hasProjectLocalOpenPetsHook(projectDir), true);
const beforeSkippedGlobal = calls.length;
const previousProjectDir = process.env.CLAUDE_PROJECT_DIR;
process.env.CLAUDE_PROJECT_DIR = projectDir;
try {
  await handleClaudeHookPayload(JSON.stringify({ hook_event_name: "PermissionRequest" }), { client, throttlePath: join(dir, "project-skip-throttle.json"), now: () => 102_000, debug: true, random: () => 0 });
  assert.equal(calls.length, beforeSkippedGlobal);
  await handleClaudeHookPayload(JSON.stringify({ hook_event_name: "PermissionRequest" }), { client, projectLocal: true, configuredPetId: "fixer", throttlePath: join(dir, "throttle.json"), now: () => 103_000, random: () => 0 });
  assert.deepEqual(calls.at(-2), { kind: "lease", value: "acquire", requestedPetId: "fixer" });
  assert.deepEqual(calls.at(-1), { kind: "say", value: "Approval needed", leaseId: "lease-fixer" });
} finally {
  if (previousProjectDir === undefined) delete process.env.CLAUDE_PROJECT_DIR;
  else process.env.CLAUDE_PROJECT_DIR = previousProjectDir;
}

// Concurrent sessions sharing one pet: a finished session must not celebrate
// while another session on the same pet is still mid-turn.
const sessionsPath = join(dir, "sessions-throttle.json");
const sessionHook = (payload: Record<string, unknown>, at: number, configuredPetId?: string) =>
  handleClaudeHookPayload(JSON.stringify(payload), { client, configuredPetId, throttlePath: sessionsPath, now: () => at, random: () => 0 });
const reactionsSince = (start: number) => calls.slice(start).filter((call) => call.kind === "react").map((call) => call.value);
assert.equal(mapClaudeHookEvent({ hook_event_name: "Stop", session_id: "session-a" })?.sessionId, "session-a");
assert.equal(mapClaudeHookEvent({ hook_event_name: "Stop", session_id: "bad\nid" })?.sessionId, undefined);
assert.equal(mapClaudeHookEvent({ hook_event_name: "Stop", session_id: "x".repeat(257) })?.sessionId, undefined);

const beforeConcurrent = calls.length;
await sessionHook({ hook_event_name: "UserPromptSubmit", session_id: "session-a" }, 200_000);
await sessionHook({ hook_event_name: "UserPromptSubmit", session_id: "session-b" }, 200_500);
await sessionHook({ hook_event_name: "Stop", session_id: "session-b" }, 230_000);
await sessionHook({ hook_event_name: "Notification", session_id: "session-b" }, 235_000);
assert.deepEqual(reactionsSince(beforeConcurrent), ["thinking"], "a finished session must not show success while another session is still working");
await sessionHook({ hook_event_name: "PreToolUse", session_id: "session-a", tool_name: "Read" }, 240_000);
await sessionHook({ hook_event_name: "Stop", session_id: "session-a" }, 260_000);
assert.deepEqual(reactionsSince(beforeConcurrent), ["thinking", "success"], "the last session to finish shows success");
assert.ok(!readFileSync(sessionsPath, "utf8").includes("session-a"), "raw session ids are not persisted");


await sessionHook({ hook_event_name: "UserPromptSubmit", session_id: "session-c" }, 300_000);
await sessionHook({ hook_event_name: "UserPromptSubmit", session_id: "session-d" }, 300_500);
await sessionHook({ hook_event_name: "StopFailure", session_id: "session-d" }, 320_000);
assert.deepEqual(calls.at(-1), { kind: "say", value: hookSpeechPools.error[0], leaseId: undefined }, "a failed session still reports its error while another session works");

const beforeOtherPet = calls.length;
await sessionHook({ hook_event_name: "UserPromptSubmit", session_id: "session-e" }, 400_000, "fixer");
await sessionHook({ hook_event_name: "Stop", session_id: "session-c" }, 420_000);
assert.deepEqual(reactionsSince(beforeOtherPet).at(-1), "success", "a session on another pet does not hold back the default pet");

const beforeStale = calls.length;
await sessionHook({ hook_event_name: "UserPromptSubmit", session_id: "session-interrupted" }, 500_000);
await sessionHook({ hook_event_name: "UserPromptSubmit", session_id: "session-f" }, 500_500);
await sessionHook({ hook_event_name: "Stop", session_id: "session-f" }, 500_000 + 5 * 60_000 + 1);
assert.deepEqual(reactionsSince(beforeStale).at(-1), "success", "a session with no hook activity for five minutes no longer holds back success");

const preview = createOpenPetsHookSettingsPreview();
const hooks = (preview.hooks ?? {}) as Record<string, unknown>;
for (const event of claudeHookEvents) {
  const entries = hooks[event] as Array<{ hooks: Array<{ command: string; timeout: number; async: boolean; asyncRewake: boolean }> }>;
  const hook = entries[0]?.hooks[0];
  assert.ok(hook?.command.includes(openPetsHookMarker));
  assert.equal(hook.timeout, 3);
  assert.equal(hook.async, true);
  assert.equal(hook.asyncRewake, false);
}
const localPreview = createOpenPetsHookSettingsPreview("local");
const localHook = (((localPreview.hooks as Record<string, unknown>).Stop as Array<{ hooks: Array<{ command: string }> }>)[0]?.hooks[0]);
assert.ok(localHook?.command && containsShellQuotedPath(localHook.command, getLocalClaudeCliPath()));
assert.ok(localHook?.command.includes(openPetsHookMarker));
const bundledPreview = createOpenPetsHookSettingsPreview("bundled");
const bundledHook = (((bundledPreview.hooks as Record<string, unknown>).Stop as Array<{ hooks: Array<{ command: string }> }>)[0]?.hooks[0]);
assert.ok(bundledHook?.command && containsShellQuotedPath(bundledHook.command, getBundledClaudeCliPath()));
assert.ok(bundledHook?.command.includes(openPetsHookMarker));
const customNodeHookCommand = createOpenPetsHookCommand("bundled", "fixer", "/Users/test/Library/Application Support/Herd/config/nvm/versions/node/v22.22.2/bin/node");
assert.ok(customNodeHookCommand.startsWith('"/Users/test/Library/Application Support/Herd/config/nvm/versions/node/v22.22.2/bin/node"'));
assert.ok(customNodeHookCommand.includes("--pet fixer"));
assert.ok(createOpenPetsHookCommand("published", "fixer").endsWith("--openpets-managed --pet fixer"));
const petPreview = createOpenPetsHookSettingsPreview("published", "fixer");
const petHook = (((petPreview.hooks as Record<string, unknown>).UserPromptSubmit as Array<{ hooks: Array<{ command: string }> }>)[0]?.hooks[0]);
assert.ok(petHook?.command.includes("--pet fixer"));

const settings = { theme: "dark", hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo safe" }] }] } };
const installed = addOpenPetsHooks(settings);
assert.equal(doctorStatus(installed), "installed");
const installedForFixer = addOpenPetsHooks(settings, "published", "fixer");
assert.equal(doctorStatus(installedForFixer, "fixer"), "installed");
assert.equal(doctorStatus(installedForFixer), "needs_update");
assert.ok(doctorClaudeHooks(doctorStatusPath(installedForFixer), "published", "fixer").message.includes("Hook events target fixer."));
const reinstalled = addOpenPetsHooks(removeOpenPetsHooks(installed));
assert.deepEqual(reinstalled, installed);
const uninstalled = removeOpenPetsHooks(installed);
assert.deepEqual(uninstalled, settings);
assert.throws(() => addOpenPetsHooks({ hooks: { UserPromptSubmit: { bad: true } } }));

const stale = addOpenPetsHooks({});
((stale.hooks as Record<string, unknown>).Stop as unknown[]).push({ hooks: [{ type: "command", command: "npx -y @open-pets/claude hook --openpets-managed --old" }] });
const stalePath = join(dir, "stale-settings.json");
writeFileSync(stalePath, JSON.stringify(stale), "utf8");
assert.equal(doctorClaudeHooks(stalePath).status, "needs_update");
assert.equal(installClaudeHooks(stalePath).status, "installed");

const settingsPath = join(dir, "settings.json");
writeFileSync(settingsPath, JSON.stringify(settings), "utf8");
assert.equal(doctorClaudeHooks(settingsPath).status, "not_installed");
assert.equal(installClaudeHooks(settingsPath).status, "installed");
assert.equal(installClaudeHooks(settingsPath).changed, false);
assert.equal(uninstallClaudeHooks(settingsPath).status, "not_installed");
assert.equal(uninstallClaudeHooks(settingsPath).changed, false);

writeFileSync(settingsPath, JSON.stringify({ hooks: [] }), "utf8");
assert.equal(doctorClaudeHooks(settingsPath).status, "error");
writeFileSync(settingsPath, JSON.stringify({ hooks: { Stop: { bad: true } } }), "utf8");
assert.equal(doctorClaudeHooks(settingsPath).status, "error");
const symlinkPath = join(dir, "settings-link.json");
try {
  symlinkSync(settingsPath, symlinkPath);
  assert.equal(doctorClaudeHooks(symlinkPath).status, "error");
} catch (error) {
  if (!isSymlinkUnavailable(error)) throw error;
  process.stderr.write("Skipping symlink settings check because this environment does not permit symlink creation.\n");
}

process.env.OPENPETS_DISABLE_CLAUDE_ASYNC_HOOKS = "1";
assert.throws(() => installClaudeHooks(join(dir, "async-disabled.json")));
delete process.env.OPENPETS_DISABLE_CLAUDE_ASYNC_HOOKS;

const isolatedEnv = { ...process.env, OPENPETS_DISCOVERY_FILE: join(dir, "missing-ipc.json") };
const cliPath = fileURLToPath(new URL("./cli.js", import.meta.url));
const normalHook = spawnSync(process.execPath, [cliPath, "hook", "--openpets-managed"], { input: JSON.stringify({ hook_event_name: "Notification", message: "safe" }), encoding: "utf8", env: isolatedEnv });
assert.equal(normalHook.status, 0);
assert.equal(normalHook.stdout, "");

const petHookRun = spawnSync(process.execPath, [cliPath, "hook", "--openpets-managed", "--pet", "fixer"], { input: JSON.stringify({ hook_event_name: "Notification", message: "safe" }), encoding: "utf8", env: isolatedEnv });
assert.equal(petHookRun.status, 0);
assert.equal(petHookRun.stdout, "");

const invalidPetHook = spawnSync(process.execPath, [cliPath, "hook", "--openpets-managed", "--pet", "bad/pet"], { input: JSON.stringify({ hook_event_name: "Notification", message: "safe" }), encoding: "utf8", env: isolatedEnv });
assert.equal(invalidPetHook.status, 1);
const missingPetHook = spawnSync(process.execPath, [cliPath, "hook", "--openpets-managed", "--pet"], { input: JSON.stringify({ hook_event_name: "Notification", message: "safe" }), encoding: "utf8", env: isolatedEnv });
assert.equal(missingPetHook.status, 1);

const malformedHook = spawnSync(process.execPath, [cliPath, "hook", "--openpets-managed"], { input: "not json", encoding: "utf8", env: isolatedEnv });
assert.equal(malformedHook.status, 0);
assert.equal(malformedHook.stdout, "");

// Explicit installed-CLI path: hooks run as `node <abs-path> hook ...`, and the
// resolved command must round-trip cleanly through install -> doctor (status
// stays "installed", not "needs_update").
const fakeAppCliDir = join(dir, "OpenPets.app", "Contents", "Resources", "app.asar.unpacked", "node_modules", "@open-pets", "claude", "dist");
mkdirSync(fakeAppCliDir, { recursive: true });
const fakeAppCliPath = join(fakeAppCliDir, "cli.js");
writeFileSync(fakeAppCliPath, "// bundled cli", "utf8");
assertInstalledClaudeCliPath(fakeAppCliPath);
const installedCliCommand = createOpenPetsHookCommand("published", undefined, "node", fakeAppCliPath);
assert.ok(installedCliCommand.startsWith("node ") && containsShellQuotedPath(installedCliCommand, fakeAppCliPath) && installedCliCommand.includes(` hook ${openPetsHookMarker}`), "explicit installed CLI path must produce a node + absolute-path hook command");
assert.ok(!installedCliCommand.includes("npx"), "explicit installed CLI path must not fall back to npx");
const installedCliPreview = createOpenPetsHookSettingsPreview("published", undefined, "node", fakeAppCliPath);
const installedCliHook = (((installedCliPreview.hooks as Record<string, unknown>).Stop as Array<{ hooks: Array<{ command: string }> }>)[0]?.hooks[0]);
assert.equal(installedCliHook?.command, installedCliCommand);
const explicitSettingsPath = join(dir, "explicit-cli-settings.json");
writeFileSync(explicitSettingsPath, JSON.stringify(settings), "utf8");
assert.equal(installClaudeHooks(explicitSettingsPath, "published", undefined, "node", fakeAppCliPath).status, "installed");
assert.equal(doctorClaudeHooks(explicitSettingsPath, "published", undefined, "node", fakeAppCliPath).status, "installed");
// A published-mode doctor sees the explicit-path hooks as stale (npx command differs).
assert.equal(doctorClaudeHooks(explicitSettingsPath).status, "needs_update");

// findInstalledOpenPetsClaudeCli returns the first valid candidate and skips
// missing / malformed ones; returns null when nothing valid is present.
assert.equal(findInstalledOpenPetsClaudeCli([join(dir, "nope", "cli.js"), fakeAppCliPath]), fakeAppCliPath);
assert.equal(findInstalledOpenPetsClaudeCli([join(dir, "absent", "@open-pets", "claude", "dist", "cli.js")]), null);

// Path validation rejects unsafe / wrong-shaped CLI paths.
assert.throws(() => assertInstalledClaudeCliPath("relative/cli.js"));
assert.throws(() => assertInstalledClaudeCliPath(join(dir, "OpenPets.app", "Contents", "Resources", "app.asar", "node_modules", "@open-pets", "claude", "dist", "cli.js")));
assert.throws(() => assertInstalledClaudeCliPath(join(fakeAppCliDir, "index.js")));
const symlinkedCliPath = join(dir, "linked-cli.js-target", "@open-pets", "claude", "dist", "cli.js");
mkdirSync(join(dir, "linked-cli.js-target", "@open-pets", "claude", "dist"), { recursive: true });
try {
  symlinkSync(fakeAppCliPath, symlinkedCliPath);
  assert.throws(() => assertInstalledClaudeCliPath(symlinkedCliPath));
} catch (error) {
  if (!isSymlinkUnavailable(error)) throw error;
  process.stderr.write("Skipping bundled CLI symlink check because this environment does not permit symlink creation.\n");
}

} finally {
  rmSync(dir, { recursive: true, force: true });
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Expected an object.");
  return value as Record<string, unknown>;
}

function containsShellQuotedPath(command: string, path: string): boolean {
  return command.includes(path) || command.includes(path.replaceAll("\\", "\\\\"));
}

function isSymlinkUnavailable(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) return false;
  return ["EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"].includes(String(error.code));
}
console.error("Claude hooks validation passed.");

function doctorStatus(value: Record<string, unknown>, selectedPetId?: string) {
  const path = doctorStatusPath(value);
  return doctorClaudeHooks(path, "published", selectedPetId).status;
}

function doctorStatusPath(value: Record<string, unknown>) {
  const path = join(dir, `settings-${Math.random()}.json`);
  writeFileSync(path, JSON.stringify(value), "utf8");
  return path;
}
