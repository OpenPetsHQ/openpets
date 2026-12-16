import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { TextModelClient } from "../../src/providers/text-model-client.js";
import { initializePluginPlatformSettings, updateProviderProfile } from "../../src/state/plugin-platform-settings.js";
import { configureProvider } from "./provider-test-helpers.js";
import type { PluginSecretsStore } from "../../src/state/plugin-secrets.js";

const userDataPath = mkdtempSync(join(tmpdir(), "openpets-text-model-client-"));
const secrets = { get: async () => "test-key" } as unknown as PluginSecretsStore;
let calls: Array<{ input: string; init?: RequestInit }> = [];

try {
  initializePluginPlatformSettings(userDataPath);
  configureProvider({ id: "text-test", label: "Text test", adapter: "openai-compatible-text", model: "test-model", baseUrl: "https://provider.test/v1", secretRef: "text-test" }, "text");

  const openAi = new TextModelClient(secrets, { fetchImpl: async (input, init) => {
    calls.push({ input: String(input), init });
    return new Response(JSON.stringify({ choices: [{ message: { content: "Planning the focus session.", tool_calls: [{ id: "call-1", type: "function", function: { name: "op_tool", arguments: '{"minutes":25}' } }] } }] }), { status: 200 });
  } });
  const toolResponse = await openAi.generate({ messages: [
    { role: "system", content: "Fixed host rules." },
    { role: "system", content: "Curated context." },
    { role: "system", content: "Personality style." },
    { role: "user", content: "start" },
  ], tools: [{ name: "op_tool", description: "Start", inputSchema: { type: "object" } }] }, new AbortController().signal);
  assert.deepEqual(toolResponse, { type: "tool-calls", text: "Planning the focus session.", toolCalls: [{ id: "call-1", name: "op_tool", arguments: { minutes: 25 } }] });
  assert.equal(calls[0]?.input, "https://provider.test/v1/chat/completions");
  const openAiInitialBody = JSON.parse(String(calls[0]?.init?.body)) as { messages: Array<{ role: string; content: string }> };
  assert.deepEqual(openAiInitialBody.messages.filter((message) => message.role === "system").map((message) => message.content), ["Fixed host rules.", "Curated context.", "Personality style."]);

  let snapshotCalls = 0;
  const snapshotUrls: string[] = [];
  const snapshotClient = new TextModelClient(secrets, { fetchImpl: async (input) => {
    snapshotUrls.push(String(input));
    snapshotCalls += 1;
    if (snapshotCalls === 1) updateProviderProfile("text-test", { baseUrl: "https://changed.test/v1" });
    return new Response(JSON.stringify({ choices: [{ message: { content: `step-${snapshotCalls}` } }] }), { status: 200 });
  } });
  await snapshotClient.generate({ messages: [{ role: "user", content: "one" }], tools: [] }, new AbortController().signal);
  await snapshotClient.generate({ messages: [{ role: "user", content: "two" }], tools: [] }, new AbortController().signal);
  assert.equal(snapshotCalls, 2);
  assert.deepEqual(snapshotUrls, ["https://provider.test/v1/chat/completions", "https://provider.test/v1/chat/completions"]);

  calls = [];
  await openAi.generate({ messages: [
    { role: "assistant", content: "Planning the focus session.", toolCalls: [{ id: "call-1", name: "op_tool", arguments: { minutes: 25 } }] },
    { role: "tool", toolCallId: "call-1", name: "op_tool", result: { status: "completed", result: { started: true } } },
  ], tools: [] }, new AbortController().signal);
  const openAiBody = JSON.parse(String(calls[0]?.init?.body)) as { messages: Array<Record<string, unknown>>; tools?: unknown };
  assert.equal(openAiBody.messages[0]?.content, "Planning the focus session.");
  assert.equal((openAiBody.messages[0]?.tool_calls as Array<{ id: string }>)[0]?.id, "call-1");
  assert.equal(openAiBody.messages[1]?.tool_call_id, "call-1");
  assert.equal("tools" in openAiBody, false, "empty tools array is omitted from OpenAI-compatible requests");

  // OpenAI-compatible providers often emit tool_calls: null or [] on text turns and "" for zero-arg tool arguments.
  const openAiCompat = new TextModelClient(secrets, {
    fetchImpl: async () => new Response(JSON.stringify({ choices: [{ message: { content: "Plain reply.", tool_calls: [] } }] }), { status: 200 }),
  });
  assert.deepEqual(
    await openAiCompat.generate({ messages: [{ role: "user", content: "hi" }], tools: [] }, new AbortController().signal),
    { type: "text", text: "Plain reply." },
  );
  const openAiNullCalls = new TextModelClient(secrets, {
    fetchImpl: async () => new Response(JSON.stringify({ choices: [{ message: { content: "Null calls reply.", tool_calls: null } }] }), { status: 200 }),
  });
  assert.deepEqual(
    await openAiNullCalls.generate({ messages: [{ role: "user", content: "hi" }], tools: [] }, new AbortController().signal),
    { type: "text", text: "Null calls reply." },
  );
  const openAiEmptyArgs = new TextModelClient(secrets, {
    fetchImpl: async () => new Response(JSON.stringify({ choices: [{ message: { content: "", tool_calls: [{ id: "empty-args", type: "function", function: { name: "op_tool", arguments: "" } }] } }] }), { status: 200 }),
  });
  assert.deepEqual(
    await openAiEmptyArgs.generate({ messages: [{ role: "user", content: "status" }], tools: [] }, new AbortController().signal),
    { type: "tool-calls", toolCalls: [{ id: "empty-args", name: "op_tool", arguments: {} }] },
  );

  configureProvider({ id: "anthropic-test", label: "Anthropic test", adapter: "anthropic-text", model: "claude-test", baseUrl: "https://anthropic.test", secretRef: "anthropic-test" }, "text");
  calls = [];
  const anthropic = new TextModelClient(secrets, { fetchImpl: async (input, init) => {
    calls.push({ input: String(input), init });
    return new Response(JSON.stringify({ content: [{ type: "text", text: "Preparing." }, { type: "tool_use", id: "anthropic-call", name: "op_tool", input: { minutes: 5 } }] }), { status: 200 });
  } });
  const anthropicResponse = await anthropic.generate({ messages: [
    { role: "system", content: "Fixed host rules." },
    { role: "system", content: "Curated context." },
    { role: "system", content: "Personality style." },
    { role: "assistant", content: "Previous thought.", toolCalls: [{ id: "previous", name: "op_tool", arguments: {} }] },
    { role: "tool", toolCallId: "previous", name: "op_tool", result: { status: "completed", result: { started: true } } },
  ], tools: [] }, new AbortController().signal);
  assert.deepEqual(anthropicResponse, { type: "tool-calls", text: "Preparing.", toolCalls: [{ id: "anthropic-call", name: "op_tool", arguments: { minutes: 5 } }] });
  const anthropicBody = JSON.parse(String(calls[0]?.init?.body)) as {
    system: string;
    tools?: unknown;
    messages: Array<{ role: string; content: Array<{ type?: string; tool_use_id?: string; text?: string }> }>;
  };
  assert.equal(anthropicBody.system, "Fixed host rules.\n\nCurated context.\n\nPersonality style.");
  assert.equal("tools" in anthropicBody, false, "empty tools array is omitted from Anthropic requests");
  assert.equal(anthropicBody.messages[0]?.content[0]?.text, "Previous thought.");
  assert.equal(anthropicBody.messages[1]?.content[0]?.tool_use_id, "previous");

  // Consecutive tool results are grouped into one user message for Anthropic Messages API compliance.
  calls = [];
  await anthropic.generate({
    messages: [
      { role: "user", content: "Do two things." },
      {
        role: "assistant",
        content: "",
        toolCalls: [
          { id: "tool-1", name: "op_first", arguments: {} },
          { id: "tool-2", name: "op_second", arguments: {} },
        ],
      },
      { role: "tool", toolCallId: "tool-1", name: "op_first", result: { status: "completed", result: { ok: true } } },
      { role: "tool", toolCallId: "tool-2", name: "op_second", result: { status: "rejected", reason: "bad input" } },
    ],
    tools: [{ name: "op_first", description: "First", inputSchema: { type: "object", properties: {} } }],
  }, new AbortController().signal);
  const groupedBody = JSON.parse(String(calls[0]?.init?.body)) as {
    messages: Array<{ role: string; content: Array<{ type: string; tool_use_id?: string; is_error?: boolean }> }>;
  };
  assert.equal(groupedBody.messages.length, 3, "two consecutive tool results must merge into one user message");
  assert.equal(groupedBody.messages[1]?.content.some((block) => block.type === "text"), false, "empty assistant text block must be omitted");
  assert.equal(groupedBody.messages[2]?.role, "user");
  assert.deepEqual(
    groupedBody.messages[2]?.content.map((block) => ({ type: block.type, id: block.tool_use_id, isError: block.is_error ?? false })),
    [
      { type: "tool_result", id: "tool-1", isError: false },
      { type: "tool_result", id: "tool-2", isError: true },
    ],
  );

  const malformed = new TextModelClient(secrets, { fetchImpl: async () => new Response(JSON.stringify({ content: [{ type: "tool_use", id: "", name: "op_tool", input: {} }] }), { status: 200 }) });
  await assert.rejects(() => malformed.generate({ messages: [{ role: "user", content: "start" }], tools: [] }, new AbortController().signal), /missing or duplicate tool-call ids/);

  const failed = new TextModelClient(secrets, { fetchImpl: async () => new Response("no", { status: 503 }) });
  await assert.rejects(() => failed.generate({ messages: [{ role: "user", content: "start" }], tools: [] }, new AbortController().signal), /HTTP 503/);

  const oversized = new TextModelClient(secrets, { maxRequestBytes: 10 });
  await assert.rejects(() => oversized.generate({ messages: [{ role: "user", content: "start" }], tools: [] }, new AbortController().signal), /request is too large/);

  const caller = new AbortController();
  const cancelled = new TextModelClient(secrets, { fetchImpl: async () => new Promise<Response>(() => undefined) });
  const pending = cancelled.generate({ messages: [{ role: "user", content: "start" }], tools: [] }, caller.signal);
  caller.abort();
  await assert.rejects(() => pending, /cancelled/);

  const timedOut = new TextModelClient(secrets, { timeoutMs: 5, fetchImpl: async () => new Promise<Response>(() => undefined) });
  await assert.rejects(() => timedOut.generate({ messages: [{ role: "user", content: "start" }], tools: [] }, new AbortController().signal), /timed out/);
} finally {
  rmSync(userDataPath, { recursive: true, force: true });
}

console.log("text-model-client tests passed.");
