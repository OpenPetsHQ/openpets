import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalPetAssistantConversationArchive } from "../../src/assistant/pet-assistant-archive.js";
import { PetAssistantConversationController } from "../../src/assistant/pet-assistant-conversation.js";
import { PetAssistantModalityCoordinator } from "../../src/assistant/pet-assistant-modality.js";
import { PetAssistantService } from "../../src/assistant/pet-assistant-service.js";

const root = mkdtempSync(join(tmpdir(), "openpets-identity-"));
try {
  const a = new LocalPetAssistantConversationArchive({ conversationId: "a", archivePath: join(root, "a.json") });
  const b = new LocalPetAssistantConversationArchive({ conversationId: "b", archivePath: join(root, "b.json") });
  a.append([{ turnId: "prior", role: "user", text: "A private history" }]);
  b.append([{ turnId: "prior", role: "user", text: "B private history" }]);
  const archives = new Map([["a", a], ["b", b]]);
  const service = new PetAssistantService(
    { generate: () => ({ type: "text", text: "reply" }) },
    { snapshot: () => ({ capabilities: [] }), execute: async () => ({ ok: true, result: {} }) },
    { getArchive: (id) => archives.get(id) },
  );
  const modality = new PetAssistantModalityCoordinator();
  const first = new PetAssistantConversationController(service, "a", modality);
  const second = new PetAssistantConversationController(service, "b", modality);
  assert.deepEqual(first.getSnapshot().items.map((item) => item.kind === "message" && item.text), ["A private history"]);
  assert.deepEqual(second.getSnapshot().items.map((item) => item.kind === "message" && item.text), ["B private history"]);
  await first.sendTypedMessage("only A");
  assert.equal(JSON.stringify(second.getSnapshot()).includes("only A"), false);
  await second.sendTypedMessage("only B");
  assert.equal(JSON.stringify(first.getSnapshot()).includes("only B"), false);
  assert.equal(service.getConversationHistory("a").some((entry) => entry.text === "only B"), false);

  const realtime = await service.openRealtimeSession({ conversationId: "a" });
  const turn = realtime.beginTurn("realtime-a", new AbortController().signal);
  assert.throws(() => service.startTurn("a", "overlap"), /active turn/);
  turn.recordTranscript("user", "realtime A");
  turn.recordTranscript("assistant", "realtime answer A");
  const result = turn.complete();
  assert.equal(result.conversationId, "a");
  turn.recordTranscript("assistant", "late ignored");
  assert.equal(turn.complete().conversationId, "a");
  assert.equal(JSON.stringify(second.getSnapshot()).includes("realtime A"), false);
  assert.equal(service.getConversationHistory("a").some((entry) => entry.text === "realtime A"), true);
  assert.equal(service.getConversationHistory("b").some((entry) => entry.text === "realtime A"), false);
  await realtime.close();
  first.dispose();
  second.dispose();
  await service.stop();

  let resolveReply!: (value: { type: "text"; text: string }) => void;
  const pendingService = new PetAssistantService(
    { generate: () => new Promise((resolve) => { resolveReply = resolve; }) },
    { snapshot: () => ({ capabilities: [] }), execute: async () => ({ ok: true, result: {} }) },
    { getArchive: (id) => archives.get(id) },
  );
  const oldController = new PetAssistantConversationController(pendingService, "a");
  const newController = new PetAssistantConversationController(pendingService, "b");
  const pending = oldController.sendTypedMessage("pending old companion");
  while (!resolveReply) await Promise.resolve();
  resolveReply({ type: "text", text: "late old reply" });
  await pending;
  assert.equal(JSON.stringify(newController.getSnapshot()).includes("late old reply"), false);
  assert.equal(pendingService.getConversationHistory("a").some((entry) => entry.text === "late old reply"), true);
  assert.equal(pendingService.getConversationHistory("b").some((entry) => entry.text === "late old reply"), false);
  oldController.dispose();
  newController.dispose();
  await pendingService.stop();
} finally {
  rmSync(root, { recursive: true, force: true });
}

console.log("pet-assistant-identity tests passed.");
