import type { PluginSecretsStore } from "../state/plugin-secrets.js";
import { HostProviderService, type HostProviderOperations, type ProviderOperationSnapshot } from "./provider-service.js";
import { byteLength, cloneAndFreeze, isPlainObject, isStrictJsonObject } from "../shared/pet-assistant-json.js";
import type {
  AssistantJsonObject,
  PetAssistantMessage,
  PetAssistantTextModel,
  PetAssistantTextModelRequest,
  PetAssistantTextModelResponse,
  PetAssistantToolCall,
} from "../assistant/pet-assistant-types.js";

export const TEXT_MODEL_DEFAULT_TIMEOUT_MS = 30_000;
export const TEXT_MODEL_MAX_REQUEST_BYTES = 256 * 1024;
export const TEXT_MODEL_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

export type TextModelClientOptions = {
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
  readonly maxRequestBytes?: number;
  readonly maxResponseBytes?: number;
};

const MAX_TOOL_REPLAY_ENTRIES = 64;
const MINIMAX_OPENAI_BASE_URLS = new Set([
  "https://api.minimax.io/v1",
  "https://api-us.minimax.io/v1",
  "https://api.minimaxi.com/v1",
]);

type ToolReplayScope = {
  readonly baseUrl: string;
  readonly model: string;
};

type ToolReplayStore = Map<string, string>;

export class TextModelClient implements PetAssistantTextModel {
  readonly #provider: HostProviderOperations;
  readonly #timeoutMs: number;
  readonly #maxRequestBytes: number;
  readonly #maxResponseBytes: number;
  // Shared across turns on the same client so multi-turn tool history keeps
  // provider-private reasoning_content without adding it to transcripts or archives.
  #toolReplay: ToolReplayStore = new Map();
  #snapshotPromise: Promise<ProviderOperationSnapshot> | null = null;

  constructor(secretsOrProvider: PluginSecretsStore | HostProviderOperations, options: TextModelClientOptions = {}) {
    this.#provider = "snapshot" in secretsOrProvider
      ? secretsOrProvider
      : new HostProviderService(secretsOrProvider, { ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}), timeoutMs: options.timeoutMs });
    this.#timeoutMs = positiveInteger(options.timeoutMs ?? TEXT_MODEL_DEFAULT_TIMEOUT_MS, "text model timeout");
    this.#maxRequestBytes = positiveInteger(options.maxRequestBytes ?? TEXT_MODEL_MAX_REQUEST_BYTES, "text model request limit");
    this.#maxResponseBytes = positiveInteger(options.maxResponseBytes ?? TEXT_MODEL_MAX_RESPONSE_BYTES, "text model response limit");
  }

  async generate(request: PetAssistantTextModelRequest, signal: AbortSignal): Promise<PetAssistantTextModelResponse> {
    validateRequest(request);
    const snapshot = this.#snapshotPromise ??= this.#provider.snapshot("text");
    const provider = await snapshot;
    const model = provider.profile.model;

    if (provider.profile.adapter === "anthropic-text") {
      const body = encodeAnthropicRequest(request, model);
      return decodeAnthropicResponse(await this.#request(provider, "/v1/messages", body, signal));
    }
    const replayScope = getMinimaxReplayScope(provider.profile);
    const body = encodeOpenAiRequest(request, model, replayScope, this.#toolReplay);
    const response = await this.#request(provider, "/chat/completions", body, signal);
    const previousMessage = replayScope ? lastNonSystemOpenAiMessage(request.messages) : null;
    return decodeOpenAiResponse(response, (toolCallResponse, reasoning) => {
      if (!replayScope) {
        return;
      }
      const assistantMessage: PetAssistantMessage = {
        role: "assistant",
        ...(toolCallResponse.text === undefined ? {} : { content: toolCallResponse.text }),
        toolCalls: toolCallResponse.toolCalls,
      };
      const key = toolReplayKey(replayScope, previousMessage, encodeOpenAiMessage(assistantMessage));
      rememberToolReplay(this.#toolReplay, key, reasoning);
    });
  }

  async #request(snapshot: ProviderOperationSnapshot, path: string, body: AssistantJsonObject, signal: AbortSignal): Promise<unknown> {
    let serialized: string;
    try { serialized = JSON.stringify(body); } catch { throw new Error("Text model request is not JSON-compatible."); }
    if (byteLength(serialized) > this.#maxRequestBytes) throw new Error("Text model request is too large.");
    try { return await this.#provider.json(snapshot, path, body, signal, this.#maxResponseBytes); }
    catch (error) {
      const code = error && typeof error === "object" && "code" in error ? (error as { code?: unknown }).code : undefined;
      if (code === "provider.cancelled") throw new Error("Text model request was cancelled.");
      if (code === "provider.timeout") throw new Error("Text model request timed out.");
      throw error;
    }
  }

  /** Pet Assistant calls this once per turn so settings edits cannot change a turn mid-loop. */
  async beginOperation(): Promise<TextModelClient> {
    const operation = new TextModelClient(this.#provider, { timeoutMs: this.#timeoutMs, maxRequestBytes: this.#maxRequestBytes, maxResponseBytes: this.#maxResponseBytes });
    operation.#toolReplay = this.#toolReplay;
    operation.#snapshotPromise = this.#provider.snapshot("text");
    await operation.#snapshotPromise;
    return operation;
  }
}

export function createTextModelClient(secrets: PluginSecretsStore, options?: TextModelClientOptions): TextModelClient {
  return new TextModelClient(secrets, options);
}

function encodeOpenAiRequest(
  request: PetAssistantTextModelRequest,
  model: string,
  replayScope: ToolReplayScope | null,
  replayStore: ToolReplayStore,
): AssistantJsonObject {
  let previousNonSystem: AssistantJsonObject | null = null;
  const messages = request.messages.map((message) => {
    const encoded = encodeOpenAiMessage(message);
    let wireMessage = encoded;
    if (replayScope && message.role === "assistant" && message.toolCalls && message.toolCalls.length > 0) {
      const key = toolReplayKey(replayScope, previousNonSystem, encoded);
      const savedReasoning = readToolReplay(replayStore, key);
      if (savedReasoning !== undefined) {
        wireMessage = { ...encoded, reasoning_content: savedReasoning };
      }
    }
    if (message.role !== "system") {
      previousNonSystem = encoded;
    }
    return wireMessage;
  });

  const payload: AssistantJsonObject = {
    model,
    messages,
  };
  if (request.tools.length > 0) {
    payload.tools = request.tools.map((tool) => ({
      type: "function",
      function: { name: tool.name, description: tool.description, parameters: tool.inputSchema },
    }));
  }
  return payload;
}

function getMinimaxReplayScope(profile: ProviderOperationSnapshot["profile"]): ToolReplayScope | null {
  if (profile.adapter !== "openai-compatible-text") {
    return null;
  }
  const normalizedBaseUrl = normalizeBaseUrl(profile.baseUrl);
  if (!normalizedBaseUrl || !MINIMAX_OPENAI_BASE_URLS.has(normalizedBaseUrl)) {
    return null;
  }
  return { baseUrl: normalizedBaseUrl, model: profile.model };
}

function normalizeBaseUrl(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  try {
    const parsed = new URL(value);
    const pathname = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin}${pathname}`;
  } catch {
    return value.replace(/\/+$/, "");
  }
}

function lastNonSystemOpenAiMessage(messages: readonly PetAssistantMessage[]): AssistantJsonObject | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message && message.role !== "system") {
      return encodeOpenAiMessage(message);
    }
  }
  return null;
}

function toolReplayKey(
  scope: ToolReplayScope,
  previousMessage: AssistantJsonObject | null,
  assistantMessage: AssistantJsonObject,
): string {
  return JSON.stringify([scope.baseUrl, scope.model, previousMessage, assistantMessage]);
}

function rememberToolReplay(store: ToolReplayStore, key: string, reasoning: string): void {
  store.delete(key);
  store.set(key, reasoning);
  while (store.size > MAX_TOOL_REPLAY_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey === undefined) {
      break;
    }
    store.delete(oldestKey);
  }
}

function readToolReplay(store: ToolReplayStore, key: string): string | undefined {
  const reasoning = store.get(key);
  if (reasoning === undefined) {
    return undefined;
  }
  // Keep recently replayed turns warm while evicting older turns first.
  store.delete(key);
  store.set(key, reasoning);
  return reasoning;
}

function encodeOpenAiMessage(message: PetAssistantMessage): AssistantJsonObject {
  if (message.role === "system" || message.role === "user") {
    return { role: message.role, content: message.content };
  }
  if (message.role === "assistant") {
    return {
      role: "assistant",
      content: message.content ?? null,
      ...(message.toolCalls
        ? {
            tool_calls: message.toolCalls.map((call) => ({
              id: call.id,
              type: "function",
              function: { name: call.name, arguments: JSON.stringify(call.arguments) },
            })),
          }
        : {}),
    };
  }
  return { role: "tool", tool_call_id: message.toolCallId, name: message.name, content: JSON.stringify(message.result) };
}

function encodeAnthropicRequest(request: PetAssistantTextModelRequest, model: string): AssistantJsonObject {
  const system = request.messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n\n");
  const encodedMessages = encodeAnthropicMessages(
    request.messages.filter((message): message is Exclude<PetAssistantMessage, { readonly role: "system" }> => message.role !== "system"),
  );
  const payload: AssistantJsonObject = {
    model,
    max_tokens: 4096,
    ...(system ? { system } : {}),
    messages: encodedMessages,
  };
  if (request.tools.length > 0) {
    payload.tools = request.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.inputSchema,
    }));
  }
  return payload;
}

/**
 * Anthropic requires all `tool_result` blocks responding to one `tool_use` turn
 * to be grouped inside a single `role: "user"` message rather than consecutive
 * user messages.
 */
function encodeAnthropicMessages(
  messages: readonly Exclude<PetAssistantMessage, { readonly role: "system" }>[],
): AssistantJsonObject[] {
  const encoded: AssistantJsonObject[] = [];
  let pendingToolResults: AssistantJsonObject[] = [];
  const flushToolResults = () => {
    if (pendingToolResults.length === 0) return;
    encoded.push({ role: "user", content: pendingToolResults });
    pendingToolResults = [];
  };

  for (const message of messages) {
    if (message.role === "tool") {
      pendingToolResults.push({
        type: "tool_result",
        tool_use_id: message.toolCallId,
        content: JSON.stringify(message.result),
        ...(message.result.status === "completed" ? {} : { is_error: true }),
      });
      continue;
    }
    flushToolResults();
    if (message.role === "user") {
      encoded.push({ role: "user", content: message.content });
      continue;
    }
    if (message.toolCalls) {
      const content: AssistantJsonObject[] = [];
      if (message.content !== undefined && message.content !== "") {
        content.push({ type: "text", text: message.content });
      }
      for (const call of message.toolCalls) {
        content.push({ type: "tool_use", id: call.id, name: call.name, input: call.arguments });
      }
      encoded.push({ role: "assistant", content });
    } else {
      encoded.push({ role: "assistant", content: message.content });
    }
  }

  flushToolResults();
  return encoded;
}

function decodeOpenAiResponse(
  value: unknown,
  rememberToolReasoning: (
    response: Extract<PetAssistantTextModelResponse, { readonly type: "tool-calls" }>,
    reasoning: string,
  ) => void,
): PetAssistantTextModelResponse {
  const root = record(value, "Text model returned an invalid OpenAI response.");
  if (!Array.isArray(root.choices) || root.choices.length !== 1) throw new Error("Text model returned an invalid OpenAI response.");
  const choice = record(root.choices[0], "Text model returned an invalid OpenAI choice.");
  const message = record(choice.message, "Text model returned an invalid OpenAI message.");
  if (message.content !== undefined && message.content !== null && typeof message.content !== "string") throw new Error("Text model returned invalid OpenAI message content.");
  const rawCalls = message.tool_calls;
  if (rawCalls !== undefined && rawCalls !== null) {
    if (!Array.isArray(rawCalls)) throw new Error("Text model returned invalid OpenAI tool calls.");
    if (rawCalls.length > 0) {
      const toolCalls = decodeOpenAiToolCalls(rawCalls);
      const decoded: Extract<PetAssistantTextModelResponse, { readonly type: "tool-calls" }> = {
        type: "tool-calls",
        ...(message.content === undefined || message.content === null || message.content === "" ? {} : { text: message.content }),
        toolCalls,
      };
      if (typeof message.reasoning_content === "string" && message.reasoning_content !== "") {
        rememberToolReasoning(decoded, message.reasoning_content);
      }
      return decoded;
    }
  }
  if (typeof message.content !== "string" || message.content.trim() === "") throw new Error("Text model returned no assistant text.");
  return { type: "text", text: message.content };
}

function decodeOpenAiToolCalls(value: readonly unknown[]): readonly PetAssistantToolCall[] {
  const ids = new Set<string>();
  return value.map((entry) => {
    const call = record(entry, "Text model returned an invalid OpenAI tool call.");
    if (typeof call.id !== "string" || call.id.trim() === "" || ids.has(call.id)) throw new Error("Text model returned missing or duplicate tool-call ids.");
    const fn = record(call.function, "Text model returned an invalid OpenAI function call.");
    if (typeof fn.name !== "string" || fn.name.trim() === "" || typeof fn.arguments !== "string") throw new Error("Text model returned malformed tool-call arguments.");
    const args = parseArguments(fn.arguments);
    ids.add(call.id);
    return Object.freeze({ id: call.id, name: fn.name, arguments: args });
  });
}

function decodeAnthropicResponse(value: unknown): PetAssistantTextModelResponse {
  const root = record(value, "Text model returned an invalid Anthropic response.");
  if (!Array.isArray(root.content) || root.content.length === 0) throw new Error("Text model returned an invalid Anthropic response.");
  let text = "";
  let hasText = false;
  const calls: PetAssistantToolCall[] = [];
  const ids = new Set<string>();
  for (const entry of root.content) {
    const block = record(entry, "Text model returned an invalid Anthropic content block.");
    if (block.type === "text") {
      if (typeof block.text !== "string") throw new Error("Text model returned malformed Anthropic text.");
      hasText = true;
      text += block.text;
    } else if (block.type === "tool_use") {
      if (typeof block.id !== "string" || block.id.trim() === "" || ids.has(block.id) || typeof block.name !== "string" || block.name.trim() === "") throw new Error("Text model returned missing or duplicate tool-call ids.");
      if (!isPlainObject(block.input)) throw new Error("Text model returned malformed tool-call arguments.");
      ids.add(block.id);
      calls.push(Object.freeze({ id: block.id, name: block.name, arguments: cloneAndFreeze(block.input) }));
    } else if (block.type === "thinking" || block.type === "redacted_thinking") {
      // Adaptive-thinking models may include private reasoning before the reply.
      continue;
    } else {
      throw new Error("Text model returned an unsupported Anthropic content block.");
    }
  }
  if (calls.length > 0) return { type: "tool-calls", ...(hasText ? { text } : {}), toolCalls: Object.freeze(calls) };
  if (text.trim() === "") throw new Error("Text model returned no assistant text.");
  return { type: "text", text };
}

function validateRequest(request: PetAssistantTextModelRequest): void {
  if (!request || !Array.isArray(request.messages) || !Array.isArray(request.tools)) throw new Error("Text model request is malformed.");
  for (const message of request.messages) {
    if (!message || typeof message !== "object") throw new Error("Text model request contains a malformed message.");
    if (message.role === "system" || message.role === "user") {
      if (typeof message.content !== "string") throw new Error("Text model request contains malformed message content.");
    } else if (message.role === "assistant") {
      if (message.content !== undefined && typeof message.content !== "string") throw new Error("Text model request contains malformed assistant content.");
      const ids = new Set<string>();
      for (const call of message.toolCalls ?? []) validateCall(call, ids);
    } else if (message.role === "tool") {
      if (typeof message.toolCallId !== "string" || message.toolCallId.trim() === "" || typeof message.name !== "string" || message.name.trim() === "") throw new Error("Text model request contains malformed tool result.");
      if (!isStrictJsonObject(message.result)) throw new Error("Text model request contains malformed tool result.");
    } else throw new Error("Text model request contains an unsupported message role.");
  }
  for (const tool of request.tools) {
    if (!tool || typeof tool.name !== "string" || tool.name.trim() === "" || typeof tool.description !== "string" || !isStrictJsonObject(tool.inputSchema)) throw new Error("Text model request contains a malformed tool.");
  }
}

function validateCall(call: PetAssistantToolCall, ids: Set<string>): void {
  if (!call || typeof call.id !== "string" || call.id.trim() === "" || ids.has(call.id) || typeof call.name !== "string" || call.name.trim() === "" || !isStrictJsonObject(call.arguments)) throw new Error("Text model request contains malformed or duplicate tool calls.");
  ids.add(call.id);
}

function parseArguments(value: string): AssistantJsonObject {
  if (value.trim() === "") {
    return Object.freeze({});
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("Text model returned malformed tool-call arguments.");
  }
  if (!isPlainObject(parsed)) throw new Error("Text model returned malformed tool-call arguments.");
  return cloneAndFreeze(parsed);
}

function record(value: unknown, message: string): Record<string, unknown> {
  if (!isPlainObject(value)) throw new Error(message);
  return value;
}

function positiveInteger(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 1) throw new Error(`Invalid ${label}.`);
  return value;
}
