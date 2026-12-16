import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { PluginService } from "../../src/plugins/plugin-service.js";
import { PluginStateStore } from "../../src/plugins/plugin-state.js";
import type { PluginAssistantCapability, PluginAssistantCapabilityExecutionOutcome, PluginAssistantCapabilityHandle } from "../../src/plugins/plugin-sdk-assistant.js";
import type { PluginRuntime } from "../../src/plugins/plugin-runtime.js";
import { beforePetAssistantConversationSwitch, getPetAssistantConversationController, getPetAssistantService, holdPetAssistantConversationSwitch, isPetAssistantConversationSwitching, onPetAssistantConversationControllerChange, selectPetAssistantConversation, startPetAssistantHost, stopPetAssistantHost } from "../../src/assistant/pet-assistant-host.js";
import { PrimaryCompanionSelection } from "../../src/app/primary-companion-selection.js";
import { defaultPetAssistantPersonality } from "../../src/assistant/pet-assistant-personality.js";
import type { CompanionSnapshot } from "../../src/state/companion-state.js";
import { petAssistantToolName } from "../../src/assistant/pet-assistant-tools.js";
import { initializePluginPlatformSettings, createProviderProfile, selectProviderProfile } from "../../src/state/plugin-platform-settings.js";
import type { PluginSecretsStore } from "../../src/state/plugin-secrets.js";

const userDataPath = mkdtempSync(join(tmpdir(), "openpets-pet-assistant-host-"));
const previousFetch = globalThis.fetch;
const pluginHandle = Object.freeze({ registration: "focus-start" }) as unknown as PluginAssistantCapabilityHandle;
let receivedHandle: PluginAssistantCapabilityHandle | undefined;
let receivedInput: unknown;

const capability: PluginAssistantCapability = {
  pluginId: "focus.buddy",
  capability: { id: "start", description: "Start focus", inputSchema: { type: "object" } },
  handle: pluginHandle,
};

const runtime = {
  async start(): Promise<void> {},
  async stop(): Promise<void> {},
  getAssistantCapabilities(): readonly PluginAssistantCapability[] { return [capability]; },
  async executeAssistantCapability(handle: PluginAssistantCapabilityHandle, input: unknown): Promise<PluginAssistantCapabilityExecutionOutcome> {
    receivedHandle = handle;
    receivedInput = input;
    return { ok: true, result: { started: true, minutes: 25 } };
  },
};

try {
  initializePluginPlatformSettings(userDataPath);
  createProviderProfile({ id: "host-test", label: "Host test", adapter: "openai-compatible-text", model: "host-test", baseUrl: "https://host.test/v1", secretRef: "host-test" });
  selectProviderProfile("text", "host-test");
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    const body = fetchCount === 1
      ? { choices: [{ message: { content: null, tool_calls: [{ id: "host-call", type: "function", function: { name: petAssistantToolName("focus.buddy", "start"), arguments: '{"minutes":25}' } }] } }] }
      : { choices: [{ message: { content: "Focus started." } }] };
    return new Response(JSON.stringify(body), { status: 200 });
  };
  const pluginService = new PluginService({ userDataPath, stateStore: new PluginStateStore({ userDataPath }), runtime: runtime as unknown as PluginRuntime });
  await pluginService.start();
  const secrets = { get: async () => "host-test-key" } as unknown as PluginSecretsStore;
  let readyController: unknown;
  const removeReadyListener = onPetAssistantConversationControllerChange((controller) => { readyController = controller; });
  let desiredId = "host-conversation";
  startPetAssistantHost(pluginService, secrets, { compositionProvider: () => ({}), getConversationId: () => desiredId });
  assert.equal(readyController, getPetAssistantConversationController());
  await selectPetAssistantConversation("second-companion");
  desiredId = "second-companion";
  assert.equal((readyController as NonNullable<ReturnType<typeof getPetAssistantConversationController>>).getSnapshot().conversationId, "second-companion");
  await selectPetAssistantConversation("host-conversation");
  desiredId = "host-conversation";
  removeReadyListener();
  const assistant = getPetAssistantService();
  assert.ok(assistant);
  const result = await assistant.startTurn("host-conversation", "Start focus for 25 minutes.");
  assert.equal(result.status, "completed");
  assert.equal(receivedHandle, pluginHandle);
  assert.deepEqual(receivedInput, { minutes: 25 });
  let resolveFetch!: (response: Response) => void;
  globalThis.fetch = () => new Promise((resolve) => { resolveFetch = resolve; });
  const oldController = getPetAssistantConversationController()!;
  const pending = oldController.sendTypedMessage("private old turn");
  while (!resolveFetch) await Promise.resolve();
  let voiceEnded = false;
  const removeSwitchListener = beforePetAssistantConversationSwitch(async () => { voiceEnded = true; });
  await selectPetAssistantConversation("second-companion");
  desiredId = "second-companion";
  assert.equal(voiceEnded, true);
  assert.equal((await pending).status, "cancelled");
  resolveFetch(new Response(JSON.stringify({ choices: [{ message: { content: "late old response" } }] }), { status: 200 }));
  await Promise.resolve();
  assert.equal(JSON.stringify(getPetAssistantConversationController()!.getSnapshot()).includes("private old turn"), false);
  assert.equal(JSON.stringify(getPetAssistantConversationController()!.getSnapshot()).includes("late old response"), false);
  removeSwitchListener();

  let finishVoiceDrain!: () => void;
  const removeDrainListener = beforePetAssistantConversationSwitch(() => new Promise<void>((resolve) => { finishVoiceDrain = resolve; }));
  desiredId = "host-conversation";
  assert.equal(getPetAssistantConversationController(), null, "a fallback never exposes the previous companion controller");
  const fallback = selectPetAssistantConversation(desiredId);
  await Promise.resolve();
  assert.equal(getPetAssistantConversationController()?.getSnapshot().conversationId, desiredId);
  finishVoiceDrain();
  await fallback;
  removeDrainListener();

  // Overlapping endpoints must include commit and recovery in the same queue.
  const ids = ["host-conversation", "second-companion", "third-companion"];
  const snapshot = (): CompanionSnapshot => ({
    primaryCompanionId: desiredId,
    companions: ids.map((id) => ({
      id, petId: `${id}-pet`, displayName: id, visible: true,
      roamingEnabled: false, position: null, personality: defaultPetAssistantPersonality,
    })),
    pluginPresenters: {},
  });
  let enterDrain!: () => void;
  let releaseDrain!: () => void;
  const drainEntered = new Promise<void>((resolve) => { enterDrain = resolve; });
  const blockedDrain = new Promise<void>((resolve) => { releaseDrain = resolve; });
  let firstDrain = true;
  const removeBarrier = beforePetAssistantConversationSwitch(async () => {
    if (firstDrain) {
      firstDrain = false;
      enterDrain();
      await blockedDrain;
    }
  });
  const selection = new PrimaryCompanionSelection({
    getSnapshot: snapshot,
    getCompanionIdForPet: (petId) => {
      const companion = snapshot().companions.find((item) => item.petId === petId);
      if (!companion) throw new Error("pet removed");
      return companion.id;
    },
    prepare: selectPetAssistantConversation,
    setPrimary: (id) => {
      desiredId = id;
      // The real state subscriber can enqueue a redundant selection during commit.
      void selectPetAssistantConversation(id);
      return snapshot();
    },
    setDefaultPet: async () => { throw new Error("persistence failed"); },
    hold: holdPetAssistantConversationSwitch,
  });
  const firstRequest = selection.setPrimary("second-companion");
  await drainEntered;
  const failedRequest = selection.setDefaultPet("third-companion-pet");
  const failure = assert.rejects(failedRequest, /persistence failed/);
  assert.equal(isPetAssistantConversationSwitching(), true);
  releaseDrain();
  await firstRequest;
  await failure;
  assert.equal(desiredId, "second-companion");
  assert.equal(getPetAssistantConversationController()?.getSnapshot().conversationId, "second-companion");
  assert.equal(isPetAssistantConversationSwitching(), false);
  await selection.setPrimary("host-conversation");
  assert.equal(getPetAssistantConversationController()?.getSnapshot().conversationId, "host-conversation");
  removeBarrier();

  let releaseSecondDrain!: () => void;
  let enterSecondDrain!: () => void;
  const secondEntered = new Promise<void>((resolve) => { enterSecondDrain = resolve; });
  const secondGate = new Promise<void>((resolve) => { releaseSecondDrain = resolve; });
  let blockSecondDrain = true;
  const removeSecondBarrier = beforePetAssistantConversationSwitch(async () => {
    if (blockSecondDrain) {
      blockSecondDrain = false;
      enterSecondDrain();
      await secondGate;
    }
  });
  const pendingPrimary = selection.setPrimary("second-companion");
  await secondEntered;
  const removedTarget = selection.setDefaultPet("third-companion-pet");
  const removedFailure = assert.rejects(removedTarget, /pet removed/);
  ids.splice(ids.indexOf("third-companion"), 1);
  releaseSecondDrain();
  await pendingPrimary;
  await removedFailure;
  assert.equal(getPetAssistantConversationController()?.getSnapshot().conversationId, "second-companion");
  assert.equal(isPetAssistantConversationSwitching(), false);
  removeSecondBarrier();
} finally {
  await stopPetAssistantHost();
  globalThis.fetch = previousFetch;
  rmSync(userDataPath, { recursive: true, force: true });
}

console.log("pet-assistant-host tests passed.");
