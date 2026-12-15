export const openPetsIpcProtocol = "openpets-ipc";
export const openPetsIpcVersion = 1;
export const connectTimeoutMs = 2_000;
export const responseTimeoutMs = 3_000;

export const allowedReactions = [
  "idle",
  "thinking",
  "working",
  "editing",
  "running",
  "testing",
  "waiting",
  "waving",
  "success",
  "error",
  "celebrating",
] as const;

export type OpenPetsReaction = typeof allowedReactions[number];
export type ClaudePermissionQuestion = {
  readonly id: string;
  readonly question: string;
  readonly header?: string;
  readonly options: readonly {
    readonly id: string;
    readonly label: string;
    readonly description?: string;
  }[];
};

export type ClaudePermissionPromptResult =
  | "allow"
  | "deny"
  | { readonly answers: Readonly<Record<string, string>> }
  | null;

export interface ClaudePermissionRequest {
  readonly toolName: string;
  readonly summary: string;
  readonly allowAvailable?: boolean;
  readonly leaseId?: string;
  readonly questions?: readonly ClaudePermissionQuestion[];
}

const SAFE_CLAUDE_PERMISSION_BASH_SUMMARIES: ReadonlyMap<string, string> = new Map([
  ["pnpm test", "Run pnpm test."],
  ["pnpm check", "Run pnpm check."],
  ["pnpm build", "Run pnpm build."],
  ["pnpm lint", "Run pnpm lint."],
  ["npm test", "Run npm test."],
  ["npm run test", "Run npm run test."],
  ["npm run check", "Run npm run check."],
  ["npm run build", "Run npm run build."],
  ["npm run lint", "Run npm run lint."],
  ["yarn test", "Run yarn test."],
  ["yarn build", "Run yarn build."],
  ["yarn lint", "Run yarn lint."],
  ["git status", "Run git status."],
  ["git diff", "Run git diff."],
  ["git show", "Run git show."],
  ["cargo test", "Run cargo test."],
  ["go test", "Run go test."],
  ["pytest", "Run pytest."],
]);
const SAFE_CLAUDE_PERMISSION_BASH_SUMMARY_VALUES = new Set(SAFE_CLAUDE_PERMISSION_BASH_SUMMARIES.values());

export function summarizeSafeClaudePermissionBashCommand(command: string): string | undefined {
  return SAFE_CLAUDE_PERMISSION_BASH_SUMMARIES.get(command);
}

export function isClaudePermissionRequestAllowEligible(
  request: Pick<ClaudePermissionRequest, "toolName" | "summary" | "questions">,
): boolean {
  return request.toolName === "Bash"
    && request.questions === undefined
    && SAFE_CLAUDE_PERMISSION_BASH_SUMMARY_VALUES.has(request.summary);
}

export function validateClaudePermissionRequest(value: ClaudePermissionRequest): ClaudePermissionRequest {
  if (!value || typeof value !== "object") throw new OpenPetsClientError("invalid_params", "Claude permission request must be an object.");
  if (typeof value.toolName !== "string" || !/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(value.toolName)) {
    throw new OpenPetsClientError("invalid_params", "Invalid Claude tool name.");
  }
  if (!isSafeClaudePromptText(value.summary, 180)) {
    throw new OpenPetsClientError("invalid_params", "Claude permission summary is not safe to display.");
  }
  if (value.allowAvailable !== undefined && typeof value.allowAvailable !== "boolean") {
    throw new OpenPetsClientError("invalid_params", "Claude permission allow availability must be a boolean.");
  }
  if (value.allowAvailable === true && !isClaudePermissionRequestAllowEligible(value)) {
    throw new OpenPetsClientError("invalid_params", "Claude permission request is not eligible for Allow.");
  }
  if (value.leaseId !== undefined && (typeof value.leaseId !== "string" || value.leaseId.length < 1 || value.leaseId.length > 120 || /[\0\r\n]/.test(value.leaseId))) {
    throw new OpenPetsClientError("invalid_params", "Invalid lease id.");
  }
  if (value.questions !== undefined) {
    if (!Array.isArray(value.questions) || value.questions.length < 1 || value.questions.length > 4) {
      throw new OpenPetsClientError("invalid_params", "Claude question count is outside display limits.");
    }
    value.questions.forEach((question: ClaudePermissionQuestion, questionIndex: number) => {
      if (question.id !== `question-${questionIndex}` || !isSafeClaudePromptText(question.question, 300) || !Array.isArray(question.options) || question.options.length < 2 || question.options.length > 8) {
        throw new OpenPetsClientError("invalid_params", "Invalid Claude question.");
      }
      if (question.header !== undefined && !isSafeClaudePromptText(question.header, 80)) {
        throw new OpenPetsClientError("invalid_params", "Invalid Claude question header.");
      }
      question.options.forEach((option: ClaudePermissionQuestion["options"][number], optionIndex: number) => {
        if (option.id !== `option-${questionIndex}-${optionIndex}` || !isSafeClaudePromptText(option.label, 120)) {
          throw new OpenPetsClientError("invalid_params", "Invalid Claude question option.");
        }
        if (option.description !== undefined && !isSafeClaudePromptText(option.description, 300)) {
          throw new OpenPetsClientError("invalid_params", "Invalid Claude question option description.");
        }
      });
    });
  }
  return value;
}

export function parseClaudePermissionPromptResult(value: unknown): ClaudePermissionPromptResult {
  if (value === null || value === "allow" || value === "deny") return value;
  if (!isRecord(value) || !isRecord(value.answers)) throw new OpenPetsClientError("invalid_response", "Claude permission response is invalid.");
  const answers: Record<string, string> = {};
  for (const [questionId, optionId] of Object.entries(value.answers)) {
    if (!/^question-\d+$/.test(questionId) || typeof optionId !== "string" || !/^option-\d+-\d+$/.test(optionId)) {
      throw new OpenPetsClientError("invalid_response", "Claude question response is invalid.");
    }
    answers[questionId] = optionId;
  }
  return { answers };
}

function isSafeClaudePromptText(value: unknown, maxLength: number): value is string {
  return typeof value === "string"
    && value.trim().length > 0
    && value.length <= maxLength
    && !/[\x00-\x1F\x7F]/.test(value)
    && !/https?:\/\/|www\.|\b[A-Za-z]:\\|(?:^|\s)\/(?:[\w.-]+\/)+[\w.-]*/i.test(value)
    && !/\b(api[_-]?key|token|password|secret|authorization)\b\s*[:=]/i.test(value)
    && !/\bBearer\s/i.test(value);
}

export type OpenPetsIpcMethod =
  | "hello"
  | "status"
  | "app.guide"
  | "app.context"
  | "app.diagnostics"
  | "pets.list"
  | "pets.catalog"
  | "pets.install"
  | "pets.install-local"
  | "pets.remove"
  | "companions.list"
  | "companions.update"
  | "companions.set-primary"
  | "companions.wardrobe.get"
  | "companions.wardrobe.set"
  | "companions.activities.get"
  | "companions.activities.set"
  | "companions.activities.play"
  | "companions.reset-position"
  | "lease.acquire"
  | "lease.heartbeat"
  | "lease.release"
  | "pet.react"
  | "pet.say"
  | "pet.showMedia"
  | "claude.permissionRequest"
  | "plugins.list"
  | "plugins.marketplace"
  | "plugins.inspect"
  | "plugins.install"
  | "plugins.update"
  | "plugins.uninstall"
  | "plugins.set-enabled"
  | "plugins.config.set"
  | "plugins.presenter.set"
  | "plugins.command"
  | "plugins.reset-data"
  | "plugins.load-local"
  | "plugins.reload"
  | "plugins.unload"
  | "plugins.logs"
  | "settings.get"
  | "settings.set"
  | "providers.list"
  | "providers.save"
  | "providers.select"
  | "providers.test"
  | "providers.delete";

export interface OpenPetsIpcRequest {
  readonly id: string;
  readonly version: 1;
  readonly token: string;
  readonly method: OpenPetsIpcMethod;
  readonly params?: unknown;
}

export interface OpenPetsIpcOkResponse<T = unknown> {
  readonly id: string | null;
  readonly ok: true;
  readonly result: T;
}

export interface OpenPetsIpcErrorResponse {
  readonly id: string | null;
  readonly ok: false;
  readonly error: {
    readonly code: string;
    readonly message: string;
  };
}

export type OpenPetsIpcResponse<T = unknown> = OpenPetsIpcOkResponse<T> | OpenPetsIpcErrorResponse;

export function parseIpcResponse<T = unknown>(value: unknown): OpenPetsIpcResponse<T> {
  if (!isRecord(value)) throw new OpenPetsClientError("invalid_response", "IPC response must be an object.");
  if (typeof value.id !== "string" && value.id !== null) throw new OpenPetsClientError("invalid_response", "IPC response id is invalid.");

  if (value.ok === true) {
    return { id: value.id, ok: true, result: value.result as T };
  }

  if (value.ok === false && isRecord(value.error) && typeof value.error.code === "string" && typeof value.error.message === "string") {
    return { id: value.id, ok: false, error: { code: value.error.code, message: value.error.message } };
  }

  throw new OpenPetsClientError("invalid_response", "IPC response shape is invalid.");
}

export function validateReaction(value: string): OpenPetsReaction {
  if (!allowedReactions.includes(value as OpenPetsReaction)) {
    throw new OpenPetsClientError("invalid_reaction", "Invalid OpenPets reaction.");
  }
  return value as OpenPetsReaction;
}

export class OpenPetsClientError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
