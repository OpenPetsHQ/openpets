import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { PetAssistantService } from "../../src/assistant/pet-assistant-service.js";
import type { PetAssistantCapabilityRuntime } from "../../src/assistant/pet-assistant-types.js";
import { PluginAiGateway } from "../../src/plugins/plugin-ai-gateway.js";
import { HostProviderService } from "../../src/providers/provider-service.js";
import { TextModelClient } from "../../src/providers/text-model-client.js";
import { createProviderProfile, getPluginPlatformSettings, initializePluginPlatformSettings, providerPresets, selectProviderProfile } from "../../src/state/plugin-platform-settings.js";
import type { PluginSecretsStore } from "../../src/state/plugin-secrets.js";

const directory = mkdtempSync(join(tmpdir(), "openpets-minimax-provider-"));
const secrets = { get: async () => "test-key" } as unknown as PluginSecretsStore;
let captures = 0;
try {
  initializePluginPlatformSettings(directory);
  const preset = providerPresets.find((item) => item.id === "minimax-chat");
  assert.equal(preset?.model, "MiniMax-M3.1-Flash");

  for (const host of ["api.minimax.io", "api.minimaxi.com"]) {
    for (const adapter of ["openai-compatible-text", "anthropic-text"] as const) {
      for (const model of ["MiniMax-M3.1-Flash", "MiniMax-M3", "MiniMax-M2.7", "custom-model"]) {
        const anthropic = adapter === "anthropic-text";
        const id = `profile-${captures}`;
        const baseUrl = `https://${host}/${anthropic ? "anthropic" : "v1"}`;
        createProviderProfile({ id, label: "MiniMax", adapter, model, baseUrl, secretRef: "minimax" });
        selectProviderProfile("text", id);
        // Reopening persisted profiles must not replace explicit model selections.
        initializePluginPlatformSettings(directory);
        assert.equal(getPluginPlatformSettings().profiles[id]?.model, model);
        const provider = new HostProviderService(secrets, { fetchImpl: async (input, init) => {
          captures += 1;
          assert.equal(String(input), `${baseUrl}${anthropic ? "/v1/messages" : "/chat/completions"}`);
          const headers = new Headers(init?.headers);
          assert.equal(headers.get(anthropic ? "x-api-key" : "authorization"), anthropic ? "test-key" : "Bearer test-key");
          const body = JSON.parse(String(init?.body));
          assert.equal(body.model, model);
          for (const field of ["thinking", "reasoning_effort", "output_config", "service_tier", "reasoning_split"]) {
            assert.equal(field in body, false, `${field} must use provider defaults`);
          }
          if (body.stream) {
            const event = anthropic ? { type: "content_block_delta", delta: { type: "text_delta", text: "hello" } } : { choices: [{ delta: { content: "hello" } }] };
            return new Response(`data: ${JSON.stringify(event)}\n\n`, { status: 200 });
          }
          return new Response(JSON.stringify(anthropic
            ? { content: [{ type: "thinking", thinking: "private reasoning", signature: "test" }, { type: "redacted_thinking", data: "opaque" }, { type: "text", text: "hello" }] }
            : { choices: [{ message: { reasoning_content: "private reasoning", content: "hello" } }] }), { status: 200 });
        } });
        const gateway = new PluginAiGateway(provider);
        assert.equal((await gateway.complete({ messages: [{ role: "user", content: "hi" }] })).text, "hello");
        assert.equal((await gateway.stream({ messages: [{ role: "user", content: "hi" }] }, () => undefined)).text, "hello");
        const client = new TextModelClient(provider);
        assert.deepEqual(await client.generate({ messages: [{ role: "user", content: "hi" }], tools: [] }, new AbortController().signal), { type: "text", text: "hello" });
      }
    }
  }
  assert.equal(captures, 48);

  for (const [id, baseUrl, model, expectsReplay] of [
    ["m4-global", "https://api.minimax.io/v1", "MiniMax-M4", true],
    ["m4-us", "https://api-us.minimax.io/v1", "MiniMax-M4", true],
    ["m4-highspeed-us", "https://api-us.minimax.io/v1", "MiniMax-M4-Highspeed", true],
    ["m4-cn", "https://api.minimaxi.com/v1", "MiniMax-M4", true],
    ["flash-global", "https://api.minimax.io/v1", "MiniMax-M3.1-Flash", true],
    ["custom", "https://example.org/v1", "MiniMax-M4", false],
  ] as const) {
    createProviderProfile({ id, label: id, adapter: "openai-compatible-text", baseUrl, model, secretRef: "minimax" });
    selectProviderProfile("text", id);
    const user = { role: "user", content: "Check the time" } as const;
    const otherUser = { role: "user", content: "Check the weather" } as const;
    const tool = { name: "clock", description: "Read the time", inputSchema: { type: "object" } };
    const signal = new AbortController().signal;
    let expectedReasoning: string | undefined;
    const client = new TextModelClient(secrets, {
      fetchImpl: async (url, init) => {
        assert.equal(String(url), `${baseUrl}/chat/completions`);
        const body = JSON.parse(String(init?.body)) as {
          model: string;
          messages: Array<{
            role: string;
            reasoning_content?: string;
            tool_calls?: Array<{ id: string }>;
          }>;
        };
        assert.equal(body.model, model);
        if (body.messages.length === 1) {
          return Response.json({
            choices: [
              {
                message: {
                  role: "assistant",
                  content: null,
                  reasoning_content: "fixture-only",
                  tool_calls: [{ id: "clock-1", type: "function", function: { name: "clock", arguments: "{}" } }],
                },
              },
            ],
          });
        }
        const assistant = body.messages.find((entry) => entry.role === "assistant" && entry.tool_calls);
        assert.equal(assistant?.tool_calls?.[0]?.id, "clock-1");
        assert.equal(assistant?.reasoning_content, expectedReasoning);
        return Response.json({ choices: [{ message: { content: "Done" } }] });
      },
    });
    const operation = await client.beginOperation();
    const step = await operation.generate({ messages: [user], tools: [tool] }, signal);
    assert.deepEqual(step, { type: "tool-calls", toolCalls: [{ id: "clock-1", name: "clock", arguments: {} }] });
    if (step.type !== "tool-calls") throw new Error("Expected a tool call");
    const followUp = {
      tools: [tool],
      messages: [
        user,
        { role: "assistant", toolCalls: step.toolCalls },
        { role: "tool", toolCallId: "clock-1", name: "clock", result: { status: "completed", result: { time: "12:00" } } },
      ],
    } as const;
    expectedReasoning = expectsReplay ? "fixture-only" : undefined;
    assert.deepEqual(await operation.generate(followUp, signal), { type: "text", text: "Done" });

    // A later turn in the same conversation keeps reasoning_content even with a fresh operation and shifted indices.
    const nextTurnFollowUp = {
      tools: [tool],
      messages: [
        { role: "system", content: "Updated time prompt" },
        { role: "user", content: "Earlier archived message" },
        ...followUp.messages,
        { role: "assistant", content: "Done" },
        { role: "user", content: "And in Tokyo?" },
      ],
    } as const;
    assert.deepEqual(await (await client.beginOperation()).generate(nextTurnFollowUp, signal), { type: "text", text: "Done" });

    // A different conversation prompt cannot reuse private reasoning even if it collides on tool_call_id.
    expectedReasoning = undefined;
    const unrelatedConversation = {
      tools: [tool],
      messages: [
        otherUser,
        { role: "assistant", toolCalls: step.toolCalls },
        { role: "tool", toolCallId: "clock-1", name: "clock", result: { status: "completed", result: { time: "12:00" } } },
      ],
    } as const;
    assert.deepEqual(await (await client.beginOperation()).generate(unrelatedConversation, signal), { type: "text", text: "Done" });
  }

  // End-to-end PetAssistantService check: multi-turn history replays reasoning_content without exposing it in transcripts.
  createProviderProfile({
    id: "m4-service",
    label: "MiniMax M4 Service",
    adapter: "openai-compatible-text",
    baseUrl: "https://api.minimax.io/v1",
    model: "MiniMax-M4",
    secretRef: "minimax",
  });
  selectProviderProfile("text", "m4-service");
  const servicePayloads: Array<Array<{ role: string; reasoning_content?: string; tool_calls?: Array<{ id: string }> }>> = [];
  let serviceCall = 0;
  const serviceClient = new TextModelClient(secrets, {
    fetchImpl: async (_url, init) => {
      serviceCall += 1;
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; reasoning_content?: string; tool_calls?: Array<{ id: string }> }>;
      };
      servicePayloads.push(body.messages);
      if (serviceCall === 1) {
        return Response.json({
          choices: [
            {
              message: {
                role: "assistant",
                content: "",
                reasoning_content: "turn-1-thought",
                tool_calls: [{ id: "clock-turn-1", type: "function", function: { name: "clock_read", arguments: "{}" } }],
              },
            },
          ],
        });
      }
      if (serviceCall === 2) {
        return Response.json({ choices: [{ message: { content: "It is 12:00." } }] });
      }
      return Response.json({ choices: [{ message: { content: "Tokyo is 20:00." } }] });
    },
  });
  const handle = Object.freeze({});
  const runtime: PetAssistantCapabilityRuntime = {
    snapshot: () => ({
      capabilities: [
        {
          pluginId: "clock",
          capability: { id: "read", description: "Read current time", inputSchema: { type: "object" } },
          handle,
        },
      ],
    }),
    execute: () => ({ ok: true, result: { time: "12:00" } }),
  };
  let tick = 0;
  const assistant = new PetAssistantService(serviceClient, runtime, {
    now: () => new Date(Date.UTC(2026, 11, 23, 12, tick++, 0)),
  });
  const transcripts: unknown[] = [];
  assistant.subscribe((event) => {
    if (event.type === "transcript") transcripts.push(event.message);
  });

  const turn1 = await assistant.startTurn("conv-1", "Check the time");
  assert.equal(turn1.status, "completed");
  assert.equal(turn1.response, "It is 12:00.");
  const turn2 = await assistant.startTurn("conv-1", "What about Tokyo?");
  assert.equal(turn2.status, "completed");
  assert.equal(turn2.response, "Tokyo is 20:00.");

  assert.equal(servicePayloads.length, 3);
  const turn1Step2Assistant = servicePayloads[1]?.find((entry) => entry.role === "assistant" && entry.tool_calls);
  const turn2Step1Assistant = servicePayloads[2]?.find((entry) => entry.role === "assistant" && entry.tool_calls);
  assert.equal(turn1Step2Assistant?.reasoning_content, "turn-1-thought");
  assert.equal(turn2Step1Assistant?.reasoning_content, "turn-1-thought");
  assert.equal(JSON.stringify(transcripts).includes("turn-1-thought"), false);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
console.log("MiniMax preset, persistence and 48 serialized provider requests verified.");
