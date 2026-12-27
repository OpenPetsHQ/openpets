import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative } from "node:path";
import { homedir, tmpdir, userInfo } from "node:os";

import { createOpenPetsClient, isClaudePermissionRequestAllowEligible, type ClaudePermissionPromptResult, type ClaudePermissionQuestion, type ClaudePermissionRequest, type OpenPetsClient, type OpenPetsLeaseResult, type OpenPetsReaction, OpenPetsClientError, summarizeSafeClaudePermissionBashCommand } from "@open-pets/client";
import { validateHookSpeech as validateSharedHookSpeech } from "@open-pets/agent-events";

import { pickHookSpeech, type HookSpeechCategory } from "./hook-messages.js";

export type ClaudeHookEventName = "UserPromptSubmit" | "PreToolUse" | "PermissionRequest" | "Notification" | "Stop" | "StopFailure";

export interface ClaudeHookDecision {
  readonly eventName?: string;
  readonly reaction?: OpenPetsReaction;
  readonly speechCategory?: HookSpeechCategory;
  readonly permissionDecision?: "allow" | "deny";
  readonly updatedInput?: Record<string, unknown>;
  /** Claude Code session that raised the event, used to hold back success while sibling sessions on the same pet still work. */
  readonly sessionId?: string;
}

export interface ClaudeHookOptions {
  readonly client?: OpenPetsClient;
  readonly configuredPetId?: string;
  readonly projectLocal?: boolean;
  readonly interactivePermissionRequests?: boolean;
  readonly writeOutput?: (value: string) => void;
  readonly now?: () => number;
  readonly random?: () => number;
  readonly throttlePath?: string;
  readonly debug?: boolean;
  readonly leaseHeartbeatIntervalMs?: number;
}

const maxHookInputBytes = 64 * 1024;
const maxProjectLocalSettingsBytes = 256 * 1024;
const speechCooldownMs = 20_000;
const permissionCooldownMs = 3_000;
const reactionCooldownMs = 10_000;
// A session with no hook activity for this long stops holding back success.
// Claude Code does not raise Stop when the user interrupts a turn, so this
// bounds how long an interrupted session can keep another one from celebrating.
const sessionActivityTtlMs = 5 * 60_000;
const maxSessionIdLength = 256;

export async function runClaudeHookFromStdin(stdin: NodeJS.ReadStream = process.stdin, options: ClaudeHookOptions = {}): Promise<number> {
  try {
    const raw = await readLimitedStdin(stdin, maxHookInputBytes);
    const decision = await handleClaudeHookPayload(raw, options);
    if (decision?.permissionDecision) {
      (options.writeOutput ?? ((value) => process.stdout.write(value)))(formatClaudePermissionDecision(decision.permissionDecision, decision.updatedInput));
    }
    return 0;
  } catch (error) {
    if (options.debug || process.env.OPENPETS_DEBUG === "1") {
      process.stderr.write(`OpenPets Claude hook ignored error: ${sanitizeDebugError(error)}\n`);
    }
    return 0;
  }
}

export async function handleClaudeHookPayload(raw: string, options: ClaudeHookOptions = {}): Promise<ClaudeHookDecision | null> {
  let parsed: Record<string, unknown>;
  try {
    parsed = parseHookPayload(raw);
  } catch {
    return null;
  }
  const decision = mapClaudeHookEvent(parsed);
  if (!decision?.reaction && !decision?.sessionId) return decision;
  if (!options.projectLocal && hasProjectLocalOpenPetsHook()) return decision;

  if (decision.eventName === "PermissionRequest" && options.interactivePermissionRequests) {
    const toolName = readPermissionToolName(parsed);
    const questions = toolName === "AskUserQuestion" ? parseClaudeQuestions(parsed.tool_input) : undefined;
    if (toolName && (toolName !== "AskUserQuestion" || questions)) {
      if (decision.sessionId) recordSessionActivity(decision, decision.sessionId, options);
      return requestClaudePermission(toolName, parsed.tool_input, questions, decision, options);
    }
  }

  await dispatchHookDecision(decision, options);
  return decision;
}

async function requestClaudePermission(
  toolName: string,
  toolInput: unknown,
  questions: ParsedClaudeQuestions | undefined,
  decision: ClaudeHookDecision,
  options: ClaudeHookOptions,
): Promise<ClaudeHookDecision> {
  const client = options.client ?? createOpenPetsClient({ connectTimeoutMs: 500, responseTimeoutMs: 55_000 });
  if (!client.requestClaudePermission) return decision;

  const lease = options.configuredPetId
    ? await acquireHookLease(client, options.configuredPetId, options.debug)
    : undefined;
  // An explicitly targeted pet must not silently fall back to the default pet:
  // that could send a permission request to the wrong pet and let it decide.
  // Returning without a hook decision leaves Claude Code's native prompt in place.
  if (options.configuredPetId && (!lease || !lease.leaseActive || lease.fallbackReason || lease.actualTargetPetId !== options.configuredPetId)) {
    if (lease) await releaseHookLease(client, lease.leaseId, options.debug);
    return decision;
  }
  try {
    const allowAvailable = canAllowClaudePermissionRequest(toolName, toolInput);
    const request: ClaudePermissionRequest = {
      toolName,
      summary: summarizeClaudePermissionRequest(toolName, toolInput),
      allowAvailable,
      leaseId: lease?.leaseId,
      ...(questions ? { questions: questions.prompts } : {}),
    };
    const permissionDecision = lease
      ? await requestWithLeaseHeartbeat(client, request, lease.leaseId, options.leaseHeartbeatIntervalMs ?? 5_000)
      : await client.requestClaudePermission(request);
    if (toolName === "AskUserQuestion" && questions && isQuestionAnswer(permissionDecision)) {
      const answers = toClaudeQuestionAnswers(questions, permissionDecision.answers);
      return answers
        ? { ...decision, permissionDecision: "allow", updatedInput: { ...questions.originalInput, answers } }
        : decision;
    }
    return toolName !== "AskUserQuestion"
      && (permissionDecision === "deny" || (permissionDecision === "allow" && allowAvailable))
      ? { ...decision, permissionDecision }
      : decision;
  } catch (error) {
    if (options.debug) {
      process.stderr.write(`OpenPets Claude permission request unavailable: ${sanitizeDebugError(error)}\n`);
    }
    return decision;
  } finally {
    if (lease) await releaseHookLease(client, lease.leaseId, options.debug);
  }
}

async function requestWithLeaseHeartbeat(
  client: OpenPetsClient, request: ClaudePermissionRequest, leaseId: string, intervalMs: number,
): Promise<ClaudePermissionPromptResult> {
  let lost = false;
  let pending: Promise<void> | undefined;
  let onLost: () => void = () => undefined;
  const leaseLost = new Promise<null>((resolve) => { onLost = () => resolve(null); });
  const timer = setInterval(() => {
    if (pending) return;
    pending = Promise.resolve().then(() => client.heartbeatLease(leaseId)).then(() => undefined, () => {
      lost = true;
      onLost();
    }).finally(() => { pending = undefined; });
  }, Math.max(1, Math.min(intervalMs, 5_000)));
  try {
    const result = await Promise.race([client.requestClaudePermission!(request), leaseLost]);
    clearInterval(timer);
    await pending;
    return lost ? null : result;
  } finally {
    clearInterval(timer);
    await pending;
  }
}

async function releaseHookLease(client: OpenPetsClient, leaseId: string, debug = false): Promise<void> {
  try {
    await client.releaseLease(leaseId);
  } catch (error) {
    if (debug) process.stderr.write(`OpenPets Claude permission lease release failed: ${sanitizeDebugError(error)}\n`);
  }
}

export function summarizeClaudePermissionRequest(toolName: string, toolInput: unknown): string {
  if (toolName === "Bash" && isRecord(toolInput) && typeof toolInput.command === "string") {
    return summarizeSafeBashCommand(toolInput.command)
      ?? "Run a shell command; review it in Claude Code before allowing.";
  }

  if (toolName === "Write" || toolName === "Edit" || toolName === "MultiEdit") {
    return "Review the proposed file change in Claude Code before allowing.";
  }
  return "Review the full request in Claude Code before allowing.";
}

export function canAllowClaudePermissionRequest(toolName: string, toolInput: unknown): boolean {
  if (
    toolName !== "Bash"
    || !isRecord(toolInput)
    || Object.keys(toolInput).length !== 1
    || typeof toolInput.command !== "string"
  ) return false;
  const summary = summarizeSafeClaudePermissionBashCommand(toolInput.command);
  return summary !== undefined
    && isClaudePermissionRequestAllowEligible({ toolName, summary });
}

function summarizeSafeBashCommand(command: string): string | undefined {
  return summarizeSafeClaudePermissionBashCommand(command);
}

export function formatClaudePermissionDecision(
  decision: "allow" | "deny",
  updatedInput?: Record<string, unknown>,
): string {
  return `${JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PermissionRequest",
      decision: {
        behavior: decision,
        ...(updatedInput ? { updatedInput } : {}),
      },
    },
  })}\n`;
}

function readPermissionToolName(payload: Record<string, unknown>): string | undefined {
  const toolName = payload.tool_name;
  if (typeof toolName !== "string" || toolName.length > 128 || /[\x00-\x1F\x7F]/.test(toolName)) {
    return undefined;
  }
  const trimmed = toolName.trim();
  return trimmed.length >= 1 ? trimmed : undefined;
}

interface ParsedClaudeQuestions {
  readonly prompts: readonly ClaudePermissionQuestion[];
  readonly originalInput: Record<string, unknown>;
  readonly originals: readonly {
    readonly question: string;
    readonly options: readonly { readonly id: string; readonly label: string }[];
  }[];
}

function parseClaudeQuestions(value: unknown): ParsedClaudeQuestions | undefined {
  if (!isRecord(value) || !Array.isArray(value.questions) || value.questions.length < 1 || value.questions.length > 4) {
    return undefined;
  }

  const prompts: ClaudePermissionQuestion[] = [];
  const displayedQuestions = new Set<string>();
  const originals: Array<{ readonly question: string; readonly options: readonly { readonly id: string; readonly label: string }[] }> = [];
  for (const [questionIndex, item] of value.questions.entries()) {
    if (!isRecord(item) || typeof item.question !== "string" || item.question.trim().length < 1 || item.question.length > 300) {
      return undefined;
    }
    if (item.multiSelect !== undefined && typeof item.multiSelect !== "boolean") return undefined;
    if (item.multiSelect === true) return undefined;
    if (!Array.isArray(item.options) || item.options.length < 2 || item.options.length > 8) return undefined;
    const question = sanitizeClaudeQuestionText(item.question);
    if (!question || displayedQuestions.has(question)) return undefined;
    displayedQuestions.add(question);

    const options: Array<{ readonly id: string; readonly label: string }> = [];
    const promptOptions: Array<{ readonly id: string; readonly label: string; readonly description?: string }> = [];
    const displayedLabels = new Set<string>();
    for (const [optionIndex, option] of item.options.entries()) {
      if (!isRecord(option) || typeof option.label !== "string" || option.label.trim().length < 1 || option.label.length > 120) {
        return undefined;
      }
      if (option.description !== undefined && (typeof option.description !== "string" || option.description.length > 300)) {
        return undefined;
      }
      const id = `option-${questionIndex}-${optionIndex}`;
      const label = sanitizeClaudeQuestionText(option.label);
      if (!label || displayedLabels.has(label)) return undefined;
      displayedLabels.add(label);
      const description = typeof option.description === "string"
        ? sanitizeClaudeQuestionText(option.description)
        : "";
      options.push({ id, label: option.label });
      promptOptions.push({
        id,
        label,
        ...(description ? { description } : {}),
      });
    }

    const header = typeof item.header === "string" && item.header.length <= 80
      ? sanitizeClaudeQuestionText(item.header)
      : "";
    prompts.push({
      id: `question-${questionIndex}`,
      question,
      ...(header ? { header } : {}),
      options: promptOptions,
    });
    originals.push({ question: item.question, options });
  }

  return { prompts, originals, originalInput: value };
}

function toClaudeQuestionAnswers(
  questions: ParsedClaudeQuestions,
  submitted: Readonly<Record<string, string>>,
): Record<string, string> | undefined {
  const answers: Array<[string, string]> = [];
  if (Object.keys(submitted).length !== questions.originals.length) return undefined;
  for (const [index, question] of questions.originals.entries()) {
    const optionId = submitted[`question-${index}`];
    const option = question.options.find((candidate) => candidate.id === optionId);
    if (!option) return undefined;
    answers.push([question.question, option.label]);
  }
  return Object.fromEntries(answers);
}

function isQuestionAnswer(value: ClaudePermissionPromptResult): value is { readonly answers: Readonly<Record<string, string>> } {
  if (!value || typeof value !== "object" || !isRecord(value.answers)) return false;
  return Object.values(value.answers).every((answer) => typeof answer === "string");
}

function sanitizeClaudeQuestionText(value: string): string {
  return value
    .replace(/[\x00-\x1F\x7F]/g, " ")
    .replace(/\b(api[_-]?key|token|password|secret|authorization)\b\s*[:=]\s*[^\s,;]+/gi, "$1: [redacted]")
    .replace(/\bBearer\s+[^\s,;]+/gi, "Bearer [redacted]")
    .replace(/https?:\/\/[^\s)\]}>,]+|www\.[^\s)\]}>,]+/gi, "[link]")
    .replace(/\b[A-Za-z]:\\[^\s"'<>]+/g, "[path]")
    .replace(/(^|[\s(])\/(?:[^\s"'<>]*)/g, "$1[path]")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Sends a mapped hook decision to the pet: throttled per reaction/speech
 * category through a throttle file shared by every OpenPets agent hook, using
 * only validated canned speech, and never throwing.
 */
export async function dispatchHookDecision(decision: ClaudeHookDecision, options: ClaudeHookOptions = {}): Promise<void> {
  if (decision.sessionId && !recordSessionActivity(decision, decision.sessionId, options)) return;
  if (!decision.reaction) return;

  const shouldSpeak = decision.speechCategory ? shouldSendSpeech(decision.speechCategory, options) : false;
  const shouldReact = shouldSendReaction(decision.reaction, options);
  if (!shouldSpeak && !shouldReact) return;

  const client = options.client ?? createOpenPetsClient({ connectTimeoutMs: 500, responseTimeoutMs: 500 });
  const lease = options.configuredPetId ? await acquireHookLease(client, options.configuredPetId, options.debug) : undefined;
  try {
    if (decision.speechCategory && shouldSpeak) {
      const message = validateHookSpeech(pickHookSpeech(decision.speechCategory, options.random));
      await client.say(message, { reaction: decision.reaction, leaseId: lease?.leaseId });
    } else {
      await client.react(decision.reaction, { leaseId: lease?.leaseId });
    }
  } catch (error) {
    if (!(error instanceof OpenPetsClientError) && options.debug) {
      process.stderr.write(`OpenPets hook client error: ${sanitizeDebugError(error)}\n`);
    }
  }
}

export function hasProjectLocalOpenPetsHook(projectDir = process.env.CLAUDE_PROJECT_DIR): boolean {
  if (!projectDir || /[\0\r\n]/.test(projectDir)) return false;
  try {
    const projectReal = realpathSync(projectDir);
    const settingsPath = join(projectReal, ".claude", "settings.local.json");
    const settingsReal = realpathSync(settingsPath);
    const rel = relative(projectReal, settingsReal);
    if (rel.startsWith("..") || isAbsolute(rel)) return false;
    const settingsLstat = lstatSync(settingsPath);
    if (settingsLstat.isSymbolicLink()) return false;
    const settingsStat = statSync(settingsPath);
    if (!settingsStat.isFile() || settingsStat.size <= 0 || settingsStat.size > maxProjectLocalSettingsBytes) return false;
    const settings = JSON.parse(readFileSync(settingsPath, "utf8")) as unknown;
    return containsProjectLocalOpenPetsHook(settings);
  } catch {
    return false;
  }
}

function containsProjectLocalOpenPetsHook(value: unknown): boolean {
  if (typeof value === "string") return value.includes("--openpets-managed") && value.includes("--project-local");
  if (Array.isArray(value)) return value.some(containsProjectLocalOpenPetsHook);
  if (isRecord(value)) return Object.values(value).some(containsProjectLocalOpenPetsHook);
  return false;
}

async function acquireHookLease(client: OpenPetsClient, requestedPetId: string, debug = false): Promise<OpenPetsLeaseResult | undefined> {
  try {
    return await client.acquireLease({ requestedPetId });
  } catch (error) {
    if (debug) process.stderr.write(`OpenPets Claude hook lease unavailable: ${sanitizeDebugError(error)}\n`);
    return undefined;
  }
}

export function parseHookPayload(raw: string): Record<string, unknown> {
  if (Buffer.byteLength(raw, "utf8") > maxHookInputBytes) throw new Error("Claude hook payload is too large.");
  const parsed = JSON.parse(raw || "{}") as unknown;
  return isRecord(parsed) ? parsed : {};
}

export function mapClaudeHookEvent(payload: Record<string, unknown>): ClaudeHookDecision | null {
  const decision = mapClaudeHookEventName(payload);
  const sessionId = readSessionId(payload);
  return decision && sessionId ? { ...decision, sessionId } : decision;
}

function mapClaudeHookEventName(payload: Record<string, unknown>): ClaudeHookDecision | null {
  const eventName = typeof payload.hook_event_name === "string" ? payload.hook_event_name : undefined;
  if (eventName === "UserPromptSubmit") return { eventName, reaction: "thinking" };
  if (eventName === "PermissionRequest") return { eventName, reaction: "waiting", speechCategory: classifyPermissionSpeech(payload) };
  if (eventName === "Notification") return { eventName };
  if (eventName === "Stop") return { eventName, reaction: "success" };
  if (eventName === "StopFailure") return { eventName, reaction: "error", speechCategory: "error" };
  if (eventName === "PreToolUse") return { eventName, reaction: classifyToolReaction(payload) };
  return eventName ? { eventName } : null;
}

function readSessionId(payload: Record<string, unknown>): string | undefined {
  const value = payload.session_id;
  if (typeof value !== "string" || value.length === 0 || value.length > maxSessionIdLength || /[\0-\x1f\x7f]/.test(value)) return undefined;
  return value;
}

/**
 * Tracks which sessions are mid-turn on each pet target in the shared hook
 * state file. Returns false when a Stop should not celebrate because another
 * session on the same pet is still working; the pet then keeps showing that
 * session's activity. Only hashed session ids are stored.
 */
function recordSessionActivity(decision: ClaudeHookDecision, sessionId: string, options: ClaudeHookOptions): boolean {
  const now = options.now?.() ?? Date.now();
  const path = options.throttlePath ?? getDefaultThrottlePath();
  const targetPrefix = `session:${createHash("sha256").update(options.configuredPetId ?? "").digest("hex").slice(0, 12)}:`;
  const key = `${targetPrefix}${createHash("sha256").update(sessionId).digest("hex").slice(0, 16)}`;
  const state = readThrottleState(path);
  for (const [entry, seenAt] of Object.entries(state)) {
    if (entry.startsWith("session:") && now - seenAt > sessionActivityTtlMs) delete state[entry];
  }
  const finished = decision.eventName === "Stop" || decision.eventName === "StopFailure";
  // Notification also fires after a turn ends (idle prompts), so it is not turn activity.
  const working = decision.eventName === "UserPromptSubmit" || decision.eventName === "PreToolUse" || decision.eventName === "PermissionRequest";
  if (!finished && !working) return true;
  if (finished) delete state[key];
  else state[key] = now;
  writeThrottleState(path, state);
  if (!finished || decision.reaction !== "success") return true;
  return !Object.keys(state).some((entry) => entry.startsWith(targetPrefix));
}

export function validateHookSpeech(message: string): string {
  return validateSharedHookSpeech(message);
}

export function getDefaultThrottlePath(): string {
  if (process.platform === "win32") {
    const base = process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local");
    return join(base, "OpenPets", "claude-hook-throttle.json");
  }
  const stateHome = process.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
  if (stateHome) return join(stateHome, "openpets", "claude-hook-throttle.json");
  const uid = safeUid();
  return join(tmpdir(), `openpets-${uid}`, "claude-hook-throttle.json");
}

// Claude Code raises PermissionRequest for AskUserQuestion too, but that tool
// asks the user a question rather than for approval.
function classifyPermissionSpeech(payload: Record<string, unknown>): HookSpeechCategory {
  return payload.tool_name === "AskUserQuestion" ? "question" : "permission";
}

function classifyToolReaction(payload: Record<string, unknown>): OpenPetsReaction | undefined {
  const toolName = typeof payload.tool_name === "string" ? payload.tool_name : "";
  if (toolName === "Edit" || toolName === "Write" || toolName === "MultiEdit") return "editing";
  if (toolName === "Bash") {
    const command = extractBashCommand(payload.tool_input);
    return /\b(test|vitest|jest|pytest|npm\s+test|pnpm\s+test|yarn\s+test|cargo\s+test|go\s+test)\b/i.test(command) ? "testing" : undefined;
  }
  return undefined;
}

function extractBashCommand(value: unknown): string {
  return isRecord(value) && typeof value.command === "string" ? value.command.slice(0, 300) : "";
}

function shouldSendSpeech(category: HookSpeechCategory, options: ClaudeHookOptions): boolean {
  const now = options.now?.() ?? Date.now();
  const cooldown = category === "permission" || category === "question" ? permissionCooldownMs : speechCooldownMs;
  return shouldSendThrottleKey(category, cooldown, now, options.throttlePath ?? getDefaultThrottlePath());
}

function shouldSendReaction(reaction: OpenPetsReaction, options: ClaudeHookOptions): boolean {
  const now = options.now?.() ?? Date.now();
  return shouldSendThrottleKey(`reaction:${reaction}`, reactionCooldownMs, now, options.throttlePath ?? getDefaultThrottlePath());
}

function shouldSendThrottleKey(key: string, cooldown: number, now: number, path: string): boolean {
  const state = readThrottleState(path);
  const previous = typeof state[key] === "number" ? state[key] : 0;
  if (now - previous < cooldown) return false;
  state[key] = now;
  writeThrottleState(path, state);
  return true;
}

function readThrottleState(path: string): Record<string, number> {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
    if (!isRecord(parsed)) return {};
    const state: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if ((key === "thinking" || key === "success" || key === "error" || key === "permission" || key === "question" || key.startsWith("reaction:") || key.startsWith("session:")) && typeof value === "number" && Number.isFinite(value)) state[key] = value;
    }
    return state;
  } catch {
    return {};
  }
}

function writeThrottleState(path: string, state: Record<string, number>): void {
  try {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const tempPath = `${path}.${process.pid}.tmp`;
    writeFileSync(tempPath, `${JSON.stringify(state)}\n`, { encoding: "utf8", mode: 0o600 });
    renameSync(tempPath, path);
  } catch {
    // Best effort only; throttling must never break hooks.
  }
}

function readLimitedStdin(stdin: NodeJS.ReadStream, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let buffer = "";
    stdin.setEncoding("utf8");
    stdin.on("data", (chunk: string) => {
      buffer += chunk;
      if (Buffer.byteLength(buffer, "utf8") > maxBytes) reject(new Error("Claude hook stdin is too large."));
    });
    stdin.on("error", reject);
    stdin.on("end", () => resolve(buffer));
  });
}

function sanitizeDebugError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/(?:[A-Za-z]:)?[\\/][^\s"']{2,}/g, "<path>").slice(0, 200);
}

function safeUid(): string {
  try { return String(userInfo().uid); } catch { return "user"; }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
