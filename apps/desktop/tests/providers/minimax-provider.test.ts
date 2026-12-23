import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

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
    ["m4-cn", "https://api.minimaxi.com/v1", "MiniMax-M4", true],
    ["custom", "https://example.org/v1", "MiniMax-M4", false],
    ["m3-global", "https://api.minimax.io/v1", "MiniMax-M3", false],
  ] as const) {
    createProviderProfile({ id, label: id, adapter: "openai-compatible-text", baseUrl, model, secretRef: "minimax" });
    selectProviderProfile("text", id);
    const user = { role: "user", content: "Check the time" } as const;
    const tool = { name: "clock", description: "Read the time", inputSchema: { type: "object" } };
    const signal = new AbortController().signal;
    let expectField = false;
    const client = new TextModelClient(secrets, { fetchImpl: async (url, init) => {
      assert.equal(String(url), baseUrl + "/chat/completions");
      const body = JSON.parse(String(init?.body));
      assert.equal(body.model, model);
      if (body.messages.length === 1) {
        return Response.json({ choices: [{ message: {
          role: "assistant", content: null, reasoning_content: "fixture-only",
          tool_calls: [{ id: "clock-1", type: "function", function: { name: "clock", arguments: "{}" } }],
        } }] });
      }
      const assistant = body.messages[1];
      assert.equal(assistant.tool_calls[0].id, "clock-1");
      assert.equal(assistant.reasoning_content, expectField ? "fixture-only" : undefined);
      return Response.json({ choices: [{ message: { content: "Done" } }] });
    } });
    const operation = await client.beginOperation();
    const step = await operation.generate({ messages: [user], tools: [tool] }, signal);
    assert.deepEqual(step, { type: "tool-calls", toolCalls: [{ id: "clock-1", name: "clock", arguments: {} }] });
    if (step.type !== "tool-calls") throw new Error("Expected a tool call");
    const followUp = { tools: [tool], messages: [user,
      { role: "assistant", toolCalls: step.toolCalls },
      { role: "tool", toolCallId: "clock-1", name: "clock", result: { status: "completed", result: { time: "12:00" } } },
    ] } as const;
    expectField = expectsReplay;
    assert.deepEqual(await operation.generate(followUp, signal), { type: "text", text: "Done" });
    // Even an identical call id in a different turn cannot reuse private provider data.
    expectField = false;
    assert.deepEqual(await (await client.beginOperation()).generate(followUp, signal), { type: "text", text: "Done" });
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
console.log("MiniMax preset, persistence and 48 serialized provider requests verified.");
